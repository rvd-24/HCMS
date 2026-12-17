"""User accounts, audit log, clinic details and integration status."""
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...config import get_settings
from ...db import get_db
from ...db.models import AuditEvent, Clinic, Doctor, User
from ...integrations.google import connect_available
from ...integrations.whatsapp import TEMPLATE_BODY, TEMPLATE_SAMPLES, fill
from ...security import hash_password
from ...services import connections
from ...services.accounts import email_taken
from ...services.clinic import current_clinic
from ...services.records import audit
from ..deps import current_user, require_admin
from ..schemas import ClinicIn, UserIn, UserPatch
from ..serializers import audit_out, user_out

router = APIRouter(tags=["admin"])


@router.get("/users")
def list_users(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    return [user_out(u) for u in db.scalars(select(User).order_by(User.full_name)).unique()]


def _role(doctor_id) -> str:
    return "doctor" if doctor_id else "admin"


def _check_doctor_link(db: Session, doctor_id, ignore_user_id=None):
    if doctor_id:
        if not db.get(Doctor, doctor_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Doctor not found")
        taken = db.scalar(select(User).where(User.doctor_id == doctor_id, User.id != ignore_user_id))
        if taken:
            raise HTTPException(status.HTTP_409_CONFLICT, f"That doctor already has a login ({taken.email})")


@router.post("/users", status_code=201)
def create_user(body: UserIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if email_taken(db, email):
        raise HTTPException(status.HTTP_409_CONFLICT, f"{email} already has a login")
    doctor_id = body.doctor_id or None
    _check_doctor_link(db, doctor_id)
    user = User(email=email, full_name=body.full_name, role=_role(doctor_id),
                password_hash=hash_password(body.password), doctor_id=doctor_id)
    db.add(user)
    db.flush()
    audit(db, admin, "user.created", "user", user.id, email)
    db.commit()
    db.refresh(user)
    return user_out(user)


@router.patch("/users/{user_id}")
def update_user(user_id: str, body: UserPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    changes = body.model_dump(exclude_unset=True)
    if user.id == admin.id and changes.get("is_active") is False:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't disable your own login")
    if "email" in changes:
        email = (changes["email"] or "").strip().lower()
        if "@" not in email:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Enter an email address")
        if email_taken(db, email, ignore_user_id=user.id):
            raise HTTPException(status.HTTP_409_CONFLICT, f"{email} already has a login")
        changes["email"] = email
    doctor_id = changes.pop("doctor_id", user.doctor_id) or None
    _check_doctor_link(db, doctor_id, ignore_user_id=user.id)
    if "password" in changes:
        user.password_hash = hash_password(changes.pop("password"))
    for key, value in changes.items():
        setattr(user, key, value)
    user.doctor_id, user.role = doctor_id, _role(doctor_id)
    audit(db, admin, "user.updated", "user", user.id, ", ".join(body.model_dump(exclude_unset=True)))
    db.commit()
    db.refresh(user)
    return user_out(user)


@router.get("/audit")
def audit_log(limit: int = Query(100, le=1000), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(AuditEvent).order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc()).limit(limit)).unique()
    return [audit_out(e) for e in rows]


@router.get("/system/status")
def system_status(_: User = Depends(current_user), db: Session = Depends(get_db)):
    settings = get_settings()
    return {
        **_clinic_out(current_clinic(db)),
        "extraction_configured": settings.llm_configured,
        "connections": connections.status(db),
        "whatsapp_template": fill(TEMPLATE_BODY, TEMPLATE_SAMPLES),
        "google_connect_available": connect_available(),
        "email_enabled": settings.email_enabled,
        "email_redirect": settings.email_redirect or None,
    }


def _clinic_out(clinic: Clinic) -> dict:
    pharmacy = clinic.pharmacy or {}
    return {
        "clinic_name": clinic.name,
        "timezone": clinic.timezone,
        "default_slot_minutes": clinic.default_slot_minutes,
        "pharmacy_email": pharmacy.get("email"),
        "pharmacy_whatsapp": pharmacy.get("whatsapp_number"),
    }


@router.put("/clinic")
def edit_clinic(body: ClinicIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    clinic = current_clinic(db)
    clinic.name, clinic.timezone, clinic.default_slot_minutes = body.name, body.timezone, body.default_slot_minutes
    clinic.pharmacy = {
        **(clinic.pharmacy or {}),
        "email": (body.pharmacy_email or "").strip() or None,
        "whatsapp_number": (body.pharmacy_whatsapp or "").strip() or None,
    }
    audit(db, admin, "clinic.updated", "clinic", clinic.id, f"{clinic.name}, {clinic.timezone}, {clinic.default_slot_minutes} min slots")
    db.commit()
    return _clinic_out(clinic)
