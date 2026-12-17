"""Auth and role-scoping dependencies.

Every request works inside the signed-in user's clinic (db/scope.py). The doctors run these
clinics themselves, so every login has the whole clinic (FULL_ACCESS). The role only says
whether the login is linked to a doctor profile. To add a limited role (reception, ...), add
it to db.models.ROLES but not here: require_admin and doctor_scope then hold it back, and
isAdmin in the frontend's lib/auth.tsx has to say so too.
"""
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from ..db import all_clinics, get_db, scope_to
from ..db.models import Patient, User
from ..security import decode_access_token
from ..services.records import doctor_can_access_patient

_bearer = HTTPBearer(auto_error=False)


def current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    try:
        payload = decode_access_token(creds.credentials)
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired — sign in again")
    with all_clinics(db):
        user = db.get(User, payload.get("sub"))
    if not user or not user.is_active or not user.clinic.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account disabled")
    scope_to(db, user.clinic_id)  # from here on this request only sees the user's own clinic
    return user


def require_role(*roles: str):
    def checker(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You don't have access to this")
        return user
    return checker


FULL_ACCESS = ("admin", "doctor")
require_admin = require_role(*FULL_ACCESS)


def doctor_scope(user: User) -> Optional[str]:
    """doctor_id to filter by, or None meaning the whole clinic."""
    if user.role in FULL_ACCESS:
        return None
    if not user.doctor_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This login isn't linked to a doctor profile")
    return user.doctor_id


def get_accessible_patient(patient_id: str, user: User, db: Session) -> Patient:
    patient = db.get(Patient, patient_id)
    if not patient:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found")
    scope = doctor_scope(user)
    if scope and not doctor_can_access_patient(db, scope, patient.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Patient not found")
    return patient
