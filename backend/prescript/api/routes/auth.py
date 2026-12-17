from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ...config import get_settings
from ...db import get_db, scope_to
from ...db.models import User, now
from ...security import NO_PASSWORD, create_access_token, hash_password, verify_password
from ...services.accounts import AlreadyRegistered, find_login, register_clinic
from ...services.google_signin import GoogleSignInError, GoogleUnavailable, verified_email
from ..deps import current_user
from ..schemas import ChangePasswordIn, GoogleLoginIn, LoginIn, RegisterIn
from ..serializers import user_out

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/config")
def auth_config():
    """What the login and sign-up pages offer. Public."""
    settings = get_settings()
    return {"google_client_id": settings.google_signin_client_id or None, "registration": _registration_open()}


def _registration_open() -> bool:
    settings = get_settings()
    return bool(settings.registration_enabled and settings.google_signin_client_id)


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = find_login(db, body.email)
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Incorrect email or password")
    return _start_session(db, user)


def _google_email(credential: str) -> str:
    if not get_settings().google_signin_client_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Google sign-in isn't set up")
    try:
        return verified_email(credential)
    except GoogleSignInError as e:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(e))
    except GoogleUnavailable as e:
        print(f"google sign-in: {e}")
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Couldn't reach Google. Please try again.")


@router.post("/login/google")
def login_with_google(body: GoogleLoginIn, db: Session = Depends(get_db)):
    email = _google_email(body.credential)
    user = find_login(db, email)
    if not user:
        help_text = "Register your clinic first, or use another account." if _registration_open() else "Ask your clinic to add it."
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"No login here uses {email}. {help_text}")
    return _start_session(db, user)


@router.post("/login/google/register-check")
def check_registration(body: GoogleLoginIn, db: Session = Depends(get_db)):
    """First step of signing up. Someone who already has a login is simply signed in."""
    _require_open()
    email = _google_email(body.credential)
    user = find_login(db, email)
    return {"email": email, "session": _start_session(db, user) if user else None}


@router.post("/login/google/register", status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)):
    _require_open()
    try:
        user = register_clinic(
            db, _google_email(body.credential), body.name, body.timezone, body.default_slot_minutes,
            body.doctor_name, (body.specialty or "").strip() or None,
        )
    except AlreadyRegistered as e:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{e}. Log in instead.")
    return _start_session(db, user)


def _require_open() -> None:
    if not _registration_open():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Registration isn't open")


def _start_session(db: Session, user: User) -> dict:
    if not user.is_active or not user.clinic.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account has been disabled")
    scope_to(db, user.clinic_id)
    user.last_login_at = now()
    db.commit()
    return {"access_token": create_access_token(user.id, user.role), "user": user_out(user)}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.post("/change-password", status_code=204)
def change_password(body: ChangePasswordIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    # A login made with Google has none to check until it sets its first one here.
    if user.password_hash != NO_PASSWORD and not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    db.commit()
