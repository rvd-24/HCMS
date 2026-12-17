import base64
import datetime
import hashlib
import hmac
import secrets
from typing import Optional

import jwt
from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings

_SCRYPT = {"n": 2**14, "r": 8, "p": 1, "dklen": 64}


# password_hash of a login that only signs in with Google. No password matches it.
NO_PASSWORD = "!"


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return "scrypt$" + base64.b64encode(salt).decode() + "$" + base64.b64encode(digest).decode()


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt_b64, digest_b64 = stored.split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    digest = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), **_SCRYPT)
    return hmac.compare_digest(digest, base64.b64decode(digest_b64))


def create_access_token(user_id: str, role: str) -> str:
    settings = get_settings()
    now = datetime.datetime.now(datetime.timezone.utc)
    payload = {
        "sub": user_id,
        "role": role,
        "iat": now,
        "exp": now + datetime.timedelta(minutes=settings.jwt_ttl_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> dict:
    return jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])


def _sealer() -> Fernet:
    key = hashlib.sha256(b"prescript clinic connections:" + get_settings().jwt_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def seal(text: str) -> str:
    """Encrypts a clinic's token for the database. The key comes from PRESCRIPT_JWT_SECRET, so
    changing that setting means clinics have to connect their accounts again."""
    return _sealer().encrypt(text.encode()).decode()


def unseal(sealed: str) -> Optional[str]:
    try:
        return _sealer().decrypt(sealed.encode()).decode()
    except InvalidToken:
        return None
