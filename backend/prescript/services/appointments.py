"""Booking, status changes and notifications for appointments."""
import dataclasses
import datetime
import traceback
from typing import Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import open_record, session_scope
from ..db.models import ACTIVE_APPOINTMENT_STATUSES, Appointment, Doctor, Patient, User, Visit, now
from ..integrations.base import Recipient
from ..integrations.dispatch import send_to_recipient
from ..messaging import notices
from ..messaging.line import Line, find_chat, open_line
from ..pipeline.extraction import NextVisit
from ..pipeline.notify import notify_follow_up
from .clinic import current_clinic
from .connections import accounts_for
from .records import (
    audit,
    doctor_recipient,
    patient_recipient,
    prescription_from_visit,
    treatment_history,
    visit_to_dict,
)


class SlotConflict(ValueError):
    pass


def find_conflict(db: Session, doctor_id: Optional[str], start_at, end_at, *ignore_ids: str) -> Optional[Appointment]:
    if not doctor_id:
        return None
    stmt = select(Appointment).where(
        Appointment.doctor_id == doctor_id,
        Appointment.status.in_(ACTIVE_APPOINTMENT_STATUSES),
        Appointment.start_at < end_at,
        Appointment.end_at > start_at,
    )
    if ignore_ids:
        stmt = stmt.where(Appointment.id.not_in(ignore_ids))
    return db.scalar(stmt.limit(1))


def book(
    db: Session,
    patient: Patient,
    doctor: Optional[Doctor],
    start_at: datetime.datetime,
    actor: Optional[User],
    duration_minutes: Optional[int] = None,
    reason: Optional[str] = None,
    location: Optional[str] = None,
    source: str = "manual",
    origin_visit_id: Optional[str] = None,
    allow_overlap: bool = False,
    requested: bool = False,
    moves: Optional[Appointment] = None,
) -> Appointment:
    """Book a slot, or with requested=True file a request at the patient's preferred
    time for the doctor to approve (it doesn't hold the slot, so no clash check yet)."""
    clinic = current_clinic(db)
    end_at = start_at + datetime.timedelta(minutes=duration_minutes or clinic.default_slot_minutes)
    if not allow_overlap and not requested:
        clash = find_conflict(db, doctor.id if doctor else None, start_at, end_at)
        if clash:
            raise SlotConflict(
                f"{doctor.full_name} already has {clash.patient.full_name} at {clash.start_at:%d %b %H:%M}"
            )
    appointment = Appointment(
        patient_id=patient.id,
        doctor_id=doctor.id if doctor else None,
        start_at=start_at,
        end_at=end_at,
        reason=reason or "Follow-up",
        location=location or clinic.name,
        source=source,
        origin_visit_id=origin_visit_id,
        status="requested" if requested else "scheduled",
        created_by=actor.id if actor else None,
        notification_results={"moves": {"id": moves.id, "start_at": moves.start_at.isoformat()}} if moves else None,
    )
    db.add(appointment)
    db.flush()
    audit(db, actor, "appointment.move_requested" if moves else "appointment.requested" if requested else "appointment.booked", "appointment", appointment.id,
          f"{patient.full_name} with {doctor.full_name if doctor else 'unassigned'} on {start_at:%Y-%m-%d %H:%M}")
    return appointment


MOVED = "Moved at the patient's request"


def move_requests(db: Session, appointment: Appointment) -> list[Appointment]:
    """Requests still waiting to move this visit."""
    waiting = db.scalars(select(Appointment).where(
        Appointment.patient_id == appointment.patient_id, Appointment.status == "requested", Appointment.id != appointment.id,
    )).unique()
    return [r for r in waiting if r.moves and r.moves["id"] == appointment.id]


def drop_move_requests(db: Session, appointment: Appointment, why: str) -> None:
    for request in move_requests(db, appointment):
        request.status, request.cancel_reason = "cancelled", why
        audit(db, None, "appointment.move_request_dropped", "appointment", request.id, why)


def request_move(db: Session, appointment: Appointment, doctor: Doctor, start_at: datetime.datetime) -> Appointment:
    """The patient asks for another time. The visit stays as booked until the clinic approves."""
    drop_move_requests(db, appointment, "The patient asked for a different time")
    return book(
        db, appointment.patient, doctor, start_at, None,
        duration_minutes=int((appointment.end_at - appointment.start_at).total_seconds() // 60),
        reason=appointment.reason, location=appointment.location, source="whatsapp",
        origin_visit_id=appointment.origin_visit_id, requested=True, moves=appointment,
    )


def approve(
    db: Session,
    appointment: Appointment,
    actor: User,
    start_at: Optional[datetime.datetime] = None,
    duration_minutes: Optional[int] = None,
    allow_overlap: bool = False,
) -> Appointment:
    """Accept a request, at the time asked for or at the slot the doctor dropped it on."""
    if appointment.status != "requested":
        raise ValueError("Only pending requests can be approved")
    start = start_at or appointment.start_at
    minutes = duration_minutes or int((appointment.end_at - appointment.start_at).total_seconds() // 60)
    end = start + datetime.timedelta(minutes=minutes)
    old = db.get(Appointment, appointment.moves["id"]) if appointment.moves else None
    if old and old.status not in ("scheduled", "confirmed"):
        old = None
    if not allow_overlap:
        # The visit being moved gives up its time, so it can't clash.
        clash = find_conflict(db, appointment.doctor_id, start, end, appointment.id, *([old.id] if old else []))
        if clash:
            raise SlotConflict(f"Clashes with {clash.patient.full_name} at {clash.start_at:%H:%M}")
    appointment.start_at, appointment.end_at = start, end
    appointment.status = "confirmed"
    if old:
        old.status, old.cancel_reason = "cancelled", f"{MOVED} to {start:%d %b %Y, %I:%M %p}"
        appointment.notes = old.notes
        audit(db, actor, "appointment.rescheduled", "appointment", old.id, f"Moved to {start:%Y-%m-%d %H:%M} at the patient's request")
    audit(db, actor, "appointment.approved", "appointment", appointment.id, f"For {start:%Y-%m-%d %H:%M}")
    return appointment


STATUS_TIMESTAMPS = {"checked_in": "checked_in_at", "completed": "completed_at"}


def set_status(db: Session, appointment: Appointment, status: str, actor: Optional[User], reason: Optional[str] = None) -> Appointment:
    appointment.status = status
    stamp = STATUS_TIMESTAMPS.get(status)
    if stamp and not getattr(appointment, stamp):
        setattr(appointment, stamp, now())
    if status == "cancelled":
        appointment.cancel_reason = reason
    if status not in ("requested", "scheduled", "confirmed"):
        drop_move_requests(db, appointment, f"The visit it would move is now {status.replace('_', ' ')}")
    audit(db, actor, f"appointment.{status}", "appointment", appointment.id, reason or "")
    return appointment


def _latest_context_visit(db: Session, appointment: Appointment, history: list) -> Optional[Visit]:
    """Which visit leads the 'Most Recent Visit' block: the visit that asked for
    this follow-up if known, else the booked doctor's latest, else the latest
    overall (mirrors schedule_manual_next_visit's doctor_name tie-break)."""
    if appointment.origin_visit_id:
        origin = db.get(Visit, appointment.origin_visit_id)
        if origin:
            return origin
    if not history:
        return None
    own = [v for v in history if v.doctor_id and v.doctor_id == appointment.doctor_id]
    return own[-1] if own else history[-1]


def _without_whatsapp(recipient: Recipient) -> Recipient:
    return dataclasses.replace(recipient, whatsapp_number=None)


def notify_booking(appointment_id: str, patient_whatsapp: bool = True) -> None:
    """Background job: calendar invite + multi-channel notification with the
    full treatment history PDF, exactly as the CLI scheduler did. With patient messaging on,
    the patient gets its WhatsApp template instead of the general one. patient_whatsapp=False:
    they booked in the chat and know."""
    with session_scope() as db:
        appointment = open_record(db, Appointment, appointment_id)
        if not appointment:
            return
        patient, doctor = appointment.patient, appointment.doctor
        history = treatment_history(db, patient.id, before=appointment.start_at.date())
        if appointment.origin_visit_id and not any(v.id == appointment.origin_visit_id for v in history):
            origin = db.get(Visit, appointment.origin_visit_id)
            if origin:
                history.append(origin)
        latest = _latest_context_visit(db, appointment, history)
        line = open_line(db)
        recipient = patient_recipient(patient)

        next_visit = NextVisit(
            date=appointment.start_at.date().isoformat(),
            time=appointment.start_at.strftime("%H:%M"),
            reason=appointment.reason,
            location=appointment.location,
        )
        prescription = prescription_from_visit(latest, patient, doctor, next_visit)
        try:
            results = notify_follow_up(
                accounts_for(db),
                prescription,
                appointment.start_at,
                appointment.end_at,
                [visit_to_dict(v) for v in history],
                _without_whatsapp(recipient) if line or not patient_whatsapp else recipient,
                [doctor_recipient(doctor)] if doctor else [],
                exclude_visit_id=latest.id if latest else None,
                timezone=current_clinic(db).timezone,
            )
        except Exception as error:
            traceback.print_exc()
            results = {"error": f"{type(error).__name__}: {error}"}
        if line:
            results.setdefault("patient", {})["whatsapp"] = notices.booked(line, appointment) if patient_whatsapp else "sent"

        appointment.notification_results = results
        appointment.calendar_event_link = results.get("event_link")
        appointment.notified_at = now()


def _patient_notice(line: Line, appointment: Appointment, kind: str) -> Optional[str]:
    """The WhatsApp template for a change, or None when the general one has to do."""
    if kind == "cancelled":
        return notices.cancelled(line, appointment)
    if kind == "rescheduled":
        return notices.booked(line, appointment)
    if kind == "declined":
        told = notices.declined(line, appointment)
        if told:
            return told
    chat = find_chat(line.db, line.number_of(appointment.patient))
    # A request made in the chat is answered even for "no reminders" (replies_only).
    agreed = line.may_notify(chat) or (kind == "declined" and notices.answers_request(chat, appointment, "appointment_booked"))
    return None if agreed else notices.NOT_AGREED


def notify_visit(appointment_id: str, event: str) -> None:
    """Background job: what a patient gets on WhatsApp when they missed a visit, or after it."""
    with session_scope() as db:
        appointment = open_record(db, Appointment, appointment_id)
        line = appointment and open_line(db)
        if not line:
            return
        result = {"missed": notices.missed, "completed": notices.completed}[event](line, appointment)
        if result:
            _note_result(appointment, event, result)


def _note_result(appointment: Appointment, event: str, whatsapp: str) -> None:
    appointment.notification_results = {**(appointment.notification_results or {}), event: {"patient": {"whatsapp": whatsapp}}}


def ask_new_time(line: Line, appointment: Appointment, actor: User) -> str:
    """Asks the patient to pick another time in the chat. The visit stays booked until they do."""
    result = notices.ask_new_time(line, appointment)
    _note_result(appointment, notices.NEW_TIME_KEY, result)
    audit(line.db, actor, "appointment.new_time_asked", "appointment", appointment.id, result)
    return result


def notify_change(appointment_id: str, kind: str, patient_whatsapp: bool = True) -> None:
    """Short text notice for reschedules, cancellations and declined requests. patient_whatsapp=False:
    the patient made the change in the chat."""
    with session_scope() as db:
        appointment = open_record(db, Appointment, appointment_id)
        if not appointment:
            return
        patient, doctor = appointment.patient, appointment.doctor
        when = appointment.start_at.strftime("%A, %d %B %Y at %I:%M %p")
        doctor_name = doctor.full_name if doctor else "your doctor"
        if kind == "declined":
            subject = f"Appointment request declined: {patient.full_name}"
            text = (
                f"{doctor_name} can't see {patient.full_name} on {when} as requested. "
                "Please contact the clinic to pick another time."
            )
            if appointment.cancel_reason:
                text += f"\nReason: {appointment.cancel_reason}"
            old = appointment.moves and db.get(Appointment, appointment.moves["id"])
            if old and old.status in ("scheduled", "confirmed"):
                text += f"\nThe appointment on {old.start_at:%A, %d %B %Y at %I:%M %p} is still booked."
        elif kind == "cancelled":
            subject = f"Appointment cancelled: {patient.full_name}"
            text = f"The appointment for {patient.full_name} with {doctor_name} on {when} has been cancelled."
            if appointment.cancel_reason:
                text += f"\nReason: {appointment.cancel_reason}"
        else:
            subject = f"Appointment rescheduled: {patient.full_name}"
            text = (
                f"The appointment for {patient.full_name} with {doctor_name} has moved to {when}.\n"
                f"Location: {appointment.location or 'TBD'}"
            )
        accounts, line = accounts_for(db), open_line(db)
        recipient = patient_recipient(patient)
        template_result = "sent" if not patient_whatsapp else _patient_notice(line, appointment, kind) if line else None
        results = {"patient": send_to_recipient(accounts, _without_whatsapp(recipient) if template_result else recipient, subject, text)}
        if template_result:
            results["patient"]["whatsapp"] = template_result
        if doctor:
            results["doctor"] = send_to_recipient(accounts, doctor_recipient(doctor), subject, text)
        appointment.notification_results = {**(appointment.notification_results or {}), kind: results}
