"""LLM extraction of structured visit data from prescription / case-sheet images.

Moved from schedule_meet.py unchanged in behaviour; the model deployment name
and API version now come from settings instead of being hardcoded. Uses plain
OpenAI when OPENAI_API_KEY is set, otherwise Azure OpenAI.
"""
import base64
import os
from typing import List, Optional

from pydantic import BaseModel, Field

from ..config import get_settings
from ..prompts import PROMPTS

_PROMPTS = PROMPTS["extraction"]
_FIELDS, _NEXT = _PROMPTS["fields"], _PROMPTS["next_visit_fields"]


class NextVisit(BaseModel):
    date: str = Field(description=_NEXT["date"])
    time: str = Field(description=_NEXT["time"])
    reason: Optional[str] = Field(default=None, description=_NEXT["reason"])
    location: Optional[str] = Field(default=None, description=_NEXT["location"])


class PrescriptionSummary(BaseModel):
    patient_id: Optional[str] = Field(default=None, description=_FIELDS["patient_id"])
    patient_name: Optional[str] = Field(default=None, description=_FIELDS["patient_name"])
    doctor_name: Optional[str] = Field(default=None, description=_FIELDS["doctor_name"])
    clinic_name: Optional[str] = Field(default=None, description=_FIELDS["clinic_name"])
    diagnosis: Optional[str] = Field(
        default=None,
        description=_FIELDS["diagnosis"])
    medications: List[str] = Field(default_factory=list, description=_FIELDS["medications"])
    summary: str = Field(
        description=_FIELDS["summary"])
    visit_date: Optional[str] = Field(default=None, description=_FIELDS["visit_date"])
    next_visit: Optional[NextVisit] = Field(default=None, description=_FIELDS["next_visit"])


class ExtractionNotConfigured(RuntimeError):
    pass


def get_llm(**options):
    settings = get_settings()
    if not settings.llm_configured:
        raise ExtractionNotConfigured(
            "Set OPENAI_API_KEY (or AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_KEY) in .env to enable extraction"
        )
    if settings.llm_provider == "openai":
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(model=settings.openai_model, api_key=settings.openai_api_key, **options)
    from langchain_openai import AzureChatOpenAI

    return AzureChatOpenAI(
        azure_endpoint=settings.azure_openai_endpoint,
        azure_deployment=settings.azure_openai_deployment,
        api_version=settings.azure_openai_api_version,
        api_key=settings.azure_openai_key,
        **options,
    )


def _image_data_url(image_path: str) -> str:
    with open(image_path, "rb") as f:
        image_data = base64.b64encode(f.read()).decode("utf-8")
    ext = os.path.splitext(image_path)[1].lstrip(".").lower() or "jpeg"
    if ext == "jpg":
        ext = "jpeg"
    return f"data:image/{ext};base64,{image_data}"


def generate_prescription_summary(image_path: str, extra_image_paths: Optional[List[str]] = None) -> PrescriptionSummary:
    """extra_image_paths: additional pages of the SAME case sheet (e.g. the
    backside) to read together with image_path as one document — not separate
    visits. Medications/diagnosis are often split across front and back, so
    passing linked extra pages here (rather than extracting each in isolation)
    is what makes the combined result complete."""
    from langchain_core.messages import HumanMessage

    text = _PROMPTS["instructions"] + (f" {_PROMPTS['extra_pages']}" if extra_image_paths else "")
    content = [{"type": "text", "text": text}]
    for path in [image_path, *(extra_image_paths or [])]:
        content.append({"type": "image_url", "image_url": {"url": _image_data_url(path)}})

    llm = get_llm().with_structured_output(PrescriptionSummary)
    return llm.invoke([HumanMessage(content=content)])
