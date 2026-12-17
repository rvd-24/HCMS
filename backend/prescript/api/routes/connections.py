"""Connecting the clinic's own Google and WhatsApp accounts. Their state is in GET /system/status."""
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from ...db import get_db
from ...db.models import User
from ...integrations.google import GoogleConnectError, connect_available
from ...integrations.whatsapp import WhatsAppError
from ...integrations.whatsapp_meta import MetaAccount
from ...integrations.whatsapp_twilio import TwilioAccount
from ...services import connections
from ..deps import require_admin
from ..schemas import GoogleConnectIn, TwilioConnectIn, WhatsAppConnectIn

router = APIRouter(prefix="/connections", tags=["connections"])


@router.post("/google", status_code=204)
def connect_google(
    body: GoogleConnectIn, origin: str = Header(default=""), admin: User = Depends(require_admin), db: Session = Depends(get_db)
):
    if not connect_available():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Connecting Google isn't available yet")
    try:
        connections.connect_google(db, admin, body.code, origin)
    except GoogleConnectError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    db.commit()


@router.post("/whatsapp", status_code=204)
def connect_whatsapp(body: WhatsAppConnectIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        if isinstance(body, TwilioConnectIn):
            connections.connect_twilio(db, admin, TwilioAccount(body.account_sid, body.number, body.token))
        else:
            connections.connect_meta(db, admin, MetaAccount(body.account_id, body.phone_number_id, body.token), body.pin)
    except WhatsAppError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    db.commit()


@router.post("/whatsapp/check", status_code=204)
def check_whatsapp(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        connections.refresh_whatsapp(db)
    except WhatsAppError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    db.commit()


@router.get("/whatsapp/templates")
def whatsapp_templates(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        return connections.whatsapp_templates(db)
    except WhatsAppError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))


@router.delete("/{provider}", status_code=204)
def disconnect(provider: Literal["google", "whatsapp"], admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    connections.disconnect(db, admin, provider)
    db.commit()
