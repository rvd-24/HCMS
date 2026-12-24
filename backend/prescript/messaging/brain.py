"""The AI side of the bot: works out what a typed message asks for.

It only reads. It never books, moves or cancels anything: it says what the patient wants, and
chat.py offers real free times and asks for a tap to confirm. The one text it writes itself is an
answer about the clinic, from the facts in the prompt. Anything medical goes to the clinic's team."""
import datetime
import re
import traceback
from typing import List, Literal, Optional

from pydantic import BaseModel, Field

from ..config import get_settings
from ..db.models import Doctor
from ..pipeline.extraction import get_llm
from ..prompts import PROMPTS
from .settings import MessagingConfig
from .wording import clock, day, doctor_name, opening_hours

Intent = Literal[
    "book", "reschedule", "cancel", "my_appointments", "confirm_coming", "running_late",
    "clinic_info", "small_talk", "ask_clinic", "stop_messages", "unclear",
]


_PROMPTS = PROMPTS["whatsapp_bot"]
_FIELDS = _PROMPTS["fields"]


class Understanding(BaseModel):
    intent: Intent = Field(description=_FIELDS["intent"])
    visit_type: Optional[str] = Field(default=None, description=_FIELDS["visit_type"])
    doctor: Optional[str] = Field(default=None, description=_FIELDS["doctor"])
    date: Optional[str] = Field(default=None, description=_FIELDS["date"])
    time: Optional[str] = Field(default=None, description=_FIELDS["time"])
    session: Optional[str] = Field(default=None, description=_FIELDS["session"])
    answer: Optional[str] = Field(default=None, description=_FIELDS["answer"])


def understand(
    text: str, recent: List[tuple[str, str]], clinic: str, config: MessagingConfig, phone: str, address: str,
    doctors: List[Doctor], now: datetime.datetime,
) -> Optional[Understanding]:
    """`recent` is (who, text) of the last few messages. None when the AI is off or can't be reached."""
    if not config.ai or not get_settings().llm_configured:
        return None
    from langchain_core.messages import HumanMessage, SystemMessage

    names = {d.id: doctor_name(d) for d in doctors}
    away = [
        f"{names.get(off.doctor_id, 'one doctor') if off.doctor_id else 'the whole clinic'} from {day(off.start)} to {day(off.end)}"
        for off in config.time_off if off.end >= now.date()
    ]
    prompt = _PROMPTS["system"].format(
        clinic=clinic, today=f"{now:%A %Y-%m-%d}", time=clock(now), hours=opening_hours(config),
        sessions=", ".join(f"{s.label} ({s.start} to {s.end})" for s in config.sessions),
        time_off="; ".join(away) or "nothing planned", address=address, phone=phone or "not given",
        doctors=", ".join(f"{doctor_name(d)}{f' ({d.specialty})' if d.specialty else ''}" for d in doctors) or "not given",
        visit_types=", ".join(t.name for t in config.visit_types) or "not given",
        facts="".join(f"- {line.strip()}\n" for line in config.facts.splitlines() if line.strip()),
    )
    chat = "\n".join(f"{who}: {said[:400]}" for who, said in recent)
    question = _PROMPTS["message"].format(chat=chat or "(nothing)", text=text[:1500])
    try:
        llm = get_llm(timeout=20, max_retries=1).with_structured_output(Understanding)
        return llm.invoke([SystemMessage(content=prompt), HumanMessage(content=question)])
    except Exception:  # the bot carries on with buttons and key words
        traceback.print_exc()
        return None


# Never left to the AI, and checked before anything else.
URGENT = re.compile(
    r"\b(emergency|unconscious|faint(ed|ing)?|can'?t breathe|cannot breathe|difficulty (in )?breathing|trouble breathing|chest pain|"
    r"(heavy|severe|lot of|won'?t stop|not stopping|continuous) bleeding|bleeding (a lot|heavily|won'?t|not stop|doesn'?t stop|is not stopping)|suicid\w*)\b",
    re.IGNORECASE,
)

_WORDS: list[tuple[Intent, str]] = [
    ("reschedule", r"re-?schedul\w*|postpone|prepone|change (my|the) (appointment|time)|another (time|day)"),
    ("cancel", r"cancel\w*"),
    ("my_appointments", r"my appointments?|when is my"),
    ("running_late", r"(running|be|getting) late"),
    ("ask_clinic", r"(talk|speak) to|call me"),
    ("book", r"book\w*|appointments?|see (the|a) doctor"),
    ("clinic_info", r"timings?|open|address|location|where are you|directions|hours"),
]


def by_keywords(text: str) -> Optional[Understanding]:
    """Stands in for the AI when it's off or down."""
    for intent, pattern in _WORDS:
        if re.search(rf"\b({pattern})\b", text, re.IGNORECASE):
            return Understanding(intent=intent)
    return None
