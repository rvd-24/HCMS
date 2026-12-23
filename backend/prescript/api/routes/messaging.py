"""The Messages page, and how the clinic's WhatsApp messaging is set up."""
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from typing_extensions import Annotated

from ...db import get_db
from ...db.models import Doctor, User, WhatsAppChat, WhatsAppMessage
from ...integrations.whatsapp import WhatsAppError
from ...messaging import notices, setup
from ...messaging.line import Line, open_line, patients_by_number, patients_on, template_definitions
from ...messaging.settings import MessagingConfig, read_config, settings_row
from ...services.clinic import current_clinic
from ...services.records import audit
from ..deps import require_admin
from ..serializers import chat_out, message_out

router = APIRouter(prefix="/messaging", tags=["messaging"])


class ReplyIn(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class ChatPatch(BaseModel):
    mode: Literal["bot", "staff"]


class TurnOnIn(BaseModel):
    replace: bool = False  # take incoming messages over from another system


def _chat(db: Session, chat_id: str) -> WhatsAppChat:
    chat = db.get(WhatsAppChat, chat_id)
    if not chat:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    return chat


def _out(db: Session, chat: WhatsAppChat) -> dict:
    return chat_out(chat, Line.window_open(chat), patients_on(db, chat.number, current_clinic(db).timezone))


def _line(db: Session) -> Line:
    line = open_line(db)
    if not line:
        raise HTTPException(status.HTTP_409_CONFLICT, "Patient messaging is off. Turn it on under Clinic Profile.")
    return line


# ---------- conversations ----------

@router.get("/summary")
def summary(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    """For the side panel."""
    return {
        "on": open_line(db) is not None,
        "unread": db.scalar(select(func.count()).select_from(WhatsAppChat).where(WhatsAppChat.waiting_since.is_not(None))),
    }


@router.get("/chats")
def list_chats(limit: int = Query(200, le=500), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = list(db.scalars(
        select(WhatsAppChat).where(WhatsAppChat.last_message_at.is_not(None)).order_by(WhatsAppChat.last_message_at.desc()).limit(limit)
    ).unique())
    people = patients_by_number(db, [c.number for c in rows], current_clinic(db).timezone)
    return [chat_out(c, Line.window_open(c), people[c.number]) for c in rows]


@router.get("/chats/{chat_id}")
def get_chat(chat_id: str, limit: int = Query(200, le=1000), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    chat = _chat(db, chat_id)
    latest = list(db.scalars(
        select(WhatsAppMessage).where(WhatsAppMessage.chat_id == chat.id, WhatsAppMessage.status != "dropped")
        .order_by(WhatsAppMessage.created_at.desc()).limit(limit)
    ).unique())
    return {
        **_out(db, chat),
        "messages": [message_out(m) for m in reversed(latest)],
    }


@router.post("/chats/{chat_id}/read", status_code=204)
def mark_read(chat_id: str, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    _chat(db, chat_id).unread = 0
    db.commit()


@router.patch("/chats/{chat_id}")
def change_chat(chat_id: str, body: ChatPatch, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Take a conversation over from the bot, or hand it back."""
    chat = _chat(db, chat_id)
    chat.mode, chat.state = body.mode, {}
    if body.mode == "bot":
        chat.waiting_since = None
    db.commit()
    return _out(db, chat)


@router.post("/chats/{chat_id}/messages", status_code=201)
def reply(chat_id: str, body: ReplyIn, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Sends what a person at the clinic wrote. More than 24 hours after the patient last did,
    WhatsApp doesn't allow that: it's held, and a template asks the patient to tap to read it."""
    line, chat = _line(db), _chat(db, chat_id)
    result = "sent"
    if line.window_open(chat):
        message = line.reply(chat, body.text, sender="staff", user=user)
        if message.status == "failed":
            result = f"error: {message.error}"
    else:
        result = notices.clinic_replied(line, chat)
        if not result.startswith(("error", "skipped (asked")):
            db.add(WhatsAppMessage(chat_id=chat.id, sender="staff", body=body.text, status="held", user_id=user.id, options=[], values=[]))
            result = "held"
    if result in ("sent", "held"):
        chat.mode, chat.waiting_since, chat.unread = "staff", None, 0
    db.commit()
    return {"result": result}


# ---------- setup ----------

def _setup_out(db: Session) -> dict:
    row = settings_row(db)
    definitions, line = template_definitions(), open_line(db)
    return {
        "on": line is not None,
        "config": read_config(row).model_dump(mode="json"),
        "templates": [
            {"name": name, "title": definitions[name]["title"], "status": (row.templates or {}).get(name, {}).get("status", "NOT_SUBMITTED")}
            for name in definitions
        ] if row.synced_at else [],
    }


@router.get("/setup")
def get_setup(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    out = _setup_out(db)
    db.commit()
    return out


@router.put("/setup")
def save_setup(body: MessagingConfig, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    doctors = {off.doctor_id for off in body.time_off if off.doctor_id}
    if any(not db.get(Doctor, d) for d in doctors):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Doctor not found")
    settings_row(db).config = body.model_dump(mode="json")
    audit(db, user, "messaging.updated", "clinic", current_clinic(db).id, "Patient messaging settings")
    db.commit()
    return _setup_out(db)


@router.post("/turn-on")
def turn_on(body: TurnOnIn, origin: str = Header(default=""), user: User = Depends(require_admin), db: Session = Depends(get_db)):
    """`used_by` instead of turning on when the number's messages go to another system: ask first."""
    used_by: Optional[str] = None
    problems: List[str] = []
    try:
        problems = setup.turn_on(db, user, origin, body.replace)
    except setup.WebhookInUse as e:
        used_by = str(e)
    except WhatsAppError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    db.commit()
    return {"on": used_by is None, "used_by": used_by, "problems": problems}


@router.post("/turn-off", status_code=204)
def turn_off(user: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        setup.turn_off(db, user)
    except WhatsAppError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    db.commit()


@router.post("/templates")
def submit_templates(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Sends the templates WhatsApp doesn't have yet for approval, and reads the state of the rest."""
    try:
        problems = setup.submit_templates(db)
    except WhatsAppError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    db.commit()
    return {"problems": problems}
