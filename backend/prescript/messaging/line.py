"""The clinic's WhatsApp line: everything sent through it goes out here and is recorded, so the
Messages page shows the whole conversation.

WhatsApp lets the clinic write freely for 24 hours after the patient's last message (reply). Outside
that only approved templates go through (notice)."""
import datetime
import json
from dataclasses import dataclass
from functools import cached_property, lru_cache
from pathlib import Path
from typing import Dict, List, NamedTuple, Optional

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db.models import Appointment, Clinic, ClinicConnection, Patient, User, WhatsAppChat, WhatsAppMessage, WhatsAppSettings, now
from ..integrations.whatsapp import WhatsAppError, fill
from ..integrations.whatsapp_twilio import TwilioAccount
from ..security import unseal
from ..services.clinic import clinic_now, current_clinic
from .settings import MessagingConfig, read_config, settings_row
from .wording import full_number, split

WINDOW = datetime.timedelta(hours=24)
QUIET_FROM, QUIET_UNTIL = 23, 8  # notices due at night go out at 8 am
MAPS_LINK = "[Google Maps link]"


class Option(NamedTuple):
    id: str
    title: str
    description: str = ""


@lru_cache
def template_definitions() -> dict:
    """{name: template}. deploy/push-whatsapp-templates.ps1 reads the same file."""
    file = json.loads((Path(__file__).parent / "templates.json").read_text(encoding="utf-8"))
    return {t["name"]: t for t in file["templates"]}


def template_body(name: str, config: MessagingConfig) -> str:
    return template_definitions()[name]["body"].replace(MAPS_LINK, config.maps_url or MAPS_LINK)


@dataclass
class Line:
    db: Session
    account: TwilioAccount
    webhook_url: str
    settings: WhatsAppSettings

    @cached_property
    def config(self) -> MessagingConfig:
        return read_config(self.settings)

    @cached_property
    def clinic(self) -> Clinic:
        return current_clinic(self.db)

    def now(self) -> datetime.datetime:
        return clinic_now(self.db)

    # ---------- who ----------

    def number_of(self, patient: Patient) -> str:
        return full_number(patient.whatsapp_number, self.clinic.timezone)

    def phone(self) -> str:
        return self.config.phone or self.account.number

    def address(self) -> str:
        return self.config.address or self.clinic.name

    def patients_on(self, number: str) -> List[Patient]:
        return patients_on(self.db, number, self.clinic.timezone)

    def patients_in(self, chat: WhatsAppChat) -> List[Patient]:
        return self.patients_on(chat.number)

    # ---------- replies, within 24 hours ----------

    @staticmethod
    def window_open(chat: WhatsAppChat) -> bool:
        return bool(chat.last_inbound_at and now() - chat.last_inbound_at < WINDOW)

    def reply(
        self, chat: WhatsAppChat, text: str, options: Optional[List[Option]] = None, *, sender: str = "bot",
        user: Optional[User] = None, appointment: Optional[Appointment] = None, dedupe_key: Optional[str] = None,
    ) -> WhatsAppMessage:
        """Up to 3 options show as buttons, up to 10 as a list."""
        *before, text = split(text, 1000 if options else 1500) or [""]
        for part in before:
            self._send_reply(WhatsAppMessage(chat_id=chat.id, sender=sender, body=part, status="sending", user_id=user and user.id))
        message = WhatsAppMessage(
            chat_id=chat.id, sender=sender, body=text, status="sending", user_id=user and user.id, dedupe_key=dedupe_key,
            appointment_id=appointment and appointment.id, options=[o._asdict() for o in options or []],
        )
        self._send_reply(message, chat)
        return message

    def _send_reply(self, message: WhatsAppMessage, chat: Optional[WhatsAppChat] = None) -> None:
        chat = chat or self.db.get(WhatsAppChat, message.chat_id)
        self.db.add(message)
        self._touch(chat, message)
        try:
            message.provider_sid = self._post_reply(chat, message.body, [Option(**o) for o in message.options or []])
            message.status, message.error = "sent", None
        except WhatsAppError as error:
            message.status, message.error = "failed", str(error)[:500]
        self.db.flush()

    def _post_reply(self, chat: WhatsAppChat, text: str, options: List[Option]) -> str:
        if options:
            try:
                sid, values = self._interactive(text, options)
                return self.account.send_content(chat.number, sid, values, self.status_url)
            except WhatsAppError as error:
                print(f"whatsapp buttons failed, sending text instead: {error}")
        return self.account.send_text(chat.number, as_text(text, options), self.status_url)

    def resend_as_text(self, message: WhatsAppMessage) -> None:
        """WhatsApp refused the buttons after Twilio took them: offer the same as numbered text."""
        chat = self.db.get(WhatsAppChat, message.chat_id)
        options = [Option(**o) for o in message.options]
        try:
            message.provider_sid = self.account.send_text(chat.number, as_text(message.body, options), self.status_url)
            message.status = "sent"
        except WhatsAppError as error:
            message.error = str(error)[:500]

    @property
    def status_url(self) -> str:
        return f"{self.webhook_url}/status"

    def _interactive(self, text: str, options: List[Option]) -> tuple[str, List[str]]:
        """Twilio sends buttons and lists from stored contents. One per shape, with every text a
        variable, serves every message."""
        buttons = len(options) <= 3 and all(len(o.title) <= 20 and not o.description for o in options)
        described = not buttons and all(o.description for o in options)
        values = [text] if buttons else [text, "Choose"]
        rows = []
        for o in options:
            fields = [o.title[:20 if buttons else 24], o.id] + ([o.description[:72]] if described else [])
            rows.append([f"{{{{{len(values) + i}}}}}" for i in range(1, len(fields) + 1)])
            values += fields
        shape = f"{'buttons' if buttons else 'described_list' if described else 'list'}_{len(options)}"
        key = f"{self.account.account_sid}:{shape}"
        if key not in (self.settings.contents or {}):
            if buttons:
                kind, content = "twilio/quick-reply", {"body": "{{1}}", "actions": [{"title": r[0], "id": r[1]} for r in rows]}
            else:
                kind, content = "twilio/list-picker", {
                    "body": "{{1}}", "button": "{{2}}",
                    "items": [{"item": r[0], "id": r[1], "description": r[2] if described else ""} for r in rows],
                }
            samples = {str(i): f"Sample {i}" for i in range(1, len(values) + 1)}
            sid = self.account.create_content(f"prescript_{shape}", kind, content, samples)
            self.settings.contents = {**(self.settings.contents or {}), key: sid}
        return self.settings.contents[key], values

    # ---------- notices, the clinic writes first ----------

    def approved(self, template: str) -> bool:
        return (self.settings.templates or {}).get(template, {}).get("status") == "APPROVED"

    def may_notify(self, chat: Optional[WhatsAppChat]) -> bool:
        return bool(chat and chat.consent == "granted")

    def quiet(self) -> bool:
        hour = self.now().hour
        return hour >= QUIET_FROM or hour < QUIET_UNTIL

    def notice(
        self, chat: WhatsAppChat, template: str, values: List[str], *, dedupe_key: Optional[str] = None,
        appointment: Optional[Appointment] = None, send_at: Optional[datetime.datetime] = None, sender: str = "clinic",
    ) -> Optional[WhatsAppMessage]:
        """Sends now, or leaves it queued for the worker when it's night or not due yet. None if
        this key was used before. Commits: the key has to be claimed before the message goes."""
        values = [" ".join(str(v or "").split())[:600] or "Not provided" for v in values]
        message = WhatsAppMessage(
            chat_id=chat.id, sender=sender, template=template, values=values, status="queued", send_at=send_at, dedupe_key=dedupe_key,
            body=fill(template_body(template, self.config), values), appointment_id=appointment and appointment.id,
            options=[{"id": b["id"], "title": b["title"], "description": ""} for b in template_definitions()[template]["buttons"]],
        )
        self.db.commit()
        self.db.add(message)
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            return None
        if not send_at and not self.quiet():
            self.deliver(message)
        return message

    def claim(self, message: WhatsAppMessage, *from_statuses: str) -> bool:
        """Only one app instance gets True."""
        claimed = self.db.execute(
            update(WhatsAppMessage).where(WhatsAppMessage.id == message.id, WhatsAppMessage.status.in_(from_statuses))
            .values(status="sending").execution_options(synchronize_session=False)
        ).rowcount
        self.db.commit()
        self.db.refresh(message)
        return bool(claimed)

    def deliver(self, message: WhatsAppMessage) -> None:
        """Sends a queued template."""
        if not self.claim(message, "queued"):
            return
        chat = self.db.get(WhatsAppChat, message.chat_id)
        try:
            if not self.approved(message.template):
                raise WhatsAppError(f"WhatsApp hasn't approved the template {message.template}.")
            sid = self.settings.templates[message.template]["sid"]
            message.provider_sid = self.account.send_content(chat.number, sid, message.values, self.status_url)
            message.status = "sent"
            self._touch(chat, message)
        except WhatsAppError as error:
            message.status, message.error = "failed", str(error)[:500]
        self.db.commit()

    def deliver_held(self, chat: WhatsAppChat) -> bool:
        """Staff replies that were waiting for the patient to write, now that they have."""
        held = list(self.db.scalars(
            select(WhatsAppMessage).where(WhatsAppMessage.chat_id == chat.id, WhatsAppMessage.status == "held").order_by(WhatsAppMessage.created_at)
        ).unique())
        for message in held:
            message.status = "sending"
            self._send_reply(message, chat)
        return bool(held)

    def _touch(self, chat: WhatsAppChat, message: WhatsAppMessage) -> None:
        chat.last_message_at = now()
        chat.last_text = " ".join(message.body.split())[:200]

    # ---------- templates ----------

    def sync_templates(self, submit: bool = False) -> List[str]:
        """Reads which of our templates WhatsApp has approved. With submit, sends in the missing
        ones first. Returns what stands in the way, for the clinic to read."""
        account = {c["name"]: c for c in self.account.contents()}
        found, problems = {}, []
        for name, definition in template_definitions().items():
            body, existing = template_body(name, self.config), account.get(name)
            if existing and existing["status"] and existing["body"] == body:
                found[name] = {"sid": existing["sid"], "status": existing["status"]}
            elif existing and existing["status"]:
                found[name] = {"sid": existing["sid"], "status": "DIFFERENT_TEXT"}
                problems.append(f"“{definition['title']}” is in the account with different text, so it isn't used.")
            elif MAPS_LINK in body:
                found[name] = {"sid": None, "status": "NEEDS_MAPS_LINK"}
            elif not submit:
                found[name] = {"sid": existing and existing["sid"], "status": "NOT_SUBMITTED"}
            else:
                try:
                    if existing and existing["body"] == body:
                        sid = existing["sid"]
                    else:
                        sid = self.account.create_content(name, "twilio/quick-reply", {"body": body, "actions": definition["buttons"]}, definition["samples"])
                    self.account.submit_for_approval(sid, name, definition["category"])
                    found[name] = {"sid": sid, "status": "PENDING"}
                except WhatsAppError as error:
                    found[name] = {"sid": None, "status": "NOT_SUBMITTED"}
                    problems.append(f"“{definition['title']}” couldn't be submitted. {error}")
        self.settings.templates, self.settings.synced_at = found, now()
        return problems


def as_text(text: str, options: List[Option]) -> str:
    if not options:
        return text
    rows = "\n".join(f"{i}. {o.title}" + (f" ({o.description})" if o.description else "") for i, o in enumerate(options, start=1))
    return f"{text}\n\n{rows}\n\nReply with a number."


def open_line(db: Session) -> Optional[Line]:
    """The session clinic's line, or None while patient messaging isn't turned on."""
    row = db.scalar(select(ClinicConnection).where(ClinicConnection.provider == "whatsapp"))
    return line_for(db, row) if row and row.details.get("webhook_url") else None


def line_for(db: Session, row: ClinicConnection, webhook_url: str = "") -> Optional[Line]:
    token, saved = unseal(row.secret), row.details
    if not token or saved.get("via") != "twilio":
        return None
    account = TwilioAccount(saved["account_sid"], saved["sender"], token, saved.get("template_ref"))
    return Line(db, account, saved.get("webhook_url") or webhook_url, settings_row(db))


def patients_on(db: Session, number: str, timezone: str) -> List[Patient]:
    """Patients reached on this number: several when a family shares a phone."""
    return patients_by_number(db, [number], timezone)[number]


def patients_by_number(db: Session, numbers: List[str], timezone: str) -> Dict[str, List[Patient]]:
    found: Dict[str, List[Patient]] = {number: [] for number in numbers}
    if not found:
        return found

    def bare(column):
        for mark in (" ", "-", "(", ")", "."):
            column = func.replace(column, mark, "")
        return column

    # People type numbers in many ways, so the database only narrows it down by the last digits.
    endings = [f"%{number[-8:]}" for number in found]
    rows = db.scalars(select(Patient).where(
        or_(*(bare(column).like(end) for end in endings for column in (Patient.whatsapp_number, Patient.phone_number)))
    ).order_by(Patient.created_at))
    for patient in rows:
        found.get(full_number(patient.whatsapp_number or patient.phone_number, timezone), []).append(patient)
    return found


def find_chat(db: Session, number: str) -> Optional[WhatsAppChat]:
    return db.scalar(select(WhatsAppChat).where(WhatsAppChat.number == number)) if number else None


def chat_for(db: Session, number: str) -> WhatsAppChat:
    chat = find_chat(db, number)
    if not chat:
        chat = WhatsAppChat(number=number, consent="unknown", mode="bot", state={}, unread=0)
        db.add(chat)
        db.flush()
    return chat


def patient_consent(db: Session, patient: Patient) -> Optional[str]:
    """None when the patient has no WhatsApp number."""
    number = full_number(patient.whatsapp_number, current_clinic(db).timezone)
    if not number:
        return None
    chat = find_chat(db, number)
    return chat.consent if chat else "unknown"


def record_consent(db: Session, patient: Patient, agreed: bool) -> None:
    """What the patient told the front desk. Doesn't undo a STOP: only the patient can."""
    number = full_number(patient.whatsapp_number, current_clinic(db).timezone)
    if not number:
        return
    chat = chat_for(db, number)
    if chat.consent == "stopped" or (chat.consent == "granted") == agreed:
        return
    if not agreed and chat.consent != "granted":
        return  # leaves "only replies" and "never asked" as they are
    chat.consent, chat.consent_at = ("granted" if agreed else "declined"), now()
