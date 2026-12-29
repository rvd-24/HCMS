"""Deleting a patient with everything recorded about them."""
from typing import List, NamedTuple

from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from ..db.models import (
    Appointment, Document, Patient, PatientPaperId, PharmacyRequest, Scan, ToothFinding, Visit, WhatsAppChat, WhatsAppMessage,
)

# Outgoing WhatsApp messages that haven't gone yet. Their keys start "<kind>:<id>" (messaging/notices.py).
_WAITING = ("queued", "held")


class Removal(NamedTuple):
    visits: int
    appointments: int
    documents: List[Document]  # their files go only after the commit
    scans: int


def _ids(db: Session, statement) -> List[str]:
    return list(db.scalars(statement))


def _documents(db: Session, patient_id: str, visit_ids: List[str]) -> List[Document]:
    """The patient's uploads, plus extra pages hanging off them."""
    found = {d.id: d for d in db.scalars(select(Document).where(
        or_(Document.patient_id == patient_id, Document.visit_id.in_(visit_ids))
    ))}
    while True:
        pages = [d for d in db.scalars(select(Document).where(Document.parent_id.in_(list(found)))) if d.id not in found]
        if not pages:
            return list(found.values())
        found.update((d.id, d) for d in pages)


def _drop_waiting_messages(db: Session, patient_id: str, visit_ids: List[str], appointment_ids: List[str]) -> None:
    """A reminder whose appointment is gone would otherwise still go out (notices.still_true)."""
    about = {patient_id, *visit_ids, *appointment_ids}
    for message in db.scalars(select(WhatsAppMessage).where(WhatsAppMessage.status.in_(_WAITING))):
        key_id = (message.dedupe_key or "").split(":")[1:2]
        if message.appointment_id in about or (key_id and key_id[0] in about):
            message.status, message.error = "dropped", "The patient was deleted"


def delete_patient(db: Session, patient: Patient) -> Removal:
    """Removes the patient, their visits, appointments, uploads, scans and pharmacy requests.
    WhatsApp chats stay (a family can share the number) but no longer point at the patient.
    Call remove_file on the returned documents after the commit."""
    pid = patient.id
    visit_ids = _ids(db, select(Visit.id).where(Visit.patient_id == pid))
    appointment_ids = _ids(db, select(Appointment.id).where(Appointment.patient_id == pid))
    documents = _documents(db, pid, visit_ids)
    document_ids = [d.id for d in documents]
    scans = _ids(db, select(Scan.id).where(or_(Scan.patient_id == pid, Scan.document_id.in_(document_ids))))

    _drop_waiting_messages(db, pid, visit_ids, appointment_ids)
    db.flush()
    # Links into what is about to go: cut them first (visits and appointments point at each other).
    db.execute(update(WhatsAppMessage).where(WhatsAppMessage.appointment_id.in_(appointment_ids)).values(appointment_id=None))
    db.execute(update(WhatsAppChat).where(WhatsAppChat.patient_id == pid).values(patient_id=None))
    db.execute(update(Visit).where(Visit.appointment_id.in_(appointment_ids)).values(appointment_id=None))
    db.execute(update(Appointment).where(Appointment.origin_visit_id.in_(visit_ids)).values(origin_visit_id=None))
    db.execute(update(Document).where(Document.id.in_(document_ids)).values(parent_id=None))

    db.execute(delete(Scan).where(Scan.id.in_(scans)))
    db.execute(delete(PharmacyRequest).where(or_(PharmacyRequest.patient_id == pid, PharmacyRequest.visit_id.in_(visit_ids))))
    db.execute(delete(Document).where(Document.id.in_(document_ids)))
    db.execute(delete(Appointment).where(Appointment.id.in_(appointment_ids)))
    db.execute(delete(ToothFinding).where(ToothFinding.visit_id.in_(visit_ids)))
    db.execute(delete(PatientPaperId).where(PatientPaperId.patient_id == pid))
    db.execute(delete(Visit).where(Visit.id.in_(visit_ids)))
    db.delete(patient)
    db.flush()
    return Removal(len(visit_ids), len(appointment_ids), documents, len(scans))
