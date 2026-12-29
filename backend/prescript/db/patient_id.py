"""Patient IDs the app makes up: <the clinic's initials>_<6 random digits>, e.g. DC_482913.

Any patient saved without an ID gets one, however they were added (typed in, from a prescription,
on WhatsApp, imported). An ID someone typed, or one read off a prescription, is kept.
"""
import re
import secrets

from sqlalchemy import event, select
from sqlalchemy.orm import Session, sessionmaker

from .models import Clinic, Patient


def short_form(clinic_name: str) -> str:
    """"Dentacure Clinic" -> DC, "Dr. Rajeev Dental Clinic" -> RDC, "Dentacure" -> DEN."""
    words = [w for w in re.findall(r"[A-Za-z0-9]+", clinic_name) if w.lower() not in ("dr", "the", "and", "of")]
    if not words:
        return "PT"
    return (words[0][:3] if len(words) == 1 else "".join(w[0] for w in words[:4])).upper()


def new_patient_id(db: Session, clinic: Clinic) -> str:
    taken = {row.mrn for row in db.new if isinstance(row, Patient)}
    while True:
        candidate = f"{short_form(clinic.name)}_{secrets.randbelow(900_000) + 100_000}"
        if candidate not in taken and not db.scalar(select(Patient.id).where(Patient.mrn == candidate)):
            return candidate


def install(factory: sessionmaker) -> None:
    """After scope.install: that one says which clinic a new row belongs to."""
    @event.listens_for(factory, "before_flush")
    def _number(session: Session, _context, _instances) -> None:
        for row in list(session.new):
            if isinstance(row, Patient) and not row.mrn:
                row.mrn = new_patient_id(session, session.get(Clinic, row.clinic_id))
