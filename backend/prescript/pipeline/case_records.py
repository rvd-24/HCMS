"""Reads a patient's whole paper file at once: every page of the case sheet together with their
X-rays, because only the written record says which teeth an X-ray shows."""
import base64
from typing import List, Literal, Optional, Tuple

from pydantic import BaseModel, Field

from ..prompts import PROMPTS
from .extraction import get_llm

_PROMPTS = PROMPTS["patient_import"]
_P, _V, _T, _I, _R = (_PROMPTS[k] for k in ("patient_fields", "visit_fields", "finding_fields", "image_fields", "record_fields"))


class SheetPatient(BaseModel):
    paper_id: Optional[str] = Field(default=None, description=_P["paper_id"])
    full_name: Optional[str] = Field(default=None, description=_P["full_name"])
    age: Optional[int] = Field(default=None, description=_P["age"])
    date_of_birth: Optional[str] = Field(default=None, description=_P["date_of_birth"])
    sex: Optional[Literal["M", "F"]] = Field(default=None, description=_P["sex"])
    phone_number: Optional[str] = Field(default=None, description=_P["phone_number"])
    email: Optional[str] = Field(default=None, description=_P["email"])
    address: Optional[str] = Field(default=None, description=_P["address"])
    occupation: Optional[str] = Field(default=None, description=_P["occupation"])
    medical_history: Optional[str] = Field(default=None, description=_P["medical_history"])
    dental_history: Optional[str] = Field(default=None, description=_P["dental_history"])
    allergies: Optional[str] = Field(default=None, description=_P["allergies"])


class SheetFinding(BaseModel):
    tooth: int = Field(description=_T["tooth"])
    status: Literal["implant", "missing", "crown", "rct", "filled", "caries", "noted"] = Field(description=_T["status"])
    planned: bool = Field(description=_T["planned"])
    text: str = Field(description=_T["text"])


class SheetVisit(BaseModel):
    date: Optional[str] = Field(default=None, description=_V["date"])
    undated_work: Optional[str] = Field(default=None, description=_V["undated_work"])
    doctor_name: Optional[str] = Field(default=None, description=_V["doctor_name"])
    diagnosis: str = Field(description=_V["diagnosis"])
    summary: str = Field(description=_V["summary"])
    medications: List[str] = Field(default_factory=list, description=_V["medications"])
    findings: List[SheetFinding] = Field(default_factory=list, description=_V["findings"])


class SheetImage(BaseModel):
    number: int = Field(description=_I["number"])
    kind: Literal["case_sheet", "xray", "opg", "other"] = Field(description=_I["kind"])
    teeth: List[int] = Field(default_factory=list, description=_I["teeth"])
    teeth_sure: bool = Field(description=_I["teeth_sure"])
    why: str = Field(description=_I["why"])


class CaseRecord(BaseModel):
    patient: SheetPatient
    # Not used by the import: writing every mark down first is what stops the model from missing
    # one, or from reading a drawing as what the diagnosis says it should show.
    chart_marks: List[str] = Field(description=_R["chart_marks"])
    visits: List[SheetVisit] = Field(description=_R["visits"])
    images: List[SheetImage] = Field(description=_R["images"])
    conflicts: List[str] = Field(default_factory=list, description=_R["conflicts"])
    date_questions: List[str] = Field(default_factory=list, description=_R["date_questions"])
    unclear: List[str] = Field(default_factory=list, description=_R["unclear"])


def read_case_record(images: List[Tuple[str, bytes]]) -> CaseRecord:
    """images: (label, JPEG bytes) in order; the label tells the model the file name and page."""
    from langchain_core.messages import HumanMessage

    content = [{"type": "text", "text": _PROMPTS["instructions"]}]
    for number, (label, jpeg) in enumerate(images, start=1):
        content.append({"type": "text", "text": f"Image {number}: {label}"})
        content.append({"type": "image_url", "image_url": {
            "url": f"data:image/jpeg;base64,{base64.b64encode(jpeg).decode()}", "detail": "high",
        }})
    return get_llm().with_structured_output(CaseRecord).invoke([HumanMessage(content=content)])
