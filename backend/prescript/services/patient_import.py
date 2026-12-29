"""Brings a clinic's existing patients in from their paper files. Run from the command line only:

    prescript --clinic "Dentacure Clinic" import-patients "<folder>"          read, and write drafts
    prescript --clinic "Dentacure Clinic" import-patients "<folder>" --load   save the ready drafts

<folder> holds one folder per patient, with their case sheet (PDF or photos) and X-rays, in
subfolders or not. An X-ray named after its teeth ("36.jpeg", "36,37.jpeg") is filed under them.

Reading never touches the database. It writes one draft per patient to data/imports/<folder>/,
with "status": "review", or "check" when the record contradicts itself or lacks something needed.
Someone compares every draft with the paper, corrects it, and changes its status to "ready"; only
those are loaded. The AI misses marks now and then without noticing, so none is ready by itself.
Loading messages nobody and books nothing.
"""
import datetime
import hashlib
import io
import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable, Dict, List, NamedTuple, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db.models import (
    TOOTH_STATUSES, Clinic, Doctor, Document, Patient, PatientPaperId, Scan, ToothFinding, Visit,
)
from ..pipeline.case_records import CaseRecord, read_case_record
from ..pipeline.text import valid_iso_date
from .documents import ALLOWED_EXTENSIONS, MAX_UPLOAD_BYTES, find_duplicate, save_upload
from .matching import clean_patient_name, find_doctor_by_name, find_patient_by_mrn
from .records import audit, remove_file

MAX_IMAGES = 30  # per patient, in one AI request
FAR_APART = datetime.timedelta(days=7)  # an X-ray this far from every visit is worth a second look
AT_ONCE = 4
_pdf_lock = threading.Lock()  # PDFium can't be used from two threads at once
# IS20261206_123400_7767_06690122.jpeg (X-ray sensors), IMG20261226205754.jpg (phones)
_FILENAME_DATE = re.compile(r"(?<!\d)(20\d{2})[-_]?(\d{2})[-_]?(\d{2})(?!\d(?!\d{5}))")
_FILENAME_TEETH = re.compile(r"\d{2}(?:[\s,_&-]+\d{2})*")


class ImportProblem(Exception):
    pass


class Page(NamedTuple):
    file: str  # relative to the patient's folder
    page: Optional[int]  # of a PDF, from 1
    data: bytes  # what gets stored: the image as it is, or the PDF page as a JPEG

    @property
    def name(self) -> str:
        path = Path(self.file)
        return f"{path.stem} p{self.page}.jpg" if self.page else path.name


# ---------- files ----------

def _pdf_pages(path: Path) -> List[bytes]:
    import pypdfium2

    with _pdf_lock:
        pdf = pypdfium2.PdfDocument(path)
        try:
            return [_jpeg(page.render(scale=200 / 72).to_pil()) for page in pdf]
        finally:
            pdf.close()


def _jpeg(image, longest: Optional[int] = None) -> bytes:
    if longest:
        image.thumbnail((longest, longest))
    out = io.BytesIO()
    image.convert("RGB").save(out, "JPEG", quality=88)
    return out.getvalue()


def _for_reading(data: bytes) -> bytes:
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(data)) as image:
        return _jpeg(ImageOps.exif_transpose(image), longest=2000)


def patient_pages(folder: Path) -> tuple:
    """(pages, names of files that can't be used)"""
    pages, unusable = [], []
    for path in sorted(p for p in folder.rglob("*") if p.is_file()):
        name, ext = path.relative_to(folder).as_posix(), path.suffix.lower()
        if path.name.startswith(".") or path.name.lower() in ("thumbs.db", "desktop.ini"):
            continue
        if ext == ".pdf":
            pages += [Page(name, i, data) for i, data in enumerate(_pdf_pages(path), start=1)]
        elif ext in ALLOWED_EXTENSIONS and path.stat().st_size <= MAX_UPLOAD_BYTES:
            pages.append(Page(name, None, path.read_bytes()))
        else:
            unusable.append(name)
    return pages, unusable


def filename_date(name: str) -> Optional[str]:
    match = _FILENAME_DATE.search(Path(name).stem)
    try:
        return datetime.date(*map(int, match.groups())).isoformat() if match else None
    except ValueError:
        return None


def filename_teeth(name: str) -> List[int]:
    stem = Path(name).stem.strip()
    teeth = [int(n) for n in re.findall(r"\d{2}", stem)] if _FILENAME_TEETH.fullmatch(stem) else []
    return teeth if all(map(is_tooth, teeth)) else []


def is_tooth(n) -> bool:
    if not isinstance(n, int):
        return False
    quadrant, position = divmod(n, 10)
    return (1 <= quadrant <= 4 and 1 <= position <= 8) or (5 <= quadrant <= 8 and 1 <= position <= 5)


# ---------- reading ----------

def draft_from(record: CaseRecord, pages: List[Page], unusable: List[str]) -> dict:
    seen = {image.number: image for image in record.images}
    files, check, notes = [], list(record.conflicts), list(record.date_questions)
    for number, page in enumerate(pages, start=1):
        image = seen.get(number)
        entry = {"file": page.file, "page": page.page, "kind": image.kind if image else "other"}
        if image and image.kind in ("xray", "opg"):
            named = filename_teeth(page.file)
            entry["teeth"] = (named or image.teeth) if image.kind == "xray" else []
            entry["taken_on"] = filename_date(page.file)
            entry["why"] = "Teeth taken from the file name" if named else image.why
            if image.kind == "xray" and not named and not image.teeth_sure:
                check.append(f"{page.file}: not sure which teeth this X-ray shows ({image.why})")
        elif not image or image.kind == "other":
            notes.append(f"{page.name} won't be imported: {image.why if image else 'the AI skipped it'}")
        files.append(entry)

    visits = [visit.model_dump() for visit in record.visits]
    for visit in visits:
        if undated := visit.pop("undated_work"):
            notes.append(f"No date of its own, so put under {visit['date']}: {undated}")
    patient = record.patient.model_dump()
    patient["phone_number"] = re.sub(r"\D", "", patient["phone_number"] or "") or None
    if not patient["phone_number"]:
        notes.append("No phone number")
    elif len(patient["phone_number"]) not in (10, 12):
        check.append(f"Phone number {patient['phone_number']} has {len(patient['phone_number'])} digits")

    dates = [datetime.date.fromisoformat(v["date"]) for v in visits if valid_iso_date(v["date"])]
    written = {f["tooth"] for v in visits for f in v["findings"]}
    for f in files:
        if f["kind"] not in ("xray", "opg"):
            continue
        if f["taken_on"] and dates and all(abs(datetime.date.fromisoformat(f["taken_on"]) - d) > FAR_APART for d in dates):
            notes.append(f"{f['file']}: taken {f['taken_on']}, more than a week from every visit")
        if f["teeth"] and not written & set(f["teeth"]):
            notes.append(f"{f['file']}: filed under {f['teeth']}, which the case sheet doesn't mention")
    notes += [f"Hard to read: {u}" for u in record.unclear]
    notes += [f"{name} can't be used (only PDF, JPG, PNG and WebP up to 20 MB)" for name in unusable]

    draft = {"status": "", "check": check, "notes": notes, "patient": patient, "visits": visits, "files": files}
    draft["check"] += problems(draft)
    draft["status"] = "check" if draft["check"] else "review"
    return draft


def problems(draft: dict) -> List[str]:
    """What must be right before a draft can be saved. Checked again at loading, after hand edits."""
    found = []
    today = datetime.date.today().isoformat()
    if not (draft["patient"].get("full_name") or "").strip():
        found.append("No patient name")
    if draft["patient"].get("date_of_birth") and not valid_iso_date(draft["patient"]["date_of_birth"]):
        found.append(f"Birth date {draft['patient']['date_of_birth']!r} isn't a YYYY-MM-DD date")
    if not draft["visits"]:
        found.append("No visits")
    if not any(f["kind"] == "case_sheet" for f in draft["files"]):
        found.append("No case sheet page")
    for visit in draft["visits"]:
        if not valid_iso_date(visit.get("date")):
            found.append(f"A visit has no usable date: {visit.get('summary')}")
        elif visit["date"] > today:
            found.append(f"Visit date {visit['date']} is in the future")
        for f in visit["findings"]:
            if not is_tooth(f["tooth"]) or f["status"] not in TOOTH_STATUSES:
                found.append(f"Not a valid finding: tooth {f['tooth']}, {f['status']}")
    for f in draft["files"]:
        if f["kind"] == "xray" and not (f.get("teeth") and all(map(is_tooth, f["teeth"]))):
            found.append(f"{f['file']}: say which teeth this X-ray shows")
        if f.get("taken_on") and not valid_iso_date(f["taken_on"]):
            found.append(f"{f['file']}: {f['taken_on']!r} isn't a YYYY-MM-DD date")
    return found


def _read_patient(folder: Path) -> dict:
    try:
        pages, unusable = patient_pages(folder)
        if not pages:
            return {"status": "skipped", "notes": ["No PDF or image files"]}
        if len(pages) > MAX_IMAGES:
            raise ImportProblem(f"{len(pages)} pages and images; the most for one patient is {MAX_IMAGES}")
        record = read_case_record([
            (f"{p.file}, page {p.page}" if p.page else p.file, _for_reading(p.data)) for p in pages
        ])
        if not any(image.kind == "case_sheet" for image in record.images) and not record.patient.full_name:
            return {"status": "skipped", "notes": ["No patient record in here", *(i.why for i in record.images)]}
        return draft_from(record, pages, unusable)
    except Exception as error:  # one bad folder mustn't stop the others; reading again retries it
        return {"status": "failed", "notes": [f"{type(error).__name__}: {error}"]}


def drafts_dir(folder: Path) -> Path:
    return get_settings().data_dir / "imports" / folder.name


def _save(path: Path, draft: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(draft, indent=2, ensure_ascii=False), encoding="utf-8")


def patient_folders(folder: Path, only: Optional[List[str]] = None) -> List[Path]:
    folders = sorted(p for p in folder.iterdir() if p.is_dir())
    if missing := set(only or []) - {p.name for p in folders}:
        raise ImportProblem(f"No folder called {', '.join(sorted(missing))} in {folder}")
    return [p for p in folders if not only or p.name in only]


def read_folder(folder: Path, clinic_name: str, only: Optional[List[str]] = None, again: bool = False) -> Dict[str, dict]:
    """Drafts by patient folder. One that exists is kept as it is, hand edits included, unless `again`;
    what's already loaded is never read again."""
    drafts, todo = {}, []
    for path in patient_folders(folder, only):
        target = drafts_dir(folder) / f"{path.name}.json"
        existing = json.loads(target.read_text(encoding="utf-8")) if target.exists() else None
        if existing and (existing["status"] == "loaded" or not (again or existing["status"] == "failed")):
            drafts[path.name] = existing
        else:
            todo.append(path)
    with ThreadPoolExecutor(AT_ONCE) as pool:
        for path, draft in zip(todo, pool.map(_read_patient, todo)):
            drafts[path.name] = {"clinic": clinic_name, **draft}
    _flag_shared_ids(drafts)
    for path in todo:
        _save(drafts_dir(folder) / f"{path.name}.json", drafts[path.name])
    return dict(sorted(drafts.items()))


def _flag_shared_ids(drafts: Dict[str, dict]) -> None:
    owners: Dict[str, List[str]] = {}
    for name, draft in drafts.items():
        if paper_id := (draft.get("patient") or {}).get("paper_id"):
            owners.setdefault(paper_id, []).append(name)
    for paper_id, names in owners.items():
        for name in names if len(names) > 1 else []:
            if drafts[name]["status"] in ("review", "check"):
                drafts[name]["status"] = "check"
                drafts[name]["check"].append(f"{paper_id} is also on: {', '.join(n for n in names if n != name)}")


# ---------- loading ----------

def _notes(patient: dict, first_visit: str) -> str:
    """Details the patient record has no field for."""
    age = patient.get("age")
    parts = [
        age and not patient.get("date_of_birth") and f"Age {age} in {datetime.date.fromisoformat(first_visit):%B %Y}",
        patient.get("occupation"),
        patient.get("allergies") and f"Allergies: {patient['allergies']}",
        patient.get("medical_history") and f"Medical history: {patient['medical_history']}",
        patient.get("dental_history") and f"Dental history: {patient['dental_history']}",
        patient.get("paper_id") and f"Paper record {patient['paper_id']}",
    ]
    return " · ".join(p for p in parts if p)


def load_patient(db: Session, clinic: Clinic, folder: Path, draft: dict, saved: List[Document]) -> Patient:
    """Adds everything in the draft without committing. Files go to storage straight away, so
    `saved` lists them for the caller to remove if it doesn't commit."""
    if wrong := problems(draft):
        raise ImportProblem("; ".join(wrong))
    if draft["clinic"] != clinic.name:
        raise ImportProblem(f"This draft is for {draft['clinic']}, not {clinic.name}")
    details = draft["patient"]
    if existing := find_patient_by_mrn(db, details.get("paper_id")):
        raise ImportProblem(f"{details['paper_id']} is already in the clinic: {existing.full_name} ({existing.mrn})")
    pages = {(p.file, p.page): p for p in patient_pages(folder)[0]}
    for f in draft["files"]:
        page = pages.get((f["file"], f["page"]))
        if not page:
            raise ImportProblem(f"{f['file']} is no longer in the folder")
        if f["kind"] != "other" and find_duplicate(db, page.data):
            raise ImportProblem(f"{page.name} is already in the clinic")

    visits = sorted(draft["visits"], key=lambda v: v["date"])
    patient = Patient(
        full_name=clean_patient_name(details["full_name"].strip()),
        phone_number=details.get("phone_number"), email=details.get("email"),
        date_of_birth=datetime.date.fromisoformat(details["date_of_birth"]) if details.get("date_of_birth") else None,
        sex=details.get("sex"), address=details.get("address"), notes=_notes(details, visits[0]["date"]),
    )
    db.add(patient)
    db.flush()
    if details.get("paper_id"):
        db.add(PatientPaperId(patient_id=patient.id, number=details["paper_id"].strip()))

    doctors = list(db.scalars(select(Doctor).where(Doctor.is_active)))
    for v in visits:
        doctor = find_doctor_by_name(db, v.get("doctor_name")) or (doctors[0] if len(doctors) == 1 else None)
        visit = Visit(
            patient_id=patient.id, doctor_id=doctor.id if doctor else None, doctor_name_raw=v.get("doctor_name"),
            clinic_name=clinic.name, visit_date=datetime.date.fromisoformat(v["date"]),
            diagnosis=v["diagnosis"], summary=v["summary"], medications=v["medications"],
            findings=[ToothFinding(tooth=f["tooth"], status=f["status"], planned=f["planned"], text=f["text"][:500], sort_order=i)
                      for i, f in enumerate(v["findings"])],
        )
        db.add(visit)
        db.flush()

    def store(page: Page, **where) -> Document:
        jpeg = page.page or Path(page.file).suffix.lower() in (".jpg", ".jpeg")
        kind = "image/jpeg" if jpeg else f"image/{Path(page.file).suffix[1:].lower()}"
        document = save_upload(db, page.data, page.name, kind, None, patient_id=patient.id, **where)
        saved.append(document)
        db.flush()
        return document

    # The case sheet goes with the latest visit: that is how far the paper had got when it was scanned.
    sheet: Optional[Document] = None
    for i, f in enumerate(f for f in draft["files"] if f["kind"] == "case_sheet"):
        page = pages[f["file"], f["page"]]
        document = store(page, kind="extra_page" if sheet else "prescription", visit_id=visit.id,
                         parent_id=sheet.id if sheet else None, sort_order=i)
        if not sheet:
            sheet, document.status = document, "confirmed"
    for f in draft["files"]:
        if f["kind"] in ("xray", "opg"):
            document = store(pages[f["file"], f["page"]], kind="scan")
            document.status = "attached"
            db.add(Scan(
                patient_id=patient.id, document_id=document.id, kind=f["kind"], teeth=f["teeth"] if f["kind"] == "xray" else [],
                taken_on=datetime.date.fromisoformat(f["taken_on"]) if f.get("taken_on") else None,
            ))
    audit(db, None, "patient.imported", "patient", patient.id, f"{patient.full_name} ({patient.mrn}), from {folder.name}")
    db.flush()
    return patient


def load_folder(db: Session, clinic: Clinic, folder: Path, only: Optional[List[str]], say: Callable[[str], None]) -> None:
    """Saves each ready draft on its own, so a problem with one patient leaves the others in."""
    for path in patient_folders(folder, only):
        target = drafts_dir(folder) / f"{path.name}.json"
        if not target.exists():
            say(f"{path.name}: not read yet")
            continue
        draft = json.loads(target.read_text(encoding="utf-8"))
        if draft["status"] != "ready":
            say(f"{path.name}: left out ({draft['status']})")
            continue
        saved: List[Document] = []
        try:
            patient = load_patient(db, clinic, path, draft, saved)
            db.commit()
        except Exception as error:
            db.rollback()
            for document in saved:
                try:
                    remove_file(document)
                except Exception as leftover:
                    say(f"  couldn't remove {document.stored_path}: {leftover}")
            say(f"{path.name}: NOT loaded. {error}")
            if not isinstance(error, ImportProblem):
                raise
            continue
        draft.update(status="loaded", patient_id=patient.mrn)
        _save(target, draft)
        say(f"{path.name}: {patient.full_name} is now {patient.mrn}")


def describe(name: str, draft: dict) -> str:
    """A draft in a few lines, for checking it against the paper."""
    lines = [f"\n== {name}: {draft['status'].upper()}"]
    if patient := draft.get("patient"):
        about = [patient["full_name"], patient["paper_id"], patient["age"] and f"{patient['age']} years", patient["sex"],
                 patient["phone_number"], patient["address"], patient["occupation"]]
        lines.append("   " + " | ".join(str(a) for a in about if a))
        for v in draft["visits"]:
            lines.append(f"   {v['date']}  {v['diagnosis']}")
            lines += [f"      {f['tooth']} {f['status']}{' (to do)' if f['planned'] else ''}: {f['text']}" for f in v["findings"]]
        for f in draft["files"]:
            if f["kind"] in ("xray", "opg"):
                lines.append(f"   {f['kind']} {f['file']}: teeth {f['teeth']}, taken {f['taken_on']}. {f['why']}")
    lines += [f"   CHECK: {c}" for c in draft.get("check", [])]
    lines += [f"   note: {n}" for n in draft.get("notes", [])]
    return "\n".join(lines)
