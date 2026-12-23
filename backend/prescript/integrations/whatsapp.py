"""WhatsApp from a clinic's own number, through Twilio (whatsapp_twilio.py) or Meta (whatsapp_meta.py).

WhatsApp only lets a business start a conversation with a template it has approved, so every
notification goes out in TEMPLATE, which is submitted when the clinic connects.
"""
import re
from abc import ABC, abstractmethod
from typing import List, Optional, Tuple

from .base import Notifier

TEMPLATE_NAME = "prescript_clinic_update"
TEMPLATE_LANGUAGE = "en"
# WhatsApp doesn't accept a template that starts or ends with a variable. This one goes to doctors and
# the pharmacy, and to patients while patient messaging (prescript/messaging) is off.
TEMPLATE_BODY = "Hello {{1}}, here is an update from your clinic. {{2}} If you have a question, please contact the clinic."
TEMPLATE_SAMPLES = ["Priya", "Your visit with Dr. Rao is booked for Thursday, 5 November 2026 at 4:30 PM."]


class WhatsAppError(Exception):
    """Message is safe to show to the clinic."""


def fill(body: str, samples: List[str]) -> str:
    """The template as a patient would see it."""
    for number, sample in enumerate(samples, start=1):
        body = body.replace("{{%d}}" % number, str(sample))
    return body


def digits(number: str) -> str:
    return re.sub(r"\D", "", number)


class WhatsAppAccount(ABC):
    @abstractmethod
    def ids(self) -> dict:
        """What to store to find the account again, besides its token."""

    @abstractmethod
    def describe(self) -> dict:
        """number, display_name, name_status, on, number_status and verification, as they are right
        now. Raises when the IDs or token don't work."""

    @abstractmethod
    def ensure_template(self) -> Tuple[str, str]:
        """(review status, reference to send it with) of our template, submitting it if it's not there."""

    @abstractmethod
    def templates(self) -> List[dict]:
        """Every template in the account: name, category, status, reason, example, buttons."""

    @abstractmethod
    def send(self, to: str, values: List[str]) -> None:
        """Sends our template with its variables filled in."""


class WhatsAppNotifier(Notifier):
    channel = "whatsapp"

    def __init__(self, account: Optional[WhatsAppAccount]):
        self.account = account

    def is_configured(self) -> bool:
        return self.account is not None

    def send(self, recipient, subject, text, html=None, attachments=None) -> bool:
        if not recipient.whatsapp_number:
            return False
        # A template variable can't hold line breaks, tabs or long runs of spaces.
        self.account.send(recipient.whatsapp_number, [" ".join((recipient.name or "there").split()), " ".join(text.split())[:800]])
        return True
