"""How dates, names and numbers read in messages."""
import datetime
import re
from typing import Optional

from ..db.models import Doctor
from ..pipeline.text import display_name
from .settings import MessagingConfig, VisitType

DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def clock(t: datetime.time | datetime.datetime) -> str:
    return f"{t.hour % 12 or 12}:{t.minute:02d} {'am' if t.hour < 12 else 'pm'}"


def short_clock(hhmm: str) -> str:
    return clock(datetime.time.fromisoformat(hhmm)).replace(":00", "")


def day(d: datetime.date) -> str:
    return f"{d:%A} {d.day} {d:%b}"


def day_short(d: datetime.date) -> str:
    return f"{d:%a} {d.day} {d:%b}"


def when(start: datetime.datetime) -> str:
    return f"{day(start)} at {clock(start)}"


def when_from(start: datetime.datetime, now: datetime.datetime) -> str:
    """"tomorrow at 4:30 pm" where that's clearer than the date."""
    days = (start.date() - now.date()).days
    return f"{'today' if days == 0 else 'tomorrow'} at {clock(start)}" if days in (0, 1) else when(start)


def opening_hours(config: MessagingConfig) -> str:
    open_days = config.open_days
    if not open_days:
        return "Closed"
    if len(open_days) > 2 and open_days[-1] - open_days[0] == len(open_days) - 1:
        days = f"{DAYS[open_days[0]]} to {DAYS[open_days[-1]]}"
    else:
        days = ", ".join(DAYS[d] for d in open_days)
    return f"{days}, " + " and ".join(f"{short_clock(s.start)} to {short_clock(s.end)}" for s in config.sessions)


def doctor_name(doctor: Optional[Doctor]) -> str:
    if not doctor:
        return "the doctor"
    name = display_name(doctor.full_name) or ""
    return name if re.match(r"dr\b", name, re.IGNORECASE) else f"Dr. {name}"


def first_name(full_name: str) -> str:
    words = [w for w in re.sub(r"^(mr|mrs|ms|miss|master|dr)\b\.?\s*", "", full_name.strip(), flags=re.IGNORECASE).split() if w]
    return (display_name(words[0]) if words else "") or "there"


def visit_type_for(reason: Optional[str], config: MessagingConfig) -> Optional[VisitType]:
    """Staff type "Root canal, lower left" for a "Filling or root canal": any of the names in it counts.
    "Follow-up after root canal" is a follow-up, so it never gets the root canal's instructions."""
    reason = (reason or "").lower()
    matches = []
    for kind in config.visit_types:
        name = kind.name.lower()
        if ("follow" in reason) != ("follow" in name):
            continue
        for part in {name, *re.split(r" or |/|,", name)}:
            if part.strip() and re.search(rf"(?<!\w){re.escape(part.strip())}(?!\w)", reason):
                matches.append((len(part), kind))
    return max(matches, key=lambda m: m[0], default=(0, None))[1]


def visit_called(reason: Optional[str], config: MessagingConfig) -> str:
    """The reason on an appointment is free text that can be medical, so it never goes out as it is."""
    kind = visit_type_for(reason, config)
    if kind:
        return kind.called or kind.name.lower()
    reason = (reason or "").lower()
    return "follow-up visit" if "follow" in reason else "consultation" if "consult" in reason else "appointment"


def split(text: str, limit: int = 1500) -> list[str]:
    """Twilio takes 1,600 characters a message. Breaks at a line or a space."""
    parts = []
    while len(text) > limit:
        cut = max(text.rfind("\n", 0, limit), text.rfind(" ", 0, limit) if "\n" not in text[:limit] else -1)
        cut = cut if cut > 0 else limit
        parts.append(text[:cut].strip())
        text = text[cut:].strip()
    return [*parts, text] if text else parts


def full_number(raw: Optional[str], timezone: str) -> str:
    """Digits with the country code, as WhatsApp gives them. "98765 43210" at a clinic in India is
    an Indian number. Empty when it can't be one."""
    digits = re.sub(r"\D", "", raw or "")
    if not (raw or "").strip().startswith("+"):
        digits = digits.removeprefix("00") if digits.startswith("00") else digits
        if timezone in ("Asia/Kolkata", "Asia/Calcutta"):
            local = digits.removeprefix("0")
            if len(local) == 10:
                digits = "91" + local
    return digits if 8 <= len(digits) <= 15 else ""
