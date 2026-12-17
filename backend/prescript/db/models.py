"""Relational model replacing data/visits.json.

Statuses are plain strings validated in the API layer (see the *_STATUSES
tuples) rather than DB enums, so adding a new status later is a code change,
not a schema migration.
"""
import datetime
import uuid
from typing import List, Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column, relationship


def new_id() -> str:
    return uuid.uuid4().hex


def now() -> datetime.datetime:
    return datetime.datetime.now().replace(microsecond=0)


class Base(DeclarativeBase):
    pass


ROLES = ("admin", "doctor")
DOCTOR_STATUSES = ("available", "in_session", "off")
# "requested" is a patient's ask for a slot that the doctor still has to approve; it holds
# no time on the calendar until approved (-> confirmed) or declined (-> cancelled).
APPOINTMENT_STATUSES = ("requested", "scheduled", "confirmed", "checked_in", "in_consultation", "completed", "cancelled", "no_show")
ACTIVE_APPOINTMENT_STATUSES = ("scheduled", "confirmed", "checked_in", "in_consultation")
# Not counted as booked in dashboards and per-day totals.
NOT_BOOKED_STATUSES = ("requested", "cancelled", "no_show")
DOCUMENT_KINDS = ("prescription", "extra_page", "pharmacy_receipt", "other", "scan")
# Radiographs: an intraoral X-ray covers a few named teeth; an OPG (panoramic) the whole mouth.
SCAN_KINDS = ("xray", "opg")
DOCUMENT_STATUSES = ("uploaded", "processing", "extracted", "failed", "confirmed", "attached")


class Clinic(Base):
    __tablename__ = "clinics"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(200))
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")  # IANA name
    default_slot_minutes: Mapped[int] = mapped_column(Integer, default=30)
    # Where this clinic's medicine requests go: Recipient fields (email, whatsapp_number, ...).
    pharmacy: Mapped[dict] = mapped_column(JSON, default=dict)
    # Off = nobody at the clinic can sign in (`prescript clinics --disable`).
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now, onupdate=now)


class ClinicOwned:
    """Rows that belong to one clinic. db/scope.py filters and stamps clinic_id by itself;
    a new table holding clinic data must use this too."""

    @declared_attr
    def clinic_id(cls) -> Mapped[str]:
        return mapped_column(ForeignKey("clinics.id"), index=True)


class ClinicConnection(ClinicOwned, Base):
    """An outside account the clinic connected, which its messages and bookings go through."""
    __tablename__ = "clinic_connections"
    __table_args__ = (UniqueConstraint("clinic_id", "provider", name="uq_clinic_connections_provider"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    provider: Mapped[str] = mapped_column(String(20))  # google | whatsapp
    details: Mapped[dict] = mapped_column(JSON, default=dict)  # what the clinic may see, nothing secret
    secret: Mapped[str] = mapped_column(Text)  # encrypted token (security.seal)
    connected_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)


class Department(ClinicOwned, Base):
    __tablename__ = "departments"
    __table_args__ = (UniqueConstraint("clinic_id", "name", name="uq_departments_clinic_name"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(200))


class Doctor(ClinicOwned, Base):
    __tablename__ = "doctors"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    full_name: Mapped[str] = mapped_column(String(200))
    specialty: Mapped[Optional[str]] = mapped_column(String(200))
    department_id: Mapped[Optional[str]] = mapped_column(ForeignKey("departments.id"))
    email: Mapped[Optional[str]] = mapped_column(String(320))
    phone_number: Mapped[Optional[str]] = mapped_column(String(40))
    whatsapp_number: Mapped[Optional[str]] = mapped_column(String(40))
    slack_user_id: Mapped[Optional[str]] = mapped_column(String(64))
    teams_upn: Mapped[Optional[str]] = mapped_column(String(320))
    # Name variants OCR has produced for this doctor ("DR. KABIR SUMAN DASH",
    # "Dr. Anlanuru Sri Sasank Tejaswee, MDS", ...) — used to match extracted
    # prescriptions to the right doctor record.
    aliases: Mapped[List[str]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(20), default="available")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)

    department: Mapped[Optional[Department]] = relationship(lazy="joined")
    user: Mapped[Optional["User"]] = relationship(back_populates="doctor", uselist=False)


class User(ClinicOwned, Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(300))
    role: Mapped[str] = mapped_column(String(20))
    doctor_id: Mapped[Optional[str]] = mapped_column(ForeignKey("doctors.id"), unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login_at: Mapped[Optional[datetime.datetime]] = mapped_column(DateTime)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)

    doctor: Mapped[Optional[Doctor]] = relationship(back_populates="user", lazy="joined")
    clinic: Mapped[Clinic] = relationship(lazy="joined")


class Patient(ClinicOwned, Base):
    __tablename__ = "patients"
    __table_args__ = (UniqueConstraint("clinic_id", "mrn", name="uq_patients_clinic_mrn"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    # The hospital's patient ID / MRN as printed on prescriptions (e.g.
    # KIMS22512260127) — the key treatment history is linked by.
    mrn: Mapped[Optional[str]] = mapped_column(String(64))
    full_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[Optional[str]] = mapped_column(String(320))
    phone_number: Mapped[Optional[str]] = mapped_column(String(40))
    whatsapp_number: Mapped[Optional[str]] = mapped_column(String(40))
    slack_user_id: Mapped[Optional[str]] = mapped_column(String(64))
    teams_upn: Mapped[Optional[str]] = mapped_column(String(320))
    date_of_birth: Mapped[Optional[datetime.date]] = mapped_column(Date)
    sex: Mapped[Optional[str]] = mapped_column(String(20))
    address: Mapped[Optional[str]] = mapped_column(Text)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)


class Visit(ClinicOwned, Base):
    __tablename__ = "visits"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), index=True)
    doctor_id: Mapped[Optional[str]] = mapped_column(ForeignKey("doctors.id"), index=True)
    doctor_name_raw: Mapped[Optional[str]] = mapped_column(String(200))
    clinic_name: Mapped[Optional[str]] = mapped_column(String(500))
    visit_date: Mapped[Optional[datetime.date]] = mapped_column(Date, index=True)
    diagnosis: Mapped[Optional[str]] = mapped_column(Text)
    medications: Mapped[List[str]] = mapped_column(JSON, default=list)
    summary: Mapped[Optional[str]] = mapped_column(Text)
    # What the prescription itself said about the next visit, kept verbatim even
    # when it wasn't schedulable (e.g. "Review SOS" with no date).
    next_visit_note: Mapped[Optional[dict]] = mapped_column(JSON)
    appointment_id: Mapped[Optional[str]] = mapped_column(ForeignKey("appointments.id", use_alter=True))
    created_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now, onupdate=now)

    patient: Mapped[Patient] = relationship(lazy="joined")
    doctor: Mapped[Optional[Doctor]] = relationship(lazy="joined")
    documents: Mapped[List["Document"]] = relationship(
        back_populates="visit", order_by="Document.sort_order", foreign_keys="Document.visit_id"
    )


class Document(ClinicOwned, Base):
    """Every uploaded image: prescriptions awaiting review, extra pages of a
    case sheet, pharmacy receipts. Replaces source_image / extra_pages /
    pharmacy_receipts on the old JSON visit record."""
    __tablename__ = "documents"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    kind: Mapped[str] = mapped_column(String(30), default="prescription")
    status: Mapped[str] = mapped_column(String(20), default="uploaded")
    original_filename: Mapped[str] = mapped_column(String(300))
    stored_path: Mapped[str] = mapped_column(String(1000))
    content_type: Mapped[Optional[str]] = mapped_column(String(100))
    patient_id: Mapped[Optional[str]] = mapped_column(ForeignKey("patients.id"), index=True)
    visit_id: Mapped[Optional[str]] = mapped_column(ForeignKey("visits.id"), index=True)
    # Extra pages uploaded together with a prescription (e.g. the back of the
    # same case sheet) point at it until review attaches them all to one visit;
    # extraction reads parent + children as a single document.
    parent_id: Mapped[Optional[str]] = mapped_column(ForeignKey("documents.id"), index=True)
    # Content hash — the same scan uploaded twice is detected even if renamed
    # (the old store only de-duplicated by filename).
    sha256: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    extraction: Mapped[Optional[dict]] = mapped_column(JSON)
    error: Mapped[Optional[str]] = mapped_column(Text)
    uploaded_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    uploaded_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)

    visit: Mapped[Optional[Visit]] = relationship(back_populates="documents", foreign_keys=[visit_id])
    patient: Mapped[Optional[Patient]] = relationship()


class Appointment(ClinicOwned, Base):
    __tablename__ = "appointments"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), index=True)
    doctor_id: Mapped[Optional[str]] = mapped_column(ForeignKey("doctors.id"), index=True)
    # Naive datetimes in the clinic's local timezone (clinics.timezone).
    start_at: Mapped[datetime.datetime] = mapped_column(DateTime, index=True)
    end_at: Mapped[datetime.datetime] = mapped_column(DateTime)
    reason: Mapped[Optional[str]] = mapped_column(String(500))
    location: Mapped[Optional[str]] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(30), default="scheduled")
    source: Mapped[str] = mapped_column(String(30), default="manual")  # manual | prescription
    origin_visit_id: Mapped[Optional[str]] = mapped_column(ForeignKey("visits.id"))
    calendar_event_link: Mapped[Optional[str]] = mapped_column(String(1000))
    notification_results: Mapped[Optional[dict]] = mapped_column(JSON)
    notified_at: Mapped[Optional[datetime.datetime]] = mapped_column(DateTime)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    checked_in_at: Mapped[Optional[datetime.datetime]] = mapped_column(DateTime)
    completed_at: Mapped[Optional[datetime.datetime]] = mapped_column(DateTime)
    cancel_reason: Mapped[Optional[str]] = mapped_column(String(500))
    created_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)
    updated_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now, onupdate=now)

    patient: Mapped[Patient] = relationship(lazy="joined")
    doctor: Mapped[Optional[Doctor]] = relationship(lazy="joined")


class Scan(ClinicOwned, Base):
    """A radiograph on a patient's record. The image itself is a Document (kind "scan"),
    so it is stored and served like every other upload."""
    __tablename__ = "scans"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), index=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id"))
    kind: Mapped[str] = mapped_column(String(20), default="xray")
    # FDI numbers the image shows; empty for an OPG, which shows every tooth.
    teeth: Mapped[List[int]] = mapped_column(JSON, default=list)
    taken_on: Mapped[Optional[datetime.date]] = mapped_column(Date)
    note: Mapped[Optional[str]] = mapped_column(String(500))
    uploaded_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)

    document: Mapped[Document] = relationship(lazy="joined")


class PharmacyRequest(ClinicOwned, Base):
    __tablename__ = "pharmacy_requests"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    visit_id: Mapped[str] = mapped_column(ForeignKey("visits.id"), index=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), index=True)
    medications: Mapped[List[str]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending | sent | failed
    results: Mapped[Optional[dict]] = mapped_column(JSON)
    requested_by: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now)


class AuditEvent(ClinicOwned, Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_id: Mapped[Optional[str]] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[Optional[str]] = mapped_column(String(32))
    summary: Mapped[Optional[str]] = mapped_column(String(1000))
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime, default=now, index=True)

    actor: Mapped[Optional[User]] = relationship(lazy="joined")
