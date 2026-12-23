"""WhatsApp through the clinic's Twilio account. Twilio's bill includes Meta's fees."""
import base64
import hashlib
import hmac
import json
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Tuple

import requests

from .whatsapp import TEMPLATE_BODY, TEMPLATE_LANGUAGE, TEMPLATE_NAME, TEMPLATE_SAMPLES, WhatsAppAccount, WhatsAppError, digits, fill

CONTENT = "https://content.twilio.com/v1"
SENDERS = "https://messaging.twilio.com/v2/Channels/Senders"
NOT_SENT = ("", "unsubmitted")


@dataclass(frozen=True)
class TwilioAccount(WhatsAppAccount):
    account_sid: str
    number: str  # +<country code><number>
    token: str = field(repr=False)
    template_sid: Optional[str] = None
    template_approved: bool = False  # when last checked

    def ids(self) -> dict:
        return {"account_sid": self.account_sid, "sender": self.number}

    def _call(self, method: str, url: str, **request) -> dict:
        try:
            response = requests.request(method, url, auth=(self.account_sid, self.token), timeout=20, **request)
        except requests.RequestException as e:
            raise WhatsAppError("Couldn't reach Twilio. Please try again.") from e
        try:
            body = response.json()
        except ValueError:
            body = {}
        if response.ok:
            return body
        if response.status_code == 401:
            raise WhatsAppError("Twilio didn't accept the Account SID and Auth Token. Check both and connect again.")
        raise WhatsAppError(f"Twilio says: {body.get('message') or f'error {response.status_code}'}")

    def _sender(self) -> dict:
        senders = self._call("GET", SENDERS, params={"Channel": "whatsapp", "PageSize": 100}).get("senders", [])
        sender = next((s for s in senders if digits(s.get("sender_id") or "") == digits(self.number)), None)
        if not sender:
            raise WhatsAppError("That number isn't a WhatsApp sender in this Twilio account. The sandbox number can't be used.")
        return sender

    def describe(self) -> dict:
        sender = self._sender()
        status = sender.get("status") or ""
        return {
            "number": self.number,
            "display_name": (sender.get("profile") or {}).get("name") or None,
            "name_status": sender.get("pending_display_name_status"),  # only while a new name is in review
            "on": status.startswith("ONLINE"),
            "number_status": status,
            "verification": None,  # Twilio doesn't say
        }

    def _contents(self) -> List[dict]:
        found, url = [], f"{CONTENT}/ContentAndApprovals?PageSize=100"
        while url and url.startswith(CONTENT):  # never send the token anywhere else
            page = self._call("GET", url)
            found += page.get("contents", [])
            url = (page.get("meta") or {}).get("next_page_url")
        return found

    @staticmethod
    def _status(content: dict) -> str:
        status = (content.get("approval_requests") or {}).get("status") or ""
        return "PENDING" if status == "received" else status.upper()

    def ensure_template(self) -> Tuple[str, str]:
        content = next((c for c in self._contents() if c.get("friendly_name") == TEMPLATE_NAME and c.get("language") == TEMPLATE_LANGUAGE), None)
        if not content:
            content = self._call("POST", f"{CONTENT}/Content", json={
                "friendly_name": TEMPLATE_NAME,
                "language": TEMPLATE_LANGUAGE,
                "variables": {str(i): sample for i, sample in enumerate(TEMPLATE_SAMPLES, start=1)},
                "types": {"twilio/text": {"body": TEMPLATE_BODY}},
            })
        if (content.get("approval_requests") or {}).get("status", "") in NOT_SENT:
            self._call("POST", f"{CONTENT}/Content/{content['sid']}/ApprovalRequests/whatsapp", json={"name": TEMPLATE_NAME, "category": "UTILITY"})
            return "PENDING", content["sid"]
        return self._status(content), content["sid"]

    def templates(self) -> List[dict]:
        found = []
        for content in self._contents():
            approval = content.get("approval_requests") or {}
            if approval.get("status", "") in NOT_SENT:
                continue
            kind = next(iter((content.get("types") or {}).values()), None) or {}
            samples = content.get("variables") or {}
            found.append({
                "name": content.get("friendly_name"),
                "category": approval.get("category"),
                "status": self._status(content),
                "reason": approval.get("rejection_reason") or None,
                "example": fill(kind.get("body") or "", [samples.get(str(i), "{{%d}}" % i) for i in range(1, len(samples) + 1)]),
                "buttons": [a.get("title") for a in kind.get("actions") or []],
            })
        return found

    def send(self, to: str, values: List[str]) -> None:
        if not self.template_sid:
            raise WhatsAppError("The message template hasn't been submitted yet.")
        # Twilio takes an unapproved template without complaint and only fails later, when nobody sees it (63016).
        if not self.template_approved and not any(c["sid"] == self.template_sid and c["status"] == "APPROVED" for c in self.contents()):
            raise WhatsAppError("WhatsApp hasn't approved the booking message yet, so it wasn't sent. Its status is under Clinic Profile.")
        self.send_content(to, self.template_sid, values)

    # Below: what patient messaging needs (prescript/messaging), only available through Twilio.

    def _message(self, to: str, status_url: Optional[str], **fields: str) -> str:
        if status_url:
            fields["StatusCallback"] = status_url
        return self._call("POST", f"https://api.twilio.com/2010-04-01/Accounts/{self.account_sid}/Messages.json", data={
            "From": f"whatsapp:+{digits(self.number)}", "To": f"whatsapp:+{digits(to)}", **fields,
        })["sid"]

    def send_content(self, to: str, content_sid: str, values: List[str], status_url: Optional[str] = None) -> str:
        variables = json.dumps({str(i): value for i, value in enumerate(values, start=1)})
        return self._message(to, status_url, ContentSid=content_sid, ContentVariables=variables)

    def send_text(self, to: str, text: str, status_url: Optional[str] = None) -> str:
        """Only within 24 hours of the patient's last message."""
        return self._message(to, status_url, Body=text)

    def create_content(self, name: str, kind: str, content: dict, samples: Dict[str, str]) -> str:
        body = {"friendly_name": name, "language": TEMPLATE_LANGUAGE, "variables": samples, "types": {kind: content}}
        return self._call("POST", f"{CONTENT}/Content", json=body)["sid"]

    def submit_for_approval(self, content_sid: str, name: str, category: str) -> None:
        self._call("POST", f"{CONTENT}/Content/{content_sid}/ApprovalRequests/whatsapp", json={"name": name, "category": category})

    def contents(self) -> List[dict]:
        """name, sid, status ("" until submitted) and text of everything in the account."""
        return [{
            "name": c.get("friendly_name"),
            "sid": c["sid"],
            "status": "" if (c.get("approval_requests") or {}).get("status", "") in NOT_SENT else self._status(c),
            "body": (next(iter((c.get("types") or {}).values()), None) or {}).get("body") or "",
        } for c in self._contents()]

    def webhook(self) -> str:
        """Where Twilio passes on what patients write, or ""."""
        sender = self._call("GET", f"{SENDERS}/{self._sender()['sid']}")
        return (sender.get("webhook") or {}).get("callback_url") or ""

    def set_webhook(self, url: str) -> None:
        sid = self._sender()["sid"]
        self._call("POST", f"{SENDERS}/{sid}", json={"webhook": {"callback_url": url, "callback_method": "POST"}})
        if self.webhook() != url:
            raise WhatsAppError("Twilio didn't save the address for incoming messages. Please try again.")


def valid_signature(token: str, url: str, params: Iterable[Tuple[str, str]], signature: str) -> bool:
    """Whether Twilio sent this request: it signs the URL and the form with the account's Auth Token."""
    signed = url + "".join(name + value for name, value in sorted(set(params)))
    expected = base64.b64encode(hmac.new(token.encode(), signed.encode(), hashlib.sha1).digest()).decode()
    return hmac.compare_digest(expected.encode(), signature.encode())
