"""The accounts a clinic connects itself: its Google account and its WhatsApp number."""
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import ClinicConnection, User, now
from ..integrations import google
from ..integrations.dispatch import Accounts
from ..integrations.whatsapp import TEMPLATE_NAME, WhatsAppAccount, WhatsAppError
from ..integrations.whatsapp_meta import MetaAccount
from ..integrations.whatsapp_twilio import TwilioAccount
from ..messaging.line import open_line
from ..messaging.setup import release
from ..security import seal, unseal
from .records import audit


def _find(db: Session, provider: str) -> Optional[ClinicConnection]:
    return db.scalar(select(ClinicConnection).where(ClinicConnection.provider == provider))


def _save(db: Session, actor: User, provider: str, details: dict, secret: str) -> None:
    row = _find(db, provider)
    if not row:
        row = ClinicConnection(provider=provider)
        db.add(row)
    row.details, row.secret, row.connected_at = details, seal(secret), now()
    db.flush()
    audit(db, actor, f"{provider}.connected", "connection", row.id, details.get("email") or details.get("number") or "")


def accounts_for(db: Session) -> Accounts:
    """What the session's clinic sends from. Anything it hasn't connected is None."""
    google_row, whatsapp_row = _find(db, "google"), _find(db, "whatsapp")
    refresh_token = google_row and unseal(google_row.secret)
    return Accounts(
        google=google.credentials_for(refresh_token) if refresh_token and google.connect_available() else None,
        whatsapp=_whatsapp_account(whatsapp_row) if whatsapp_row else None,
    )


def _whatsapp_account(row: ClinicConnection) -> Optional[WhatsAppAccount]:
    token, saved = unseal(row.secret), row.details
    if not token:
        return None
    if saved["via"] == "twilio":
        return TwilioAccount(saved["account_sid"], saved["sender"], token, saved["template_ref"], saved["template"] == "APPROVED")
    return MetaAccount(saved["account_id"], saved["phone_number_id"], token)


def status(db: Session) -> dict:
    """For the Clinic Profile page: never includes a token."""
    return {
        # A token we can no longer read counts as not connected.
        row.provider: {**row.details, "connected_at": row.connected_at.isoformat()}
        for row in db.scalars(select(ClinicConnection)) if unseal(row.secret)
    }


def connect_google(db: Session, actor: User, code: str, origin: str) -> None:
    email, refresh_token = google.exchange_code(code, origin)
    _save(db, actor, "google", {"email": email}, refresh_token)


def connect_twilio(db: Session, actor: User, account: TwilioAccount) -> None:
    details, row = _whatsapp_details(account, account.describe()), _find(db, "whatsapp")
    if row and (row.details.get("account_sid"), row.details.get("sender")) == (account.account_sid, account.number):
        details = _keep_messaging(row, details)  # a new token for the same number
    _save(db, actor, "whatsapp", details, account.token)


def _keep_messaging(row: ClinicConnection, details: dict) -> dict:
    """Patient messaging stays on (messaging/setup.py)."""
    return {**details, **({"webhook_url": row.details["webhook_url"]} if row.details.get("webhook_url") else {})}


def connect_meta(db: Session, actor: User, account: MetaAccount, pin: Optional[str]) -> None:
    details = account.describe()
    if not details["on"]:
        if not pin:
            raise WhatsAppError("This number isn't switched on for the API yet. Enter a 6-digit PIN to switch it on.")
        account.register_number(pin)
        details = account.describe()
    _save(db, actor, "whatsapp", _whatsapp_details(account, details), account.token)


def _connected_whatsapp(db: Session) -> tuple[ClinicConnection, WhatsAppAccount]:
    row = _find(db, "whatsapp")
    account = row and _whatsapp_account(row)
    if not account:
        raise WhatsAppError("WhatsApp isn't connected.")
    return row, account


def refresh_whatsapp(db: Session) -> None:
    """Asks again: verification, display name and template reviews take Meta a while."""
    row, account = _connected_whatsapp(db)
    row.details = _keep_messaging(row, _whatsapp_details(account, account.describe()))


def whatsapp_templates(db: Session) -> list[dict]:
    """The account's templates, the one we send first."""
    _, account = _connected_whatsapp(db)
    found = [{**t, "used": t["name"] == TEMPLATE_NAME} for t in account.templates()]
    return sorted(found, key=lambda t: (not t["used"], t["name"] or ""))


def _whatsapp_details(account: WhatsAppAccount, details: dict) -> dict:
    try:
        (template, reference), problem = account.ensure_template(), None
    except WhatsAppError as error:  # the number itself is fine, so keep the connection
        template, reference, problem = "NOT_SUBMITTED", None, str(error)
    return {
        **details,
        **account.ids(),
        "via": "twilio" if isinstance(account, TwilioAccount) else "meta",
        "template": template,
        "template_ref": reference,
        "template_problem": problem,
        "ready": details["on"] and template == "APPROVED",
        "checked_at": now().isoformat(),
    }


def disconnect(db: Session, actor: User, provider: str) -> None:
    row = _find(db, provider)
    if not row:
        return
    if provider == "google" and (token := unseal(row.secret)):
        google.revoke(token)
    if provider == "whatsapp" and (line := open_line(db)):
        try:
            release(line)
        except WhatsAppError as error:  # the token may be why they're disconnecting
            print(f"whatsapp webhook not removed: {error}")
    audit(db, actor, f"{provider}.disconnected", "connection", row.id, row.details.get("email") or row.details.get("number") or "")
    db.delete(row)
