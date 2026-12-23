"""What Twilio tells us: messages patients send, and what became of ours. Public, so every request is
checked against the clinic's own Auth Token before anything else is done with it."""
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.datastructures import FormData

from ...db import get_db, open_record
from ...db.models import ClinicConnection, WhatsAppMessage, now
from ...integrations.whatsapp import digits
from ...integrations.whatsapp_twilio import valid_signature
from ...messaging import worker
from ...messaging.chat import MEDIA
from ...messaging.line import chat_for
from ...security import unseal
from ...services.clinic import current_clinic

router = APIRouter(prefix="/webhooks/whatsapp", tags=["webhooks"])


async def _form(request: Request) -> FormData:
    return await request.form()


def _checked(db: Session, connection_id: str, path: str, form: FormData, signature: str) -> ClinicConnection:
    row = open_record(db, ClinicConnection, connection_id)
    url, token = (row.details.get("webhook_url"), unseal(row.secret)) if row else (None, None)
    params = [(k, v) for k, v in form.multi_items() if isinstance(v, str)]
    if not url or not token or not valid_signature(token, url + path, params, signature):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not from Twilio")
    return row


def _media_label(form: FormData) -> str:
    """"" for a message that is only text."""
    if form.get("Latitude"):
        return "[Location]"
    if form.get("NumMedia", "0") in ("", "0"):
        return ""
    kind = form.get("MediaContentType0", "").split("/")[0]
    return {"image": "[Photo]", "audio": "[Voice note]", "video": "[Video]"}.get(kind, "[File]")


@router.post("/{connection_id}")
def incoming(
    connection_id: str, background: BackgroundTasks, form: FormData = Depends(_form),
    x_twilio_signature: str = Header(default=""), db: Session = Depends(get_db),
):
    row = _checked(db, connection_id, "", form, x_twilio_signature)
    nothing = Response("<Response></Response>", media_type="text/xml")  # we answer through the API, not here
    sender, sid = form.get("From", ""), form.get("MessageSid")
    ours = digits(form.get("To", "")) == digits(row.details.get("sender") or "")
    if not sender.startswith("whatsapp:") or not sid or not ours or not current_clinic(db).is_active:
        return nothing

    label = _media_label(form)
    text = form.get("Body") or form.get("ButtonText") or form.get("ListTitle") or ""
    for _ in range(2):  # again if another message made the same new chat at that moment
        try:
            chat = chat_for(db, digits(sender))
            message = WhatsAppMessage(
                chat_id=chat.id, sender="patient", body=" ".join(filter(None, (label, text)))[:4000], status="received",
                choice=MEDIA if label else (form.get("ButtonPayload") or form.get("ListId") or "")[:300] or None,
                reply_to_sid=form.get("OriginalRepliedMessageSid"), provider_sid=sid, options=[], values=[],
            )
            db.add(message)
            chat.profile_name = (form.get("ProfileName") or chat.profile_name or "")[:200] or None
            chat.unread = type(chat).unread + 1
            chat.last_inbound_at = chat.last_message_at = now()
            chat.last_text = " ".join(message.body.split())[:200]
            db.commit()
        except IntegrityError:  # or Twilio sent this one twice
            db.rollback()
            continue
        background.add_task(worker.answer, message.id)
        break
    return nothing


@router.post("/{connection_id}/status")
def message_status(
    connection_id: str, background: BackgroundTasks, form: FormData = Depends(_form),
    x_twilio_signature: str = Header(default=""), db: Session = Depends(get_db),
):
    _checked(db, connection_id, "/status", form, x_twilio_signature)
    background.add_task(worker.update_status, connection_id, form.get("MessageSid", ""), form.get("MessageStatus", ""), form.get("ErrorCode", ""))
    return Response(status_code=204)
