"""Answers what patients write, and sends what falls due.

Incoming messages are stored by the webhook (api/routes/webhooks.py) and answered in the background,
because Twilio waits only a few seconds for a response. Due messages come from a thread that looks
every few minutes. Several app instances may run it: each message is claimed in the database first."""
import datetime
import threading
import time
import traceback
from typing import Optional

from sqlalchemy import func, or_, select

from ..config import get_settings
from ..db import all_clinics, open_record, session_scope
from ..db.models import Clinic, ClinicConnection, WhatsAppChat, WhatsAppMessage, now
from ..integrations.whatsapp import WhatsAppError
from ..pipeline.extraction import get_llm
from . import notices
from .chat import Chat
from .line import Line, open_line

EVERY_SECONDS = 180
YES = ("yes", "y", "ok", "okay", "yes please", "sure", "haan")
YES_MEANS = ("book_yes", "move_yes", "cancel_yes", "confirm", "details_ok")  # actions a typed "yes" may stand for
STATUS_ORDER = ("sending", "sent", "delivered", "read")


# ---------- incoming ----------

def answer(message_id: str) -> None:
    """Background job for one incoming message."""
    after = []
    try:
        with session_scope() as db:
            message = open_record(db, WhatsAppMessage, message_id)
            line = message and open_line(db)
            if not line:
                return
            # One message of a chat at a time, also across app instances.
            chat = db.scalar(select(WhatsAppChat).where(WhatsAppChat.id == message.chat_id).with_for_update(of=WhatsAppChat))
            db.refresh(message)
            if message.status != "received":
                return
            message.status = "handled"
            before = db.scalar(select(func.max(WhatsAppMessage.created_at)).where(
                WhatsAppMessage.chat_id == chat.id, WhatsAppMessage.sender == "patient", WhatsAppMessage.created_at <= message.created_at,
                WhatsAppMessage.id != message.id,
            ))
            if not message.choice:
                message.choice = _typed_choice(db, message)
            conversation = Chat(line, chat)
            conversation.handle(message, message.created_at - before if before else None)
            after = conversation.after
    except Exception:
        traceback.print_exc()
        _leave_to_clinic(message_id)
        return
    for job in after:
        try:
            job()
        except Exception:
            traceback.print_exc()


def _typed_choice(db, message: WhatsAppMessage) -> Optional[str]:
    """Someone who types "2" or "evening" instead of tapping means that option of the last message."""
    last = db.scalar(
        select(WhatsAppMessage).where(WhatsAppMessage.chat_id == message.chat_id, WhatsAppMessage.sender != "patient", WhatsAppMessage.status != "queued")
        .order_by(WhatsAppMessage.created_at.desc(), WhatsAppMessage.id).limit(1)
    )
    options, text = (last and last.options) or [], message.body.strip().lower().rstrip(".")
    if options and text in YES and options[0]["id"].split(":")[0] in YES_MEANS:
        return options[0]["id"]
    if text.isdigit() and 1 <= int(text) <= len(options):
        return options[int(text) - 1]["id"]
    return next((o["id"] for o in options if o["title"].lower() == text), None)


def _leave_to_clinic(message_id: str) -> None:
    """The bot failed: make sure a person sees it."""
    with session_scope() as db:
        message = open_record(db, WhatsAppMessage, message_id)
        if message:
            chat = db.get(WhatsAppChat, message.chat_id)
            message.status, chat.mode, chat.waiting_since = "handled", "staff", chat.waiting_since or now()


def update_status(connection_id: str, sid: str, status: str, error_code: str) -> None:
    """Twilio's news about a message we sent. It can come before we've saved the message's ID."""
    for wait in (0, 2, 5):
        time.sleep(wait)
        with session_scope() as db:
            if not open_record(db, ClinicConnection, connection_id):
                return
            message = db.scalar(select(WhatsAppMessage).where(WhatsAppMessage.provider_sid == sid))
            if not message:
                continue
            if status in ("failed", "undelivered"):
                message.status, message.error = "failed", _error(error_code)
                line = open_line(db)
                within = line and line.window_open(db.get(WhatsAppChat, message.chat_id))
                if within and message.options and not message.template and message.sender == "bot":
                    line.resend_as_text(message)
            elif status in STATUS_ORDER and message.status in STATUS_ORDER and STATUS_ORDER.index(status) > STATUS_ORDER.index(message.status):
                message.status = status
            return


def _error(code: str) -> str:
    known = {
        "63016": "The patient hasn't written in the last 24 hours, so WhatsApp only allows an approved template.",
        "63024": "This number isn't on WhatsApp.",
        "63003": "This number isn't on WhatsApp.",
        "63049": "WhatsApp chose not to deliver it, to limit how many business messages a person gets.",
    }
    return known.get(code, f"WhatsApp couldn't deliver it (Twilio error {code or 'unknown'}).")


# ---------- what falls due ----------

def start() -> None:
    """Called when the web app starts."""
    if get_settings().reminders_enabled:
        threading.Thread(target=_run, name="whatsapp-reminders", daemon=True).start()


def _run() -> None:
    if get_settings().llm_configured:
        get_llm()  # its library takes seconds to load: not while the first patient waits
    while True:
        try:
            tick()
        except Exception:
            traceback.print_exc()
        time.sleep(EVERY_SECONDS)


def tick() -> None:
    with session_scope() as db, all_clinics(db):
        rows = db.execute(
            select(ClinicConnection.id, ClinicConnection.details).join(Clinic, Clinic.id == ClinicConnection.clinic_id)
            .where(ClinicConnection.provider == "whatsapp", Clinic.is_active)
        ).all()
    for connection_id, details in rows:
        if details.get("webhook_url"):
            try:
                _tick_clinic(connection_id)
            except Exception:  # one clinic's problem doesn't stop the others
                traceback.print_exc()


def _tick_clinic(connection_id: str) -> None:
    with session_scope() as db:
        open_record(db, ClinicConnection, connection_id)
        line = open_line(db)
        if not line:
            return
        missed = list(db.scalars(select(WhatsAppMessage.id).where(
            WhatsAppMessage.status == "received", WhatsAppMessage.created_at < now() - datetime.timedelta(minutes=2)
        ).order_by(WhatsAppMessage.created_at)))
        if not line.quiet():
            _refresh_templates(line)
            _send_queued(line)
            notices.send_due(line)
    for message_id in missed:  # an instance stopped before answering
        answer(message_id)


def _refresh_templates(line: Line) -> None:
    """Picks up approvals, and templates WhatsApp paused."""
    synced = line.settings.synced_at
    if synced and now() - synced < datetime.timedelta(hours=6):
        return
    try:
        line.sync_templates()
    except WhatsAppError as error:
        print(f"whatsapp templates not refreshed: {error}")
    line.db.commit()


def _send_queued(line: Line) -> None:
    due = list(line.db.scalars(select(WhatsAppMessage).where(
        WhatsAppMessage.status == "queued", or_(WhatsAppMessage.send_at.is_(None), WhatsAppMessage.send_at <= now())
    ).order_by(WhatsAppMessage.created_at)).unique())
    for message in due:
        if notices.still_true(line, message):
            line.deliver(message)
        else:
            message.status = "dropped"
            line.db.commit()
