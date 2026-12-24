"""The bell: what patients did on WhatsApp. Read from the activity log, where the bot has no actor."""
import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...db import get_db
from ...db.models import Appointment, AuditEvent, NotificationsSeen, User, now
from ..deps import require_admin
from ..serializers import appointment_out

router = APIRouter(prefix="/notifications", tags=["notifications"])

KINDS = {
    "appointment.requested": "requested",
    "appointment.move_requested": "move_requested",
    "appointment.patient_confirmed": "confirmed",
    "appointment.cancelled": "cancelled",
    "appointment.running_late": "running_late",
}
SHOWN = 30
KEPT = datetime.timedelta(days=30)


class SeenIn(BaseModel):
    id: int


def _mine():
    return AuditEvent.actor_id.is_(None), AuditEvent.action.in_(KINDS), AuditEvent.created_at > now() - KEPT


@router.get("")
def list_notifications(user: User = Depends(require_admin), db: Session = Depends(get_db)):
    seen = db.scalar(select(NotificationsSeen.last_id).where(NotificationsSeen.user_id == user.id)) or 0
    rows = db.execute(
        select(AuditEvent, Appointment).join(Appointment, Appointment.id == AuditEvent.entity_id)
        .where(*_mine()).order_by(AuditEvent.id.desc()).limit(SHOWN)
    ).unique().all()
    return {
        "unread": db.scalar(select(func.count()).select_from(AuditEvent).join(Appointment, Appointment.id == AuditEvent.entity_id)
                            .where(*_mine(), AuditEvent.id > seen)),
        "items": [{
            "id": event.id,
            "kind": KINDS[event.action],
            "summary": event.summary,
            "unread": event.id > seen,
            # Not a time: the server's clock isn't in the clinic's timezone.
            "seconds_ago": max(0, int((now() - event.created_at).total_seconds())),
            "appointment": appointment_out(appointment),
        } for event, appointment in rows],
    }


@router.post("/seen", status_code=204)
def mark_seen(body: SeenIn, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.scalar(select(NotificationsSeen).where(NotificationsSeen.user_id == user.id))
    if not row:
        db.add(NotificationsSeen(user_id=user.id, last_id=body.id))
    elif body.id > row.last_id:
        row.last_id = body.id
    db.commit()
