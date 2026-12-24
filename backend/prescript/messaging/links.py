"""The link to the web form a patient fills in instead of answering the bot's questions one by one.

A short random code stands for the chat and what is already known. It goes after the # of the
address, so it never reaches server logs."""
import datetime
import secrets
import string
from typing import Optional
from urllib.parse import urlsplit

from sqlalchemy import delete

from ..db.models import FormLink, WhatsAppChat, now
from .line import Line

LASTS = datetime.timedelta(hours=2)
# Letters and digits only: WhatsApp can leave a "-" or "_" at the end out of the link.
ALPHABET = string.ascii_letters + string.digits
CODE_LENGTH = 12


def form_link(line: Line, chat: WhatsAppChat, draft: dict, patient_id: Optional[str]) -> str:
    line.db.execute(delete(FormLink).where(FormLink.chat_id == chat.id, FormLink.expires_at < now()))
    code = "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH))
    line.db.add(FormLink(id=code, chat_id=chat.id, draft=draft, patient_id=patient_id, expires_at=now() + LASTS))
    site = urlsplit(line.webhook_url)
    return f"{site.scheme}://{site.netloc}/f#{code}"
