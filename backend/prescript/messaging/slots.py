"""Free times: opening hours, less days off and what's already booked."""
import datetime
from typing import Dict, List, NamedTuple, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import ACTIVE_APPOINTMENT_STATUSES, Appointment, Doctor
from .settings import MessagingConfig

LOOK_AHEAD_DAYS = 60
NOTICE = datetime.timedelta(hours=1)  # no booking for five minutes from now


class Slot(NamedTuple):
    start: datetime.datetime
    doctor_id: str


def bookable_doctors(db: Session) -> List[Doctor]:
    return list(db.scalars(select(Doctor).where(Doctor.is_active).order_by(Doctor.full_name)).unique())


def is_off(config: MessagingConfig, day: datetime.date, doctor_id: Optional[str] = None) -> bool:
    """The clinic is closed all day or, given a doctor, they're away."""
    return day.weekday() not in config.open_days or any(
        off.start <= day <= off.end and off.doctor_id in (None, doctor_id) for off in config.time_off
    )


def session_of(config: MessagingConfig, start: datetime.datetime) -> int:
    return next((i for i, s in enumerate(config.sessions) if s.start <= f"{start:%H:%M}" < s.end), 0)


def free_slots(
    db: Session, config: MessagingConfig, minutes: int, now: datetime.datetime,
    doctors: List[Doctor], first: datetime.date, days: int = 1, step: Optional[int] = None,
) -> Dict[datetime.date, List[Slot]]:
    """Days with free times for a visit of `minutes`, in order, starting every `step` minutes.
    A time several doctors have free is listed once."""
    first = max(first, now.date())
    last = first + datetime.timedelta(days=days)
    if not doctors:
        return {}
    taken = db.execute(select(Appointment.doctor_id, Appointment.start_at, Appointment.end_at).where(
        Appointment.doctor_id.in_([d.id for d in doctors]),
        Appointment.status.in_((*ACTIVE_APPOINTMENT_STATUSES, "requested")),  # a pending request holds its time
        Appointment.end_at > datetime.datetime.combine(first, datetime.time.min),
        Appointment.start_at < datetime.datetime.combine(last, datetime.time.min),
    )).all()
    length, every = datetime.timedelta(minutes=minutes), datetime.timedelta(minutes=step or minutes)
    found: Dict[datetime.date, List[Slot]] = {}
    for offset in range(days):
        day = first + datetime.timedelta(days=offset)
        here = [d for d in doctors if not is_off(config, day, d.id) and not (day == now.date() and d.status == "off")]
        for session in config.sessions:
            start = datetime.datetime.combine(day, datetime.time.fromisoformat(session.start))
            close = datetime.datetime.combine(day, datetime.time.fromisoformat(session.end))
            while start + length <= close:
                free = next((
                    d for d in here
                    if not any(t.doctor_id == d.id and t.start_at < start + length and t.end_at > start for t in taken)
                ), None)
                if free and start >= now + NOTICE:
                    found.setdefault(day, []).append(Slot(start, free.id))
                start += every
    return found


def is_open(config: MessagingConfig, now: datetime.datetime) -> bool:
    return not is_off(config, now.date()) and any(s.start <= f"{now:%H:%M}" < s.end for s in config.sessions)


def next_opening(config: MessagingConfig, now: datetime.datetime) -> Optional[datetime.datetime]:
    for offset in range(LOOK_AHEAD_DAYS):
        day = now.date() + datetime.timedelta(days=offset)
        if is_off(config, day):
            continue
        for session in config.sessions:
            opens = datetime.datetime.combine(day, datetime.time.fromisoformat(session.start))
            if opens > now:
                return opens
    return None
