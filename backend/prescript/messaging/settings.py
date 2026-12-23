"""What a clinic decides about its WhatsApp messaging. Stored as JSON in whatsapp_settings.config."""
import datetime
from typing import Annotated, List, Optional

from pydantic import BaseModel, Field, StringConstraints, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import WhatsAppSettings

HHMM = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
WebLink = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^(https://\S+)?$", max_length=500)]


def _text(limit: int):
    return Annotated[str, StringConstraints(strip_whitespace=True, max_length=limit)]


class OpenSession(BaseModel):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]  # a button
    start: HHMM
    end: HHMM

    @model_validator(mode="after")
    def _in_order(self):
        if self.start >= self.end:
            raise ValueError(f"{self.label} has to end after it starts")
        return self


class VisitType(BaseModel):
    """A kind of visit a patient can book. The instructions are the same for every patient."""
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=24)]  # a list row
    called: _text(60) = ""  # how messages refer to it: "Your {called} with Dr. Rao is booked"
    prep_line: _text(200) = ""  # goes inside a template, which can't hold line breaks
    prep_steps: _text(3000) = ""
    aftercare: _text(3000) = ""
    checkin: bool = False  # ask how they are two days later


class TimeOff(BaseModel):
    doctor_id: Optional[str] = None  # None: the whole clinic
    start: datetime.date
    end: datetime.date

    @model_validator(mode="after")
    def _in_order(self):
        if self.end < self.start:
            raise ValueError("Time off has to end on or after the day it starts")
        return self


class MessagingConfig(BaseModel):
    auto_reply: bool = True  # off: everything patients write waits for the clinic
    ai: bool = True  # off: the bot only follows buttons, lists and a few words
    phone: _text(40) = ""
    address: _text(300) = ""
    maps_url: WebLink = ""
    privacy_url: WebLink = ""
    open_days: List[Annotated[int, Field(ge=0, le=6)]] = [0, 1, 2, 3, 4, 5]  # Monday is 0
    sessions: List[OpenSession] = Field(
        default=[OpenSession(label="Morning", start="09:00", end="13:00"), OpenSession(label="Evening", start="16:00", end="18:00")],
        min_length=1, max_length=4,
    )
    visit_types: List[VisitType] = Field(
        default=[
            VisitType(name="Tooth pain", called="consultation"),
            VisitType(name="Check-up or cleaning", called="check-up"),
            VisitType(name="Braces or aligners", called="braces visit"),
            VisitType(name="Filling or root canal", called="treatment"),
            VisitType(name="Tooth removal", called="tooth removal"),
        ],
        max_length=8,
    )
    choose_doctor: bool = True
    time_off: List[TimeOff] = Field(default=[], max_length=100)
    facts: _text(3000) = ""  # anything else the assistant may tell patients (parking, fees, ...)

    @model_validator(mode="after")
    def _distinct(self):
        names = [t.name.lower() for t in self.visit_types]
        if len(set(names)) != len(names):
            raise ValueError("Two kinds of visit have the same name")
        sessions = sorted(self.sessions, key=lambda s: s.start)
        if any(a.end > b.start for a, b in zip(sessions, sessions[1:])):
            raise ValueError("Opening hours overlap")
        self.sessions, self.open_days = sessions, sorted(set(self.open_days))
        return self


def settings_row(db: Session) -> WhatsAppSettings:
    row = db.scalar(select(WhatsAppSettings))
    if not row:
        row = WhatsAppSettings(config={}, templates={}, contents={})
        db.add(row)
        db.flush()
    return row


def read_config(row: Optional[WhatsAppSettings]) -> MessagingConfig:
    try:
        return MessagingConfig.model_validate((row and row.config) or {})
    except ValidationError as error:  # saved by a version with other rules
        print(f"messaging settings ignored: {error}")
        return MessagingConfig()
