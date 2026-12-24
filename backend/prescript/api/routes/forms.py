"""The patient's booking form. No login: the signed token from the WhatsApp link says who it is."""
import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ...db import get_db
from ...messaging import form

router = APIRouter(prefix="/forms", tags=["forms"])


class FormOpenIn(BaseModel):
    token: str = Field(max_length=2000)
    doctor: Optional[str] = None


class FormSubmitIn(BaseModel):
    token: str = Field(max_length=2000)
    start: datetime.datetime
    patient_id: Optional[str] = None  # none: someone new, with the details below
    name: Optional[str] = Field(None, max_length=200)
    age: Optional[int] = None
    sex: Optional[str] = None
    email: Optional[str] = Field(None, max_length=320)
    reason: Optional[str] = Field(None, max_length=500)
    doctor: Optional[str] = None


@router.post("/open")
def open_form(body: FormOpenIn, db: Session = Depends(get_db)):
    try:
        return form.show(db, body.token, body.doctor)
    except form.FormError as error:
        raise HTTPException(error.code, str(error))


@router.post("/submit")
def submit_form(body: FormSubmitIn, db: Session = Depends(get_db)):
    try:
        result = form.submit(db, body.token, body.model_dump(exclude={"token"}))
    except form.FormError as error:
        db.rollback()
        raise HTTPException(error.code, str(error))
    db.commit()
    return result
