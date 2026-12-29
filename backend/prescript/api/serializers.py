"""DB row -> JSON shapes returned by the API. Kept in one place so the
frontend types (frontend/src/lib/types.ts) have a single source to mirror."""
import datetime
from typing import Optional

from ..security import NO_PASSWORD
from ..db.models import (
    Appointment, AuditEvent, Doctor, Document, Patient, PharmacyRequest, Scan, User, Visit, WhatsAppChat, WhatsAppMessage,
)
from ..services.patients import age_on


def _iso(value) -> Optional[str]:
    return value.isoformat() if value else None


def doctor_brief(d: Optional[Doctor]) -> Optional[dict]:
    if not d:
        return None
    return {"id": d.id, "full_name": d.full_name, "specialty": d.specialty, "status": d.status}


def doctor_out(d: Doctor, **extra) -> dict:
    return {
        **doctor_brief(d),
        "department": d.department.name if d.department else None,
        "email": d.email,
        "phone_number": d.phone_number,
        "whatsapp_number": d.whatsapp_number,
        "slack_user_id": d.slack_user_id,
        "teams_upn": d.teams_upn,
        "aliases": d.aliases or [],
        "is_active": d.is_active,
        "has_login": d.user is not None,
        **extra,
    }


def user_out(u: User) -> dict:
    return {
        "id": u.id,
        "email": u.email,
        "full_name": u.full_name,
        "role": u.role,
        "doctor": doctor_brief(u.doctor),
        "has_password": u.password_hash != NO_PASSWORD,
        "is_active": u.is_active,
        "last_login_at": _iso(u.last_login_at),
        "created_at": _iso(u.created_at),
    }


def patient_brief(p: Patient) -> dict:
    return {"id": p.id, "mrn": p.mrn, "full_name": p.full_name}


def patient_out(p: Patient, **extra) -> dict:
    return {
        **patient_brief(p),
        "email": p.email,
        "phone_number": p.phone_number,
        "whatsapp_number": p.whatsapp_number,
        "slack_user_id": p.slack_user_id,
        "teams_upn": p.teams_upn,
        "date_of_birth": _iso(p.date_of_birth),
        "age": age_on(p, datetime.date.today()),
        "sex": p.sex,
        "address": p.address,
        "notes": p.notes,
        "created_at": _iso(p.created_at),
        **extra,
    }


def appointment_out(a: Appointment) -> dict:
    return {
        "id": a.id,
        "patient": patient_brief(a.patient),
        "doctor": doctor_brief(a.doctor),
        "start_at": _iso(a.start_at),
        "end_at": _iso(a.end_at),
        "reason": a.reason,
        "location": a.location,
        "status": a.status,
        "source": a.source,
        "origin_visit_id": a.origin_visit_id,
        "calendar_event_link": a.calendar_event_link,
        "notification_results": a.notification_results,
        "moving_from": a.moves["start_at"] if a.moves and a.status == "requested" else None,
        "notified_at": _iso(a.notified_at),
        "notes": a.notes,
        "checked_in_at": _iso(a.checked_in_at),
        "completed_at": _iso(a.completed_at),
        "cancel_reason": a.cancel_reason,
        "created_at": _iso(a.created_at),
    }


def document_out(d: Document, children: Optional[list] = None) -> dict:
    out = {
        "id": d.id,
        "kind": d.kind,
        "status": d.status,
        "original_filename": d.original_filename,
        "content_type": d.content_type,
        "patient_id": d.patient_id,
        "visit_id": d.visit_id,
        "parent_id": d.parent_id,
        "extraction": d.extraction,
        "error": d.error,
        "uploaded_at": _iso(d.uploaded_at),
    }
    if children is not None:
        out["children"] = [document_out(c) for c in children]
    return out


def scan_out(s: Scan) -> dict:
    return {
        "id": s.id,
        "patient_id": s.patient_id,
        "kind": s.kind,
        "teeth": s.teeth or [],
        "taken_on": _iso(s.taken_on),
        "note": s.note,
        "document_id": s.document_id,
        "original_filename": s.document.original_filename,
        "created_at": _iso(s.created_at),
    }


def visit_out(v: Visit) -> dict:
    return {
        "id": v.id,
        "patient": patient_brief(v.patient),
        "doctor": doctor_brief(v.doctor),
        "doctor_name_raw": v.doctor_name_raw,
        "clinic_name": v.clinic_name,
        "visit_date": _iso(v.visit_date),
        "diagnosis": v.diagnosis,
        "medications": v.medications or [],
        "summary": v.summary,
        "next_visit_note": v.next_visit_note,
        "documents": [document_out(d) for d in v.documents],
        "findings": [{"tooth": f.tooth, "status": f.status, "planned": f.planned, "text": f.text} for f in v.findings],
        "created_at": _iso(v.created_at),
    }


def pharmacy_request_out(r: PharmacyRequest) -> dict:
    return {
        "id": r.id,
        "visit_id": r.visit_id,
        "medications": r.medications or [],
        "status": r.status,
        "results": r.results,
        "created_at": _iso(r.created_at),
    }


def chat_out(c: WhatsAppChat, open_for_replies: bool, patients: list) -> dict:
    return {
        "id": c.id,
        "number": c.number,
        "profile_name": c.profile_name,
        "patient": patient_brief(c.patient) if c.patient else None,
        "patients": [patient_brief(p) for p in patients],  # everyone on record with this number
        "consent": c.consent,
        "mode": c.mode,
        "unread": c.unread,
        "waiting_since": _iso(c.waiting_since),
        "last_message_at": _iso(c.last_message_at),
        "last_text": c.last_text,
        "open": open_for_replies,  # the patient wrote in the last 24 hours
    }


def message_out(m: WhatsAppMessage) -> dict:
    return {
        "id": m.id,
        "sender": m.sender,
        "author": m.user.full_name if m.user else None,
        "body": m.body,
        "options": [o["title"] for o in m.options or []],
        "status": m.status,
        "error": m.error,
        "created_at": _iso(m.created_at),
    }


def audit_out(e: AuditEvent) -> dict:
    return {
        "id": e.id,
        "actor": e.actor.full_name if e.actor else "System",
        "action": e.action,
        "entity_type": e.entity_type,
        "entity_id": e.entity_id,
        "summary": e.summary,
        "created_at": _iso(e.created_at),
    }
