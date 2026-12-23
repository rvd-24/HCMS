"""Turning patient messaging on and off: Twilio has to pass on what patients write, and WhatsApp has
to have our templates."""
from typing import List
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import ClinicConnection, User
from ..integrations.whatsapp import WhatsAppError
from ..services.records import audit
from .line import Line, line_for


class WebhookInUse(Exception):
    """Incoming messages of this number already go to another system."""


def _connected(db: Session, webhook_url: str = "") -> tuple[ClinicConnection, Line]:
    row = db.scalar(select(ClinicConnection).where(ClinicConnection.provider == "whatsapp"))
    if row and row.details.get("via") == "meta":
        raise WhatsAppError("Patient messaging works with a number connected through Twilio for now.")
    line = row and line_for(db, row, webhook_url)
    if not line:
        raise WhatsAppError("Connect the clinic's WhatsApp number first.")
    return row, line


def turn_on(db: Session, actor: User, origin: str, replace: bool) -> List[str]:
    """`origin` is the address the app was opened at, which is also where Twilio can reach it.
    Returns problems that don't stop it, such as a template that couldn't be submitted."""
    site = urlsplit(origin)
    if site.scheme != "https" or not site.hostname or site.hostname in ("localhost", "127.0.0.1"):
        raise WhatsAppError("Twilio can't reach this address. Open the live app and turn it on there.")
    row, line = _connected(db)
    if not line.config.phone or not line.config.address:
        raise WhatsAppError("Add the clinic's phone number and address first. Messages to patients mention them.")
    url = f"https://{site.netloc}/api/webhooks/whatsapp/{row.id}"
    current = line.account.webhook()
    if current and current != url and not replace:
        raise WebhookInUse(current)
    problems = line.sync_templates(submit=True)
    if current != url:
        line.account.set_webhook(url)
    row.details = {**row.details, "webhook_url": url}
    audit(db, actor, "messaging.turned_on", "connection", row.id, row.details.get("number") or "")
    return problems


def turn_off(db: Session, actor: User) -> None:
    row, line = _connected(db)
    release(line)
    row.details = {k: v for k, v in row.details.items() if k != "webhook_url"}
    audit(db, actor, "messaging.turned_off", "connection", row.id, row.details.get("number") or "")


def release(line: Line) -> None:
    """Stops Twilio sending us what patients write, unless it already goes elsewhere."""
    if line.webhook_url and line.account.webhook() == line.webhook_url:
        line.account.set_webhook("")


def submit_templates(db: Session) -> List[str]:
    _, line = _connected(db)
    return line.sync_templates(submit=True)
