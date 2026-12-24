"""What the web form (links.py) shows and what submitting it does. The bot then carries on in the
chat, with the same messages as if the patient had answered there."""
import datetime
import re
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import open_record
from ..db.models import Clinic, Doctor, WhatsAppChat, WhatsAppMessage
from ..integrations.whatsapp import digits
from .chat import ANY_DOCTOR, MAX_UPCOMING, SEXES, TOO_CLOSE, Chat
from .line import open_line
from .links import read_token
from .slots import LOOK_AHEAD_DAYS, bookable_doctors, session_of
from .wording import doctor_name, when


class FormError(Exception):
    def __init__(self, message: str, code: int = 409):
        super().__init__(message)
        self.code = code


GONE = "This link has expired or was already used. Send us a message on WhatsApp for a new one."


def _open(db: Session, token: str, lock: bool = False) -> tuple[Chat, dict]:
    data = read_token(token)
    chat = data and open_record(db, WhatsAppChat, data["chat"])
    line = chat and db.get(Clinic, chat.clinic_id).is_active and open_line(db)
    if not line:
        raise FormError(GONE, 410)
    if lock:  # one submission of a chat at a time, and not while the bot is answering it
        db.execute(select(WhatsAppChat.id).where(WhatsAppChat.id == chat.id).with_for_update())
    if db.scalar(select(WhatsAppMessage.id).where(WhatsAppMessage.dedupe_key == f"form:{data['n']}")):
        raise FormError(GONE, 410)
    conversation = Chat(line, chat)
    conversation.state = {"book": dict(data["draft"])}
    if data["patient"] in conversation.patient_ids:
        chat.patient_id = data["patient"]
    return conversation, data


def _visit_being_moved(conversation: Chat):
    move = conversation.draft.get("move")
    if not move:
        return None
    visit = conversation.appointment(move)
    if not visit:
        raise FormError("That appointment has changed since. Please check it on WhatsApp.", 410)
    if visit.start_at - conversation.now < TOO_CLOSE and not conversation.draft.get("clinic_change"):
        raise FormError(f"Your appointment is very soon, so please call us on {conversation.line.phone()} to change it.", 410)
    return visit


def _free(conversation: Chat, doctor: str) -> list:
    """Free times, soonest first, for one doctor or ANY_DOCTOR."""
    visit = _visit_being_moved(conversation)
    first = conversation.now.date()
    if visit and conversation.draft.get("clinic_change"):  # the doctor can't make that day
        first = visit.start_at.date() + datetime.timedelta(days=1)
    return [s for day in conversation._slots(first, LOOK_AHEAD_DAYS, doctor).values() for s in day]


def show(db: Session, token: str, doctor: Optional[str] = None) -> dict:
    conversation, _ = _open(db, token)
    draft, config, line = conversation.draft, conversation.config, conversation.line
    visit = _visit_being_moved(conversation)
    doctors = bookable_doctors(db)
    doctor = doctor or draft.get("doctor") or ANY_DOCTOR
    if doctor not in [d.id for d in doctors]:
        doctor = ANY_DOCTOR
    days: dict = {}
    for slot in _free(conversation, doctor):
        days.setdefault(slot.start.date().isoformat(), []).append(
            {"start": slot.start.isoformat(), "session": config.sessions[session_of(config, slot.start)].label}
        )
    return {
        "clinic": line.clinic.name,
        "kind": "move" if visit else "book",
        "moving_from": when(visit.start_at) if visit else None,
        "patients": [] if visit else [{"id": p.id, "name": p.full_name} for p in conversation.patients],
        "patient_id": conversation.patient.id if conversation.patient else None,
        "reasons": [] if visit else list(dict.fromkeys(["Follow-up visit", *(t.name for t in config.visit_types), "Other"])),
        "reason": draft.get("reason"),
        "doctors": [{"id": d.id, "name": doctor_name(d), "specialty": d.specialty} for d in doctors]
        if not visit and config.choose_doctor and len(doctors) > 1 else [],
        "doctor": doctor,
        "day": draft.get("day") or draft.get("near"),
        "days": days,
        "whatsapp": f"https://wa.me/{digits(line.account.number)}",
    }


def submit(db: Session, token: str, answers: dict) -> dict:
    conversation, data = _open(db, token, lock=True)
    draft = conversation.draft
    visit = _visit_being_moved(conversation)
    start = answers["start"].replace(tzinfo=None)
    doctor_id = draft.get("doctor") if visit else answers.get("doctor")
    if doctor_id not in [d.id for d in bookable_doctors(db)]:
        doctor_id = ANY_DOCTOR
    slot = next((s for s in _free(conversation, doctor_id) if s.start == start), None)
    # Locked until this is saved, so two patients can't both get the time.
    doctor = slot and db.scalar(select(Doctor).where(Doctor.id == slot.doctor_id).with_for_update(of=Doctor))
    if not doctor or not any(s.start == start for s in _free(conversation, doctor.id)):
        raise FormError("Sorry, that time was just taken. Please pick another.")
    key = f"form:{data['n']}"  # the reply carries it: a link works once
    if visit:
        conversation.send_move(visit, start, doctor, key)
    else:
        if len(conversation._upcoming()) + sum(not r.moves for r in conversation._requested()) >= MAX_UPCOMING:
            raise FormError("You already have several visits booked. Please message the clinic on WhatsApp.")
        reason = " ".join((answers.get("reason") or "").split())[:200]
        if not reason:
            raise FormError("Please say what the visit is for.", 422)
        _choose_patient(conversation, answers)
        conversation.send_request(reason, start, doctor, key)
    conversation.chat.state = {}
    conversation.chat.mode = "bot"
    return {"when": when(start), "doctor": doctor_name(doctor), "whatsapp": f"https://wa.me/{digits(conversation.line.account.number)}"}


def _choose_patient(conversation: Chat, answers: dict) -> None:
    chosen = answers.get("patient_id")
    if chosen:
        if chosen not in conversation.patient_ids:
            raise FormError("Please choose who the visit is for.", 422)
        conversation.chat.patient_id = chosen
        return
    name = " ".join((answers.get("name") or "").split())
    age, sex, email = answers.get("age"), answers.get("sex") or "none", (answers.get("email") or "").strip()
    if not 2 <= len(name) <= 80:
        raise FormError("Please type the patient's full name.", 422)
    if not age or not 1 <= age <= 120:
        raise FormError("Please give the age as a number.", 422)
    if sex not in SEXES:
        raise FormError("Please choose a gender.", 422)
    if email and (len(email) > 320 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", email)):
        raise FormError("That doesn't look like an email address.", 422)
    conversation.register({"name": name, "age": age, "sex": sex, "email": email or None})
