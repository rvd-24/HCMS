"""Sign in with Google: checks the ID token the browser gets from Google.

Nothing here creates accounts: a Google account gets in when its address is a login's email
(Users & access), or by registering a clinic (services/accounts.py).
"""
from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

from ..config import get_settings


class GoogleSignInError(Exception):
    """Message is safe to show on the login page."""


class GoogleUnavailable(Exception):
    """Google's signing keys couldn't be fetched."""


def verified_email(credential: str) -> str:
    """The lower-cased email of the Google account that signed in to this app."""
    try:
        # Checks the signature, issuer, expiry and that the token was issued to our client ID.
        claims = id_token.verify_oauth2_token(
            credential, google_requests.Request(), get_settings().google_signin_client_id, clock_skew_in_seconds=10
        )
    except TransportError as e:
        raise GoogleUnavailable(str(e)) from e
    except (ValueError, GoogleAuthError) as e:
        raise GoogleSignInError("Google sign-in failed. Please try again.") from e

    email = (claims.get("email") or "").strip().lower()
    # Google only vouches for who owns an address today when it runs the mailbox:
    # Gmail, or a Workspace domain ("hd"). Other addresses were verified once, long ago.
    if not claims.get("email_verified") or not (email.endswith("@gmail.com") or claims.get("hd")):
        raise GoogleSignInError("Use a Gmail or Google Workspace account, or log in with your password.")
    return email
