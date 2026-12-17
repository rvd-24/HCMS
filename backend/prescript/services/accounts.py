"""Logins and clinic registration. An email address is one login, at one clinic."""
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db.models import Clinic, Doctor, User
from ..db.scope import all_clinics, scope_to
from ..security import NO_PASSWORD
from .records import audit


class AlreadyRegistered(ValueError):
    pass


def find_login(db: Session, email: str) -> Optional[User]:
    """Across every clinic: nobody has said which one they belong to yet."""
    with all_clinics(db):
        return db.scalar(select(User).where(func.lower(User.email) == email.strip().lower()))


def email_taken(db: Session, email: str, ignore_user_id: Optional[str] = None) -> bool:
    user = find_login(db, email)
    return bool(user and user.id != ignore_user_id)


def register_clinic(
    db: Session, email: str, clinic_name: str, timezone: str, default_slot_minutes: int, doctor_name: str, specialty: Optional[str]
) -> User:
    """A new clinic with its first doctor and their login. It has no password until one is set
    in Settings."""
    if email_taken(db, email):
        raise AlreadyRegistered(f"{email} already has a login")
    clinic = Clinic(name=clinic_name, timezone=timezone, default_slot_minutes=default_slot_minutes)
    db.add(clinic)
    db.flush()
    scope_to(db, clinic.id)
    doctor = Doctor(full_name=doctor_name, specialty=specialty, email=email)
    user = User(email=email, full_name=doctor_name, role="doctor", password_hash=NO_PASSWORD, doctor=doctor)
    db.add_all([doctor, user])
    try:
        db.flush()
    except IntegrityError as error:  # the same address registered in another tab
        db.rollback()
        raise AlreadyRegistered(f"{email} already has a login") from error
    audit(db, user, "clinic.registered", "clinic", clinic.id, clinic_name)
    db.flush()
    db.refresh(user)
    return user
