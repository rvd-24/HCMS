"""Request bodies. Validation lives here; responses come from serializers.py."""
import datetime
import re
from typing import Annotated, List, Literal, Optional, Union
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AfterValidator, BaseModel, BeforeValidator, Field, StringConstraints

from ..db.models import APPOINTMENT_STATUSES, DOCTOR_STATUSES, TOOTH_STATUSES, is_tooth

AppointmentStatus = Literal[APPOINTMENT_STATUSES]  # type: ignore[valid-type]
DoctorStatus = Literal[DOCTOR_STATUSES]  # type: ignore[valid-type]


class LoginIn(BaseModel):
    email: str
    password: str


class GoogleLoginIn(BaseModel):
    credential: str = Field(max_length=8192)  # ID token from Google


class ChangePasswordIn(BaseModel):
    current_password: str = ""
    new_password: str = Field(min_length=8)


def _known_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ValueError, OSError, ZoneInfoNotFoundError):
        raise ValueError("Unknown timezone")
    return value


Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class ClinicDetailsIn(BaseModel):
    name: Name
    timezone: Annotated[str, Field(max_length=64), AfterValidator(_known_timezone)]  # IANA name
    default_slot_minutes: int = Field(ge=5, le=240)


class ClinicIn(ClinicDetailsIn):
    pharmacy_email: Optional[str] = Field(default=None, max_length=320)
    pharmacy_whatsapp: Optional[str] = Field(default=None, max_length=40)


class RegisterIn(ClinicDetailsIn):
    credential: str = Field(max_length=8192)  # ID token from Google
    doctor_name: Name
    specialty: Optional[str] = Field(default=None, max_length=200)


class GoogleConnectIn(BaseModel):
    code: str = Field(min_length=1, max_length=2048)  # one-time code from Google's popup


MetaId = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{5,25}$")]


ApiToken = Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=1024, pattern=r"^\S+$")]


class MetaConnectIn(BaseModel):
    via: Literal["meta"]
    account_id: MetaId
    phone_number_id: MetaId
    token: ApiToken
    pin: Optional[Annotated[str, StringConstraints(pattern=r"^\d{6}$")]] = None


class TwilioConnectIn(BaseModel):
    via: Literal["twilio"]
    account_sid: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^AC[0-9a-fA-F]{32}$")]
    token: ApiToken
    number: Annotated[str, BeforeValidator(lambda v: re.sub(r"[\s()-]", "", str(v))), StringConstraints(pattern=r"^\+\d{8,15}$")]


WhatsAppConnectIn = Annotated[Union[MetaConnectIn, TwilioConnectIn], Field(discriminator="via")]


class ContactFields(BaseModel):
    email: Optional[str] = None
    phone_number: Optional[str] = None
    whatsapp_number: Optional[str] = None
    slack_user_id: Optional[str] = None
    teams_upn: Optional[str] = None


class PatientIn(ContactFields):
    full_name: str = Field(min_length=1)
    mrn: Optional[str] = None
    date_of_birth: Optional[datetime.date] = None
    sex: Optional[str] = None
    address: Optional[str] = None
    notes: Optional[str] = None
    whatsapp_consent: Optional[bool] = None  # agreed to WhatsApp updates; None leaves it as it is


class PatientPatch(ContactFields):
    full_name: Optional[str] = None
    mrn: Optional[str] = None
    date_of_birth: Optional[datetime.date] = None
    sex: Optional[str] = None
    address: Optional[str] = None
    notes: Optional[str] = None
    whatsapp_consent: Optional[bool] = None


class DoctorIn(ContactFields):
    full_name: str = Field(min_length=1)
    specialty: Optional[str] = None
    department: Optional[str] = None
    aliases: List[str] = []
    create_login: bool = False
    login_email: Optional[str] = None
    login_password: Optional[str] = Field(default=None, min_length=8)


class DoctorPatch(ContactFields):
    full_name: Optional[str] = None
    specialty: Optional[str] = None
    department: Optional[str] = None
    aliases: Optional[List[str]] = None
    status: Optional[DoctorStatus] = None
    is_active: Optional[bool] = None


class DoctorStatusIn(BaseModel):
    status: DoctorStatus


class UserIn(BaseModel):
    email: str
    full_name: str
    password: str = Field(min_length=8)
    doctor_id: Optional[str] = None


class UserPatch(BaseModel):
    email: Optional[str] = None
    full_name: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = Field(default=None, min_length=8)
    doctor_id: Optional[str] = None


class AppointmentIn(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None
    start_at: datetime.datetime
    duration_minutes: Optional[int] = Field(default=None, ge=5, le=480)  # None: the clinic's default
    reason: Optional[str] = None
    location: Optional[str] = None
    notify: bool = True
    allow_overlap: bool = False
    origin_visit_id: Optional[str] = None
    # File it as a request for the doctor to approve instead of booking the slot outright.
    request: bool = False


class AppointmentApproveIn(BaseModel):
    """Approve a request; start_at moves it to another slot (e.g. dropped on the day grid)."""
    start_at: Optional[datetime.datetime] = None
    duration_minutes: Optional[int] = Field(default=None, ge=5, le=480)
    notify: bool = True
    allow_overlap: bool = False


class AppointmentDeclineIn(BaseModel):
    reason: Optional[str] = None
    notify: bool = True


class AppointmentPatch(BaseModel):
    doctor_id: Optional[str] = None
    start_at: Optional[datetime.datetime] = None
    duration_minutes: Optional[int] = Field(default=None, ge=5, le=480)
    reason: Optional[str] = None
    location: Optional[str] = None
    notes: Optional[str] = None
    notify: bool = True
    allow_overlap: bool = False


class AppointmentStatusIn(BaseModel):
    status: AppointmentStatus
    reason: Optional[str] = None
    notify: bool = True


class NextVisitIn(BaseModel):
    date: Optional[str] = None
    time: Optional[str] = None
    reason: Optional[str] = None
    location: Optional[str] = None


class NewPatientIn(BaseModel):
    full_name: Optional[str] = None
    mrn: Optional[str] = None
    email: Optional[str] = None
    phone_number: Optional[str] = None


class FollowUpIn(BaseModel):
    """Book the follow-up straight from the review screen."""
    start_at: datetime.datetime
    duration_minutes: Optional[int] = Field(default=None, ge=5, le=480)  # None: the clinic's default
    doctor_id: Optional[str] = None
    reason: Optional[str] = None
    location: Optional[str] = None
    notify: bool = True
    allow_overlap: bool = False


class DocumentConfirm(BaseModel):
    patient_id: Optional[str] = None
    new_patient: Optional[NewPatientIn] = None
    doctor_id: Optional[str] = None
    doctor_name_raw: Optional[str] = None
    clinic_name: Optional[str] = None
    visit_date: Optional[str] = None
    diagnosis: Optional[str] = None
    medications: List[str] = []
    summary: Optional[str] = None
    next_visit: Optional[NextVisitIn] = None
    follow_up: Optional[FollowUpIn] = None
    send_to_pharmacy: bool = False


def _known_tooth(value: int) -> int:
    if not is_tooth(value):
        raise ValueError(f"{value} isn't an FDI tooth number (11–48)")
    return value


class ToothFindingIn(BaseModel):
    tooth: Annotated[int, AfterValidator(_known_tooth)]
    status: Literal[TOOTH_STATUSES]  # type: ignore[valid-type]
    planned: bool = False
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class VisitIn(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None
    visit_date: Optional[datetime.date] = None
    clinic_name: Optional[str] = None
    diagnosis: Optional[str] = None
    medications: List[str] = []
    summary: Optional[str] = None
    findings: List[ToothFindingIn] = []


class VisitPatch(BaseModel):
    doctor_id: Optional[str] = None
    visit_date: Optional[datetime.date] = None
    clinic_name: Optional[str] = None
    diagnosis: Optional[str] = None
    medications: Optional[List[str]] = None
    summary: Optional[str] = None
    findings: Optional[List[ToothFindingIn]] = None  # replaces them all; None leaves them
