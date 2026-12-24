"""The link to the web form a patient fills in instead of answering the bot's questions one by one.

The signed token says which chat it is and what is already known. It goes after the # of the address,
so it never reaches server logs."""
import datetime
import secrets
from typing import Optional
from urllib.parse import urlsplit

import jwt

from ..config import get_settings
from .line import Line

LASTS = datetime.timedelta(hours=2)
AUDIENCE = "patient-form"  # a login token has none, so neither passes for the other


def form_link(line: Line, chat_id: str, draft: dict, patient_id: Optional[str]) -> str:
    payload = {
        "aud": AUDIENCE, "exp": datetime.datetime.now(datetime.timezone.utc) + LASTS,
        "chat": chat_id, "n": secrets.token_urlsafe(9), "draft": draft, "patient": patient_id,
    }
    site = urlsplit(line.webhook_url)
    return f"{site.scheme}://{site.netloc}/f#{jwt.encode(payload, get_settings().jwt_secret, algorithm='HS256')}"


def read_token(token: str) -> Optional[dict]:
    """None when it's expired or not ours."""
    try:
        return jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"], audience=AUDIENCE)
    except jwt.InvalidTokenError:
        return None
