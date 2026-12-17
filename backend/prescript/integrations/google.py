"""Gmail and Google Calendar through a clinic's own Google account.

The clinic allows it once in Google's popup (Clinic Profile). That gives a refresh token,
which is stored with the clinic and turned into short-lived access as needed.
"""
import base64
import mimetypes
import os.path
from email.message import EmailMessage
from typing import List, Optional

import requests
from google.auth.exceptions import GoogleAuthError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from ..config import get_settings

TOKEN_URI = "https://oauth2.googleapis.com/token"
CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.owned"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send"
# What the popup asks for. The first two only tell us which account was chosen.
SCOPES = ["openid", "https://www.googleapis.com/auth/userinfo.email", CALENDAR_SCOPE, GMAIL_SCOPE]


class GoogleConnectError(Exception):
    """Message is safe to show to the clinic."""


def connect_available() -> bool:
    settings = get_settings()
    return bool(settings.google_signin_client_id and settings.google_signin_client_secret)


def exchange_code(code: str, origin: str) -> tuple[str, str]:
    """(account email, refresh token) for the one-time code from Google's popup."""
    settings = get_settings()
    body = {}
    # Google documents the page's origin here, but for popups has long expected "postmessage".
    for redirect_uri in (origin, "postmessage"):
        try:
            response = requests.post(TOKEN_URI, timeout=20, data={
                "code": code, "grant_type": "authorization_code", "redirect_uri": redirect_uri,
                "client_id": settings.google_signin_client_id, "client_secret": settings.google_signin_client_secret,
            })
            body = response.json()
        except (requests.RequestException, ValueError) as e:
            raise GoogleConnectError("Couldn't reach Google. Please try again.") from e
        if response.ok or body.get("error") != "redirect_uri_mismatch":
            break
    if "access_token" not in body:
        print(f"Google code exchange failed: {body.get('error')} {body.get('error_description', '')}")
        raise GoogleConnectError("Google didn't complete the connection. Please try again.")
    if not {CALENDAR_SCOPE, GMAIL_SCOPE} <= set(body.get("scope", "").split()):
        revoke(body["access_token"])
        raise GoogleConnectError("Tick both boxes, calendar and email, on Google's screen.")
    if not body.get("refresh_token"):
        raise GoogleConnectError("Google didn't give lasting access. Remove Prescript at myaccount.google.com/connections, then connect again.")
    try:
        claims = id_token.verify_oauth2_token(
            body.get("id_token", ""), google_requests.Request(), settings.google_signin_client_id, clock_skew_in_seconds=10
        )
    except (ValueError, GoogleAuthError) as e:
        raise GoogleConnectError("Couldn't confirm the Google account. Please try again.") from e
    return claims.get("email", ""), body["refresh_token"]


def credentials_for(refresh_token: str) -> Credentials:
    settings = get_settings()
    return Credentials(
        token=None, refresh_token=refresh_token, token_uri=TOKEN_URI,
        client_id=settings.google_signin_client_id, client_secret=settings.google_signin_client_secret,
    )


def revoke(token: str) -> None:
    """Gives up our access. Best effort: the clinic can also do it in its Google account."""
    try:
        requests.post("https://oauth2.googleapis.com/revoke", data={"token": token}, timeout=10)
    except requests.RequestException as error:
        print(f"Google revoke failed: {error}")


def send_email(credentials: Credentials, to_email, subject, body_text, html_body=None, attachments: Optional[List] = None):
    """attachments: each item is either a file path (str) or a (filename, bytes)
    tuple — the latter is how already-compressed in-memory attachments arrive."""
    service = build('gmail', 'v1', credentials=credentials, cache_discovery=False)
    message = EmailMessage()
    message.set_content(body_text)
    if html_body:
        message.add_alternative(html_body, subtype='html')
    message['To'] = to_email
    message['Subject'] = subject

    for item in attachments or []:
        if isinstance(item, tuple):
            filename, data = item
        else:
            if not os.path.exists(item):
                print(f"Skipping missing attachment: {item}")
                continue
            filename = os.path.basename(item)
            with open(item, "rb") as f:
                data = f.read()

        mime_type, _ = mimetypes.guess_type(filename)
        maintype, subtype = (mime_type or "application/octet-stream").split("/", 1)
        message.add_attachment(data, maintype=maintype, subtype=subtype, filename=filename)

    encoded_message = base64.urlsafe_b64encode(message.as_bytes()).decode()
    sent = service.users().messages().send(userId='me', body={'raw': encoded_message}).execute()
    print(f"Email sent to {to_email}: {sent['id']}")
    return True


def schedule_meet(credentials: Credentials, summary, description, start_time, end_time, attendees_emails, timezone, location=None):
    service = build('calendar', 'v3', credentials=credentials, cache_discovery=False)
    event = {
        'summary': summary,
        'description': description,
        'start': {
            'dateTime': start_time.isoformat(),
            'timeZone': timezone,
        },
        'end': {
            'dateTime': end_time.isoformat(),
            'timeZone': timezone,
        },
        'attendees': [{'email': email} for email in attendees_emails],
        'reminders': {
            'useDefault': False,
            'overrides': [
                {'method': 'popup', 'minutes': 24 * 60},
                {'method': 'email', 'minutes': 60},
            ],
        },
    }
    if location:
        event['location'] = location

    try:
        event = service.events().insert(calendarId='primary', body=event, sendUpdates='all').execute()
        print(f'Event created: {event.get("htmlLink")}')
        return event.get('htmlLink')
    except (HttpError, GoogleAuthError) as error:  # the messages still go out, without a calendar link
        print(f'Calendar event failed: {error}')
        return None
