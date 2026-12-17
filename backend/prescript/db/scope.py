"""Keeps each clinic's data to itself.

Every table except `clinics` belongs to a clinic (models.ClinicOwned). A session must be
told which clinic it works for before it can query anything:

    scope_to(db, clinic_id)      the API does this in deps.current_user, right after login
    open_record(db, Model, id)   background jobs: load a row and work for its clinic
    with all_clinics(db): ...    the few lookups that come before a clinic is known

From then on every ORM query in the session is filtered to that clinic and every new row is
stamped with it, so a route that forgets a filter still can't reach another clinic's rows.
With no clinic set, queries raise instead of returning everyone's data.

Not covered: raw SQL (text()), and IDs stored as foreign keys without being loaded first.
Look up any ID that came from a request (db.get returns None for another clinic's row).
"""
from contextlib import contextmanager
from typing import Optional, Type, TypeVar

from sqlalchemy import event
from sqlalchemy.orm import ORMExecuteState, Session, sessionmaker, with_loader_criteria

from .models import ClinicOwned

_KEY = "clinic_id"
_ALL = object()
T = TypeVar("T", bound=ClinicOwned)


class ClinicScopeError(RuntimeError):
    """A programming error: data was touched without, or outside, the session's clinic."""


def scope_to(db: Session, clinic_id: str) -> None:
    current = db.info.get(_KEY)
    if not clinic_id or current not in (None, clinic_id):
        raise ClinicScopeError("A session works for one clinic only")
    db.info[_KEY] = clinic_id


def scoped_clinic_id(db: Session) -> str:
    clinic_id = db.info.get(_KEY)
    if not isinstance(clinic_id, str):
        raise ClinicScopeError("No clinic set for this session")
    return clinic_id


@contextmanager
def all_clinics(db: Session):
    previous = db.info.get(_KEY)
    db.info[_KEY] = _ALL
    try:
        yield db
    finally:
        db.info[_KEY] = previous


def open_record(db: Session, model: Type[T], record_id: str) -> Optional[T]:
    """For trusted IDs only (jobs the app queued itself), never IDs from a request."""
    with all_clinics(db):
        record = db.get(model, record_id)
    if record:
        scope_to(db, record.clinic_id)
    return record


def install(factory: sessionmaker) -> None:
    @event.listens_for(factory, "do_orm_execute")
    def _filter(state: ORMExecuteState) -> None:
        clinic_id = state.session.info.get(_KEY)
        if clinic_id is _ALL:
            return
        if clinic_id is None:
            raise ClinicScopeError("Query without a clinic: call scope_to() or use all_clinics()")
        # Column loads refresh rows this session already holds.
        if (state.is_select or state.is_update or state.is_delete) and not state.is_column_load:
            state.statement = state.statement.options(
                with_loader_criteria(ClinicOwned, lambda cls: cls.clinic_id == clinic_id, include_aliases=True)
            )

    @event.listens_for(factory, "before_flush")
    def _stamp(session: Session, _context, _instances) -> None:
        clinic_id = session.info.get(_KEY)
        for row in session.new:
            if isinstance(row, ClinicOwned) and row.clinic_id is None and isinstance(clinic_id, str):
                row.clinic_id = clinic_id
        for row in (*session.new, *session.dirty, *session.deleted):
            if isinstance(row, ClinicOwned) and (not isinstance(clinic_id, str) or row.clinic_id != clinic_id):
                raise ClinicScopeError(f"Tried to write a {type(row).__name__} outside the session's clinic")
