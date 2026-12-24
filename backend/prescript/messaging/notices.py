"""Messages the clinic sends first: which template, with what in it, and when it's due.

Each function says what happened in the words the appointment's notification list uses
("sent", "skipped (why)", "error: why")."""
import datetime
from typing import Optional

from sqlalchemy import select

from ..db import open_record, session_scope
from ..db.models import ACTIVE_APPOINTMENT_STATUSES, Appointment, Patient, Visit, WhatsAppChat, WhatsAppMessage, now
from ..pipeline.text import valid_iso_date
from .line import Line, Option, find_chat, open_line
from .wording import clock, doctor_name, first_name, visit_called, visit_type_for, when, when_from

HOUR = datetime.timedelta(hours=1)
NOT_AGREED = "skipped (hasn't agreed to WhatsApp updates)"
NEW_TIME_KEY = "new_time"
SEX = {"F": "Female", "M": "Male"}
BOOKED = ("welcome_with_appointment", "appointment_booked")


def _chat(line: Line, patient: Patient) -> Optional[WhatsAppChat]:
    return find_chat(line.db, line.number_of(patient))


def _outcome(message: Optional[WhatsAppMessage]) -> str:
    if not message:
        return "skipped (already sent)"
    if message.status == "queued":
        return "waiting until 8 am"
    return f"error: {message.error}" if message.status == "failed" else "sent"


def answers_request(chat: Optional[WhatsAppChat], appointment: Optional[Appointment], template: Optional[str]) -> bool:
    """The clinic's answer to a booking the patient asked for in the chat. Someone who chose "Book, no
    reminders" (replies_only) still gets it: it's a reply to them, not the clinic writing first."""
    return bool(chat and appointment and chat.consent == "replies_only" and appointment.source == "whatsapp" and template in BOOKED)


def _send(line: Line, appointment: Appointment, template: str, values: list, key: Optional[str] = None) -> str:
    chat = _chat(line, appointment.patient)
    if not line.number_of(appointment.patient):
        return "skipped (no contact info)"
    if not line.may_notify(chat) and not answers_request(chat, appointment, template):
        return NOT_AGREED
    return _outcome(line.notice(chat, template, values, dedupe_key=key, appointment=appointment))


def _details(patient: Patient, today: datetime.date) -> list:
    born = patient.date_of_birth
    age = born and today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return [patient.full_name, age and str(age), SEX.get(patient.sex or "", patient.sex), patient.email]


def booked(line: Line, appointment: Appointment) -> str:
    """The clinic booked a visit or moved one."""
    patient, config = appointment.patient, line.config
    visit, doctor = visit_called(appointment.reason, config), doctor_name(appointment.doctor)
    chat = _chat(line, patient)
    key = f"booked:{appointment.id}:{appointment.start_at.isoformat()}"
    first_visit = (
        now() - patient.created_at < datetime.timedelta(days=7) and chat and not chat.last_inbound_at
        and not line.db.scalar(select(Appointment.id).where(Appointment.patient_id == patient.id, Appointment.id != appointment.id).limit(1))
    )
    if first_visit and line.approved("welcome_with_appointment"):
        result = _send(line, appointment, "welcome_with_appointment", [
            first_name(patient.full_name), line.clinic.name, visit.capitalize(), doctor, when(appointment.start_at), line.address(),
            *_details(patient, line.now().date()),
        ], key=f"welcome:{patient.id}")
        if result != "skipped (already sent)":
            return result
    return _send(line, appointment, "appointment_booked", [
        first_name(patient.full_name), visit, doctor, when(appointment.start_at), line.address(), line.clinic.name,
    ], key=key)


def declined(line: Line, appointment: Appointment) -> Optional[str]:
    """The clinic turned down a time the patient asked for in the chat. Said in the chat, with a way to
    pick another time, while WhatsApp still lets us write freely (24 hours). None: the general message has to do."""
    chat = _chat(line, appointment.patient)
    if appointment.source != "whatsapp" or not chat or chat.consent in ("stopped", "declined") or not line.window_open(chat):
        return None
    because = f" ({appointment.cancel_reason.strip().rstrip('.')})" if (appointment.cancel_reason or "").strip() else ""
    old = appointment.moves and line.db.get(Appointment, appointment.moves["id"])
    if old and old.status not in ("scheduled", "confirmed"):
        old = None
    stays = ""
    if old:  # asked to move a visit; unless the clinic itself can't make it, that one still stands
        asked_by_clinic = NEW_TIME_KEY in (old.notification_results or {})
        stays = "" if asked_by_clinic else f"Your appointment is still on {when(old.start_at)}. "
    message = line.reply(  # C2.9, C5.11
        chat,
        f"Sorry, {first_name(appointment.patient.full_name)}, the clinic can't see you on {when(appointment.start_at)} as you asked{because}. "
        f"{stays}Would you like to pick another time?",
        [Option(f"move:{old.id}" if old else "book", "Pick another time"), Option("talk_to_clinic", "Talk to the clinic")],
        sender="clinic", appointment=appointment,
    )
    line.db.commit()
    return f"error: {message.error}" if message.status == "failed" else "sent"


def cancelled(line: Line, appointment: Appointment) -> str:
    return _send(line, appointment, "appointment_cancelled_by_clinic", [
        first_name(appointment.patient.full_name), when(appointment.start_at), line.phone(), line.clinic.name,
    ], key=f"cancelled:{appointment.id}:{appointment.start_at.isoformat()}")


def missed(line: Line, appointment: Appointment) -> str:
    if appointment.start_at.date() != line.now().date():
        return "skipped (only sent the same day)"
    return _send(line, appointment, "appointment_missed", [first_name(appointment.patient.full_name), line.clinic.name], key=f"missed:{appointment.id}")


def ask_new_time(line: Line, appointment: Appointment) -> str:
    """The doctor can't make it: the patient picks another time in the chat."""
    return _send(line, appointment, "appointment_needs_new_time", [
        first_name(appointment.patient.full_name), doctor_name(appointment.doctor), when(appointment.start_at), line.phone(), line.clinic.name,
    ], key=f"{NEW_TIME_KEY}:{appointment.id}:{appointment.start_at.isoformat()}")


def completed(line: Line, appointment: Appointment) -> Optional[str]:
    kind = visit_type_for(appointment.reason, line.config)
    if not kind or not kind.aftercare:
        return None
    return _send(line, appointment, "care_instructions_ready", [
        first_name(appointment.patient.full_name), visit_called(appointment.reason, line.config), line.clinic.name,
    ], key=f"care:{appointment.id}")


def still_true(line: Line, message: WhatsAppMessage) -> bool:
    """Whether a message that waited (overnight, or for its day) should still go."""
    chat = line.db.get(WhatsAppChat, message.chat_id)
    appointment = message.appointment_id and line.db.get(Appointment, message.appointment_id)
    if chat.consent in ("stopped", "declined") or (
        message.template != "clinic_replied" and chat.consent != "granted" and not answers_request(chat, appointment, message.template)
    ):
        return False
    if not appointment or message.template in ("care_instructions_ready", "aftercare_checkin"):
        return True
    if message.template == "appointment_cancelled_by_clinic":
        return appointment.status == "cancelled"
    if message.template == "appointment_missed":
        return appointment.status == "no_show"
    same_time = not message.dedupe_key or ":20" not in message.dedupe_key or message.dedupe_key.endswith(appointment.start_at.isoformat())
    return appointment.status in ACTIVE_APPOINTMENT_STATUSES and same_time and appointment.start_at > line.now()


# ---------- what falls due (worker.tick, in the daytime) ----------

def send_due(line: Line) -> None:
    for step in (_before_visits, _new_time_followups, _checkins, _welcomes, _followups):
        step(line)
        line.db.commit()


def _keys_used(line: Line, appointments: list) -> set:
    if not appointments:
        return set()
    return set(line.db.scalars(select(WhatsAppMessage.dedupe_key).where(
        WhatsAppMessage.appointment_id.in_([a.id for a in appointments]), WhatsAppMessage.dedupe_key.is_not(None)
    )))


def _before_visits(line: Line) -> None:
    at, config = line.now(), line.config
    upcoming = list(line.db.scalars(select(Appointment).where(
        Appointment.start_at > at, Appointment.start_at <= at + 48 * HOUR, Appointment.status.in_(("scheduled", "confirmed")),
    ).order_by(Appointment.start_at)).unique())
    used = _keys_used(line, upcoming)
    for a in upcoming:
        stamp, left = a.start_at.isoformat(), a.start_at - at
        if f"{NEW_TIME_KEY}:{a.id}:{stamp}" in used:
            continue  # the doctor can't make this time
        kind = visit_type_for(a.reason, config)
        name, visit, doctor = first_name(a.patient.full_name), visit_called(a.reason, config), doctor_name(a.doctor)
        short_notice = a.start_at - a.created_at < 24 * HOUR
        prep, reminder, today = (f"{what}:{a.id}:{stamp}" for what in ("prep", "reminder", "today"))

        if left <= 2 * HOUR:
            if left > HOUR / 4 and today not in used and line.approved("appointment_today"):
                _send(line, a, "appointment_today", [name, clock(a.start_at), line.clinic.name], key=today)
            continue
        if kind and kind.prep_steps and prep not in used and (left > 24 * HOUR or short_notice):
            _send(line, a, "preparation_steps_ready", [name, visit, when(a.start_at), line.clinic.name], key=prep)
        if left > 24 * HOUR or reminder in used or short_notice or _just_told(line, a):
            continue
        if kind and kind.prep_line and line.approved("appointment_reminder_preparation"):
            _send(line, a, "appointment_reminder_preparation", [name, visit, doctor, when_from(a.start_at, at), kind.prep_line, line.clinic.name], key=reminder)
        else:
            _send(line, a, "appointment_reminder", [name, visit, doctor, when_from(a.start_at, at), line.clinic.name], key=reminder)


def _just_told(line: Line, appointment: Appointment) -> bool:
    """A visit moved to tomorrow was announced a moment ago."""
    return bool(line.db.scalar(select(WhatsAppMessage.id).where(
        WhatsAppMessage.appointment_id == appointment.id, WhatsAppMessage.template.in_(BOOKED), WhatsAppMessage.created_at > now() - 6 * HOUR,
    ).limit(1)))


def _new_time_followups(line: Line) -> None:
    asked = line.db.scalars(select(WhatsAppMessage).where(
        WhatsAppMessage.template == "appointment_needs_new_time", WhatsAppMessage.status.in_(("sent", "delivered", "read")),
        WhatsAppMessage.created_at.between(now() - 36 * HOUR, now() - 12 * HOUR),
    )).unique()
    for message in asked:
        appointment, chat = line.db.get(Appointment, message.appointment_id), line.db.get(WhatsAppChat, message.chat_id)
        answered = chat.last_inbound_at and chat.last_inbound_at > message.created_at
        if answered or not still_true(line, message):
            continue
        _send(line, appointment, "appointment_new_time_followup", [
            first_name(appointment.patient.full_name), when(appointment.start_at), line.phone(), line.clinic.name,
        ], key=f"new_time_again:{appointment.id}:{appointment.start_at.isoformat()}")


def _checkins(line: Line) -> None:
    done = list(line.db.scalars(select(Appointment).where(
        Appointment.status == "completed", Appointment.completed_at.between(now() - 96 * HOUR, now() - 48 * HOUR),
    )).unique())
    used = _keys_used(line, done)
    for a in done:
        kind = visit_type_for(a.reason, line.config)
        if kind and kind.checkin and f"checkin:{a.id}" not in used:
            _send(line, a, "aftercare_checkin", [first_name(a.patient.full_name), visit_called(a.reason, line.config), line.clinic.name], key=f"checkin:{a.id}")


def welcome(patient_id: str) -> None:
    """Background job: the front desk just registered a patient who agreed to updates. At night _welcomes
    does it at 8 am instead, unless a visit was booked by then: that has its own welcome."""
    with session_scope() as db:
        patient = open_record(db, Patient, patient_id)
        line = patient and open_line(db)
        if line and not line.quiet():
            _welcome(line, patient)


def _welcomes(line: Line) -> None:
    """Whoever `welcome` didn't reach: registered at night, or the app stopped in between."""
    for patient in line.db.scalars(select(Patient).where(Patient.created_at > now() - 24 * HOUR, Patient.whatsapp_number.is_not(None))).unique():
        _welcome(line, patient)


def _welcome(line: Line, patient: Patient) -> None:
    """Once per patient, and only on a number that has never written to the clinic."""
    chat, key = _chat(line, patient), f"welcome:{patient.id}"
    if patient.created_at < now() - 24 * HOUR or not line.may_notify(chat) or chat.last_inbound_at:
        return
    if line.db.scalar(select(Appointment.id).where(Appointment.patient_id == patient.id).limit(1)):
        return
    if not line.db.scalar(select(WhatsAppMessage.id).where(WhatsAppMessage.dedupe_key == key)):
        line.notice(chat, "welcome_registered", [first_name(patient.full_name), line.clinic.name, *_details(patient, line.now().date())], dedupe_key=key)


def _followups(line: Line) -> None:
    """The doctor asked to see the patient again and nothing is booked yet."""
    today = line.now().date()
    visits = line.db.scalars(select(Visit).where(Visit.visit_date > today - datetime.timedelta(days=400), Visit.next_visit_note.is_not(None)))
    for visit in visits.unique():
        due = (visit.next_visit_note or {}).get("date")
        if not valid_iso_date(due):
            continue
        due = datetime.date.fromisoformat(due)
        if today <= due <= today + datetime.timedelta(days=3):
            chat = _chat(line, visit.patient)
            key = f"followup:{visit.id}:1"
            if line.may_notify(chat) and not line.db.scalar(select(WhatsAppMessage.id).where(WhatsAppMessage.dedupe_key == key)):
                send_followup(line, chat, visit, due, key)


def has_upcoming(line: Line, patient_id: str) -> bool:
    return bool(line.db.scalar(select(Appointment.id).where(
        Appointment.patient_id == patient_id, Appointment.start_at > line.now(), Appointment.status.in_(ACTIVE_APPOINTMENT_STATUSES)
    ).limit(1)))


def send_followup(line: Line, chat: WhatsAppChat, visit: Visit, due: datetime.date, key: str, send_at: Optional[datetime.datetime] = None) -> None:
    if not has_upcoming(line, visit.patient_id):
        line.notice(chat, "followup_visit_due", [
            first_name(visit.patient.full_name), doctor_name(visit.doctor), f"{due.day} {due:%B}", line.clinic.name,
        ], dedupe_key=key, send_at=send_at)


def repeat_followup(visit_id: str, count: int) -> None:
    """Background job: the patient asked to be reminded again in 3 days."""
    with session_scope() as db:
        visit = open_record(db, Visit, visit_id)
        line = visit and open_line(db)
        chat = line and _chat(line, visit.patient)
        if chat and line.may_notify(chat):
            due = datetime.date.fromisoformat(visit.next_visit_note["date"])
            send_followup(line, chat, visit, due, f"followup:{visit_id}:{count}", send_at=now() + 72 * HOUR)


def clinic_replied(line: Line, chat: WhatsAppChat) -> str:
    """A staff reply written after the 24 hours: ask the patient to tap, which lets it through."""
    if chat.consent in ("stopped", "declined"):
        return "skipped (asked for no messages)"
    name = first_name(chat.patient.full_name) if chat.patient else first_name(chat.profile_name or "")
    since = chat.last_inbound_at.isoformat() if chat.last_inbound_at else ""
    return _outcome(line.notice(chat, "clinic_replied", [name, line.clinic.name], dedupe_key=f"replied:{chat.id}:{since}"))
