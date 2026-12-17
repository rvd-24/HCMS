import dataclasses
from typing import List, Optional

from google.oauth2.credentials import Credentials

from ..config import get_settings
from .base import Notifier, Recipient
from .email_gmail import GmailNotifier
from .whatsapp import WhatsAppAccount, WhatsAppNotifier


@dataclasses.dataclass(frozen=True)
class Accounts:
    """The clinic's own accounts that its messages are sent from (services/connections.py)."""
    google: Optional[Credentials] = None
    whatsapp: Optional[WhatsAppAccount] = None


def _notifiers(accounts: Accounts) -> List[Notifier]:
    # Outlook, Slack, Teams and SMS are paused for now: they send from one account shared by all
    # clinics. To bring one back, give it a connection per clinic and add its notifier here.
    return [GmailNotifier(accounts.google), WhatsAppNotifier(accounts.whatsapp)]


EMAIL_CHANNELS = {"gmail", "outlook"}


def email_address_for(address: Optional[str]) -> Optional[str]:
    """Where an email to `address` actually goes: nowhere while email is disabled,
    the redirect address while one is set, otherwise the real address."""
    settings = get_settings()
    if not settings.email_enabled:
        return None
    if settings.email_redirect:
        return settings.email_redirect
    return address


def send_to_recipient(
    accounts: Accounts,
    recipient: Recipient,
    subject: str,
    text: str,
    html: Optional[str] = None,
    attachments: Optional[List[str]] = None,
    short: Optional[str] = None,
) -> dict:
    """`short` goes out on WhatsApp in place of `text`: patients get no diagnoses, results or
    medicine names there (docs/whatsapp/templates.md)."""
    settings = get_settings()
    results = {}
    for notifier in _notifiers(accounts):
        if not notifier.is_configured():
            results[notifier.channel] = "not configured"
            continue
        target = recipient
        if notifier.channel in EMAIL_CHANNELS:
            if not settings.email_enabled:
                results[notifier.channel] = "disabled (PRESCRIPT_EMAIL_ENABLED is off)"
                continue
            if not recipient.email:
                results[notifier.channel] = "skipped (no contact info)"
                continue
            target = dataclasses.replace(recipient, email=email_address_for(recipient.email))
        try:
            body = short if short and notifier.channel == "whatsapp" else text
            ok = notifier.send(target, subject, body, html=html, attachments=attachments)
            results[notifier.channel] = ("sent" if ok else "skipped (no contact info)") + (
                f" -> redirected to {target.email}" if ok and target.email != recipient.email else ""
            )
        except Exception as error:
            results[notifier.channel] = f"error: {error}"
    return results
