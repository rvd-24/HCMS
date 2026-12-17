from typing import Optional

from google.oauth2.credentials import Credentials

from .base import Notifier
from .google import send_email


class GmailNotifier(Notifier):
    channel = "gmail"

    def __init__(self, credentials: Optional[Credentials]):
        self.credentials = credentials

    def is_configured(self) -> bool:
        return self.credentials is not None

    def send(self, recipient, subject, text, html=None, attachments=None) -> bool:
        if not recipient.email:
            return False
        return send_email(self.credentials, recipient.email, subject, text, html_body=html, attachments=attachments)
