"""The clinic a session works for, and its local time."""
import datetime
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from ..db.models import Clinic
from ..db.scope import scoped_clinic_id


def current_clinic(db: Session) -> Clinic:
    return db.get(Clinic, scoped_clinic_id(db))


def clinic_now(db: Session) -> datetime.datetime:
    """Appointment times are stored in the clinic's local time, so compare them with this."""
    return datetime.datetime.now(ZoneInfo(current_clinic(db).timezone)).replace(tzinfo=None)
