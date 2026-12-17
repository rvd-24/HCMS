"""WhatsApp directly with Meta's Cloud API."""
from dataclasses import dataclass, field
from typing import List, Tuple

import requests

from .whatsapp import TEMPLATE_BODY, TEMPLATE_LANGUAGE, TEMPLATE_NAME, TEMPLATE_SAMPLES, WhatsAppAccount, WhatsAppError, digits, fill

# Meta retires a version about two years after release: v26.0 came out in July 2026.
GRAPH = "https://graph.facebook.com/v26.0"


@dataclass(frozen=True)
class MetaAccount(WhatsAppAccount):
    account_id: str  # WhatsApp Business Account (WABA) ID
    phone_number_id: str
    token: str = field(repr=False)

    def ids(self) -> dict:
        return {"account_id": self.account_id, "phone_number_id": self.phone_number_id}

    def _call(self, method: str, path: str, **request) -> dict:
        try:
            response = requests.request(method, f"{GRAPH}/{path}", headers={"Authorization": f"Bearer {self.token}"}, timeout=20, **request)
        except requests.RequestException as e:
            raise WhatsAppError("Couldn't reach Meta. Please try again.") from e
        try:
            body = response.json()
        except ValueError:
            body = {}
        if response.ok:
            return body
        error = body.get("error") or {}
        if error.get("code") == 190:
            raise WhatsAppError("Meta didn't accept the access token. Generate a new permanent one and connect again.")
        data = error.get("error_data")
        detail = error.get("error_user_msg") or (data.get("details") if isinstance(data, dict) else None) or error.get("message")
        raise WhatsAppError(f"Meta says: {detail or f'error {response.status_code}'}")

    def describe(self) -> dict:
        numbers = self._call(
            "GET", f"{self.account_id}/phone_numbers",
            params={"fields": "display_phone_number,verified_name,name_status,status", "limit": 100},
        ).get("data", [])
        number = next((n for n in numbers if n.get("id") == self.phone_number_id), None)
        if not number:
            raise WhatsAppError("That phone number ID isn't in this WhatsApp Business account. Check both IDs.")
        try:
            verification = self._call("GET", self.account_id, params={"fields": "business_verification_status"}).get("business_verification_status")
        except WhatsAppError:  # not every token may read it, and nothing depends on it
            verification = None
        return {
            "number": number.get("display_phone_number"),
            "display_name": number.get("verified_name"),
            "name_status": number.get("name_status"),
            "on": number.get("status") == "CONNECTED",
            "number_status": number.get("status"),
            "verification": verification,
        }

    def register_number(self, pin: str) -> None:
        """Switches the number on for the Cloud API. The PIN is its existing two-step one, or becomes it."""
        self._call("POST", f"{self.phone_number_id}/register", json={"messaging_product": "whatsapp", "pin": pin})

    def _templates(self) -> List[dict]:
        return self._call(
            "GET", f"{self.account_id}/message_templates", params={"fields": "name,language,status,category,rejected_reason,components", "limit": 200}
        ).get("data", [])

    def ensure_template(self) -> Tuple[str, str]:
        for template in self._templates():
            if template.get("name") == TEMPLATE_NAME and template.get("language") == TEMPLATE_LANGUAGE:
                return template.get("status") or "PENDING", TEMPLATE_NAME
        created = self._call("POST", f"{self.account_id}/message_templates", json={
            "name": TEMPLATE_NAME,
            "language": TEMPLATE_LANGUAGE,
            "category": "UTILITY",
            "components": [{"type": "BODY", "text": TEMPLATE_BODY, "example": {"body_text": [TEMPLATE_SAMPLES]}}],
        })
        return created.get("status") or "PENDING", TEMPLATE_NAME

    def templates(self) -> List[dict]:
        found = []
        for template in self._templates():
            parts = {part.get("type"): part for part in template.get("components") or []}
            body = parts.get("BODY") or {}
            samples = ((body.get("example") or {}).get("body_text") or [[]])[0]
            reason = template.get("rejected_reason")
            found.append({
                "name": template.get("name"),
                "category": template.get("category"),
                "status": template.get("status"),
                "reason": None if reason in (None, "", "NONE") else reason,
                "example": fill(body.get("text") or "", samples),
                "buttons": [b.get("text") for b in (parts.get("BUTTONS") or {}).get("buttons", [])],
            })
        return found

    def send(self, to: str, values: List[str]) -> None:
        self._call("POST", f"{self.phone_number_id}/messages", json={
            "messaging_product": "whatsapp",
            "to": digits(to),
            "type": "template",
            "template": {
                "name": TEMPLATE_NAME,
                "language": {"code": TEMPLATE_LANGUAGE},
                "components": [{"type": "body", "parameters": [{"type": "text", "text": v} for v in values]}],
            },
        })
