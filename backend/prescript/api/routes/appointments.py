import datetime
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import and_, exists, func, select
from sqlalchemy.orm import Session, aliased

from ...db import get_db
from ...db.models import Appointment, Doctor, User, Visit
from ...messaging.line import open_line
from ...services import appointments as svc
from ...services.clinic import clinic_now
from ..deps import current_user, doctor_scope, get_accessible_patient
from ..schemas import AppointmentApproveIn, AppointmentDeclineIn, AppointmentIn, AppointmentPatch, AppointmentStatusIn
from ..serializers import appointment_out

router = APIRouter(prefix="/appointments", tags=["appointments"])


def _get_scoped(db: Session, appointment_id: str, user: User) -> Appointment:
    appointment = db.get(Appointment, appointment_id)
    scope = doctor_scope(user)
    if not appointment or (scope and appointment.doctor_id != scope):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Appointment not found")
    return appointment


def _doctor_for_booking(db: Session, user: User, doctor_id: Optional[str]) -> Optional[Doctor]:
    scope = doctor_scope(user)
    if scope:
        # Doctors book into their own calendar only.
        if doctor_id and doctor_id != scope:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Doctors can only book their own appointments")
        doctor_id = scope
    if not doctor_id:
        return None
    doctor = db.get(Doctor, doctor_id)
    if not doctor:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Doctor not found")
    return doctor


def _is_first_consultation():
    """True for a consultation with no earlier one on the patient's record. A column in the
    list query rather than a second query: the database can be far away."""
    earlier = aliased(Appointment)
    return and_(
        func.lower(Appointment.reason).like("%consult%"),
        ~exists(
            select(earlier.id).where(
                earlier.patient_id == Appointment.patient_id,
                earlier.start_at < Appointment.start_at,
                earlier.status.not_in(("requested", "cancelled")),
                func.lower(earlier.reason).like("%consult%"),
            )
        ),
    )


@router.get("")
def list_appointments(
    start: Optional[datetime.date] = None,
    end: Optional[datetime.date] = None,
    doctor_id: Optional[str] = None,
    patient_id: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    q: Optional[str] = None,
    limit: int = Query(500, le=2000),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Appointment, _is_first_consultation())
    scope = doctor_scope(user)
    if scope:
        stmt = stmt.where(Appointment.doctor_id == scope)
    elif doctor_id:
        stmt = stmt.where(Appointment.doctor_id == doctor_id)
    if patient_id:
        stmt = stmt.where(Appointment.patient_id == patient_id)
    if start:
        stmt = stmt.where(Appointment.start_at >= datetime.datetime.combine(start, datetime.time.min))
    if end:
        stmt = stmt.where(Appointment.start_at < datetime.datetime.combine(end + datetime.timedelta(days=1), datetime.time.min))
    if status_filter:
        stmt = stmt.where(Appointment.status.in_(status_filter.split(",")))
    rows = db.execute(stmt.order_by(Appointment.start_at).limit(limit)).unique().all()
    if q:
        needle = q.lower()
        rows = [(a, first) for a, first in rows if needle in a.patient.full_name.lower() or needle in (a.patient.mrn or "").lower()]
    return [{**appointment_out(a), "first_consultation": bool(first)} for a, first in rows]


@router.post("", status_code=201)
def create_appointment(
    body: AppointmentIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    doctor = _doctor_for_booking(db, user, body.doctor_id)
    patient = get_accessible_patient(body.patient_id, user, db)
    if body.origin_visit_id:
        visit = db.get(Visit, body.origin_visit_id)
        if not visit or visit.patient_id != patient.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Visit not found")
    try:
        appointment = svc.book(
            db, patient, doctor, body.start_at.replace(tzinfo=None), user,
            duration_minutes=body.duration_minutes, reason=body.reason, location=body.location,
            source="prescription" if body.origin_visit_id else "manual",
            origin_visit_id=body.origin_visit_id, allow_overlap=body.allow_overlap, requested=body.request,
        )
    except svc.SlotConflict as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error))
    db.commit()
    # A request is only announced once the doctor approves it.
    if body.notify and not body.request:
        background.add_task(svc.notify_booking, appointment.id)
    return appointment_out(appointment)


@router.get("/{appointment_id}")
def get_appointment(appointment_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return appointment_out(_get_scoped(db, appointment_id, user))


@router.patch("/{appointment_id}")
def update_appointment(
    appointment_id: str,
    body: AppointmentPatch,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    appointment = _get_scoped(db, appointment_id, user)
    moved = False
    if body.doctor_id is not None and body.doctor_id != appointment.doctor_id:
        doctor = _doctor_for_booking(db, user, body.doctor_id)
        appointment.doctor_id = doctor.id if doctor else None
        moved = True
    if body.start_at or body.duration_minutes:
        start = (body.start_at or appointment.start_at).replace(tzinfo=None)
        minutes = body.duration_minutes or int((appointment.end_at - appointment.start_at).total_seconds() // 60)
        moved = moved or start != appointment.start_at
        appointment.start_at = start
        appointment.end_at = start + datetime.timedelta(minutes=minutes)
    if moved and not body.allow_overlap:
        clash = svc.find_conflict(db, appointment.doctor_id, appointment.start_at, appointment.end_at, appointment.id)
        if clash:
            raise HTTPException(status.HTTP_409_CONFLICT, f"Clashes with {clash.patient.full_name} at {clash.start_at:%H:%M}")
    for field in ("reason", "location", "notes"):
        value = getattr(body, field)
        if value is not None:
            setattr(appointment, field, value)
    if moved:
        svc.drop_move_requests(db, appointment, "The clinic moved the visit")
        svc.audit(db, user, "appointment.rescheduled", "appointment", appointment.id, f"Now {appointment.start_at:%Y-%m-%d %H:%M}")
    db.commit()
    if moved and body.notify:
        background.add_task(svc.notify_change, appointment.id, "rescheduled")
    return appointment_out(appointment)


@router.post("/{appointment_id}/status")
def change_status(
    appointment_id: str,
    body: AppointmentStatusIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    appointment = _get_scoped(db, appointment_id, user)
    svc.set_status(db, appointment, body.status, user, body.reason)
    db.commit()
    if body.notify:
        if body.status == "cancelled":
            background.add_task(svc.notify_change, appointment.id, "cancelled")
        elif body.status in ("no_show", "completed"):
            background.add_task(svc.notify_visit, appointment.id, "missed" if body.status == "no_show" else "completed")
    return appointment_out(appointment)


@router.post("/{appointment_id}/ask-new-time")
def ask_new_time(appointment_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The doctor can't make it: ask the patient on WhatsApp to pick another time."""
    appointment = _get_scoped(db, appointment_id, user)
    if appointment.status not in ("scheduled", "confirmed") or appointment.start_at <= clinic_now(db):
        raise HTTPException(status.HTTP_409_CONFLICT, "Only an upcoming appointment can be moved")
    line = open_line(db)
    if not line:
        raise HTTPException(status.HTTP_409_CONFLICT, "Patient messaging is off. Turn it on under Clinic Profile.")
    svc.ask_new_time(line, appointment, user)
    db.commit()
    return appointment_out(appointment)


@router.post("/{appointment_id}/approve")
def approve_request(
    appointment_id: str,
    body: AppointmentApproveIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    appointment = _get_scoped(db, appointment_id, user)
    if appointment.status != "requested":
        raise HTTPException(status.HTTP_409_CONFLICT, "This request has already been handled")
    try:
        svc.approve(
            db, appointment, user,
            start_at=body.start_at.replace(tzinfo=None) if body.start_at else None,
            duration_minutes=body.duration_minutes, allow_overlap=body.allow_overlap,
        )
    except svc.SlotConflict as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error))
    db.commit()
    if body.notify:
        background.add_task(svc.notify_booking, appointment.id)
    return appointment_out(appointment)


@router.post("/{appointment_id}/decline")
def decline_request(
    appointment_id: str,
    body: AppointmentDeclineIn,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    appointment = _get_scoped(db, appointment_id, user)
    if appointment.status != "requested":
        raise HTTPException(status.HTTP_409_CONFLICT, "This request has already been handled")
    appointment.status = "cancelled"
    appointment.cancel_reason = body.reason
    svc.audit(db, user, "appointment.declined", "appointment", appointment.id, body.reason or "")
    db.commit()
    if body.notify:
        background.add_task(svc.notify_change, appointment.id, "declined")
    return appointment_out(appointment)


@router.post("/{appointment_id}/notify", status_code=202)
def resend_notification(
    appointment_id: str,
    background: BackgroundTasks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    appointment = _get_scoped(db, appointment_id, user)
    background.add_task(svc.notify_booking, appointment.id)
    return {"queued": True}
