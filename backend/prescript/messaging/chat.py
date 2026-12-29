"""The bot's side of a conversation. Wording and numbering (C1.1, ...): docs/whatsapp/free-flow-messages.md.

Where a chat is lives in WhatsAppChat.state:
    step   the question just asked, when its answer can be typed ("name", "age", ...)
    reg    a new patient's answers so far
    book   the visit being booked or moved: reason, doctor, day, part, time, start, with_doctor, move

Every button and list row has an id of the form "action" or "action:value", handled by the method
on_<action>. The template buttons' ids (templates.json) are actions too.
"""
import copy
import datetime
import re
from typing import Callable, List, Optional

from sqlalchemy import select

from ..db.models import ACTIVE_APPOINTMENT_STATUSES, Appointment, AuditEvent, Doctor, Patient, Visit, WhatsAppChat, WhatsAppMessage, now
from ..pipeline.text import valid_iso_date
from ..services import appointments as booking
from ..services.records import audit
from . import brain, notices
from .line import Line, Option
from .links import form_link
from .slots import LOOK_AHEAD_DAYS, Slot, bookable_doctors, free_slots, is_open, next_opening, session_of
from .wording import clock, day, day_short, doctor_name, first_name, opening_hours, visit_called, visit_type_for, when, when_from

TOO_CLOSE = datetime.timedelta(hours=2)
STATE_LASTS = datetime.timedelta(hours=12)  # an unfinished booking from yesterday isn't picked up again
STAFF_LASTS = datetime.timedelta(hours=24)  # the bot takes over again after this long without a message
BACK_AFTER = datetime.timedelta(hours=24)  # a registered patient silent for this long is welcomed back
MAX_UPCOMING = 4  # visits per number, so nobody can fill the calendar
ANY_DOCTOR = "any"
MEDIA = "media"  # WhatsAppMessage.choice of a photo, voice note or file
BACK = Option("menu", "Back to menu")
TALK = Option("talk_to_clinic", "Talk to the clinic")
CONSENT = [Option("consent:yes", "Yes, continue"), Option("consent:quiet", "Book, no reminders"), Option("consent:no", "No thanks")]
SKIP_EMAIL = [Option("no_email", "Skip")]
SEXES = {"male": ("Male", "M"), "female": ("Female", "F"), "other": ("Other", "Other"), "none": ("Prefer not to say", None)}
FIELDS = {"name": "Name", "age": "Age", "sex": "Gender", "email": "Email"}
NOT_A_NAME = re.compile(
    r"\b(hi|hello|hey|yes|no|ok|okay|book\w*|appointments?|cancel\w*|timings?|doctor|clinic|help|want|need|please|thanks?|pain|tooth|when|what|how)\b",
    re.IGNORECASE,
)
GOODBYE = re.compile(r"\b(thanks?|thank you|thx|bye|goodbye|good ?night|ok|okay)\b", re.IGNORECASE)


def _bare(doctor: str) -> str:
    """The AI sometimes leaves out the "Dr."."""
    return doctor.lower().removeprefix("dr.").strip()


def _plain(text: str) -> str:
    return re.sub(r"[^a-z ]", "", text.lower()).strip()


class Chat:
    def __init__(self, line: Line, chat: WhatsAppChat):
        self.line, self.db, self.chat, self.config = line, line.db, chat, line.config
        self.now = line.now()
        self.state: dict = copy.deepcopy(chat.state or {})  # a copy, or changes inside it wouldn't be saved
        self.after: List[Callable[[], None]] = []  # run once this conversation is saved
        self.tapped: Optional[WhatsAppMessage] = None
        self.source: Optional[WhatsAppMessage] = None  # the message whose button was tapped
        self._patients: Optional[List[Patient]] = None
        self.back = False  # a registered patient's first message in a while

    # ---------- basics ----------

    def say(self, text: str, options: Optional[List[Option]] = None, **kwargs) -> None:
        self.line.reply(self.chat, text, options, **kwargs)

    @property
    def patients(self) -> List[Patient]:
        if self._patients is None:
            self._patients = self.line.patients_in(self.chat)
        return self._patients

    @property
    def patient_ids(self) -> List[str]:
        return [p.id for p in self.patients]

    @property
    def patient(self) -> Optional[Patient]:
        """Who this is about. With several on the number, only once they've said."""
        known = next((p for p in self.patients if p.id == self.chat.patient_id), None)
        return known or (self.patients[0] if len(self.patients) == 1 else None)

    @property
    def name(self) -> str:
        return first_name(self.patient.full_name if self.patient else self.chat.profile_name or "")

    @property
    def consented(self) -> bool:
        """Answered C1.1, or agreed at the front desk. Someone who sent STOP may still chat and book."""
        return self.chat.consent not in ("unknown", "declined")

    @property
    def draft(self) -> dict:
        """The visit being booked or moved."""
        return self.state.setdefault("book", {})

    def welcome_back(self) -> str:
        """Empty unless they've been away. With several patients on the number, we don't know who's writing."""
        if not self.back:
            return ""
        return f"Welcome back, {first_name(self.patient.full_name)}! 👋 " if self.patient else "Welcome back! 👋 "

    def clear(self) -> None:
        self.state = {}

    # ---------- one incoming message ----------

    def handle(self, message: WhatsAppMessage, quiet_for: Optional[datetime.timedelta]) -> None:
        """quiet_for: how long the patient had been silent before this message, None for the first."""
        if quiet_for is None or quiet_for > STATE_LASTS:
            self.clear()
            if len(self.patients) > 1:
                self.chat.patient_id = None
        if self.chat.mode == "staff" and (quiet_for is None or quiet_for > STAFF_LASTS):
            self.chat.mode = "bot"
        self.back = bool(self.patients) and quiet_for is not None and quiet_for > BACK_AFTER
        self._respond(message)
        self.chat.state = self.state

    def _respond(self, message: WhatsAppMessage) -> None:
        text, media = message.body.strip(), message.choice == MEDIA
        tap = bool(message.choice) and not media
        if not tap and self._stop_or_start(text):
            return
        if self.line.deliver_held(self.chat):
            # The clinic's answer was waiting for them to write. The chat stays with the clinic.
            self.chat.mode = "staff"
            if message.choice == "view_reply":
                return
        if not self.config.auto_reply and message.choice != "confirm":
            return self._wait_for_clinic()
        if tap:
            return self.choose(message)
        if brain.URGENT.search(text):
            return self.urgent()
        if self.chat.mode == "staff":
            if _plain(text) != "menu":
                return self._wait_for_clinic()
            self.chat.mode = "bot"  # their question still waits for the clinic
        if media:
            return self.say(  # C11.2
                "I can only read typed messages and button taps for now. Please type your message, or choose from the menu.", [BACK, TALK]
            )
        if not self.consented and self.state.get("step") != "consent":
            return self.ask_consent(text)
        self.typed(text)

    def _stop_or_start(self, text: str) -> bool:
        word = _plain(text)
        if word in ("stop", "stop all", "unsubscribe"):
            self.stop()
        elif word == "start" and self.chat.consent != "granted":
            self._consent("granted")
            self.say("Updates are back on. We'll send your confirmations and reminders here.")  # C11.4
        else:
            return False
        return True

    def stop(self) -> None:
        self._consent("stopped")
        self.clear()
        self.say("You won't get WhatsApp updates from us anymore. You can still message us here anytime. Send START to turn updates back on.")  # C11.3

    def _consent(self, consent: str) -> None:
        self.chat.consent, self.chat.consent_at = consent, now()

    def _wait_for_clinic(self) -> None:
        self.chat.waiting_since = self.chat.waiting_since or now()

    def choose(self, message: WhatsAppMessage) -> None:
        self.tapped, self.source = message, self._source(message)
        action, _, value = message.choice.partition(":")
        handler = getattr(self, f"on_{action}", None)
        if action != "here" and self.state.get("step") == "form":
            self.state["step"] = None  # a button asks afresh: send a new link
        if not handler:
            return self.menu("Sorry, that button doesn't work any more. ")
        from_notice = self.source and self.source.template
        if not self.consented and not from_notice and action not in ("consent", "info", "talk_to_clinic", "menu"):
            return self.ask_consent()
        handler(value)

    def _source(self, message: WhatsAppMessage) -> Optional[WhatsAppMessage]:
        """Twilio says which message the button was on, unless that's over a week old."""
        sent = select(WhatsAppMessage).where(WhatsAppMessage.chat_id == self.chat.id, WhatsAppMessage.sender != "patient")
        if message.reply_to_sid:
            found = self.db.scalar(sent.where(WhatsAppMessage.provider_sid == message.reply_to_sid))
            if found:
                return found
        recent = self.db.scalars(sent.order_by(WhatsAppMessage.created_at.desc()).limit(30)).unique()
        return next((m for m in recent if any(o["id"] == message.choice for o in m.options or [])), None)

    # ---------- typed messages ----------

    def typed(self, text: str) -> None:
        answer = getattr(self, f"answer_{self.state.get('step')}", None)
        if answer:
            return answer(text)
        if _plain(text) in ("menu", "help", "main menu"):
            return self.menu()
        self.route(text)

    def route(self, text: str) -> None:
        """Does what a typed message asks for."""
        doctors = bookable_doctors(self.db)
        wish = brain.understand(
            text, self._recent(), self.line.clinic.name, self.config, self.line.phone(), self.line.address(), doctors, self.now
        ) or brain.by_keywords(text)
        intent = wish.intent if wish else "unclear"
        if intent == "unclear":
            return self.missed()
        self.state["misses"] = 0
        if intent == "book" or (intent == "reschedule" and self.draft.get("move")):
            self._note_wishes(wish, doctors)
            self.need_patient("book") if self.draft.get("move") else self.start_booking()
        elif intent in ("reschedule", "cancel", "my_appointments"):
            self._note_wishes(wish, doctors)
            self.my_appointments({"reschedule": "move", "cancel": "cancel_visit"}.get(intent, "visit"))
        elif intent == "confirm_coming":
            upcoming = self._upcoming()
            self.confirm(upcoming[0]) if upcoming else self.my_appointments()
        elif intent == "running_late":
            self.on_running_late()
        elif intent == "clinic_info":
            self.say(wish.answer, [BACK, TALK]) if wish.answer else self.on_info()
        elif intent == "small_talk":
            back = "" if GOODBYE.search(text) else self.welcome_back()
            self.menu(back or (f"{wish.answer.strip()} " if wish.answer else f"Hi {self.name}! "))
        elif intent == "stop_messages":
            self.stop()
        else:
            self.hand_over(asked=True)

    def _recent(self) -> List[tuple[str, str]]:
        """The last few messages before this one."""
        since = now() - datetime.timedelta(hours=2)
        rows = list(self.db.scalars(
            select(WhatsAppMessage).where(WhatsAppMessage.chat_id == self.chat.id, WhatsAppMessage.created_at > since)
            .order_by(WhatsAppMessage.created_at.desc()).limit(7)
        ).unique())
        return [("Patient" if m.sender == "patient" else "Clinic", m.body) for m in reversed(rows[1:])]

    def _note_wishes(self, wish: brain.Understanding, doctors: List[Doctor]) -> None:
        """Keeps what they said about the visit, so it isn't asked again."""
        book = self.draft
        if not book.get("move"):
            kind = next((t for t in self.config.visit_types if t.name == wish.visit_type), None)
            doctor = next((d for d in doctors if wish.doctor and _bare(doctor_name(d)) == _bare(wish.doctor)), None)
            if kind:
                book["reason"] = kind.name
            if doctor:
                book["doctor"] = doctor.id
        if valid_iso_date(wish.date):
            book.update(day=wish.date, part=None, start=None)
        if wish.session or wish.time:
            part = next((i for i, s in enumerate(self.config.sessions) if s.label == wish.session), None)
            time = wish.time if re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", wish.time or "") else None
            book.update(part=part, time=time, start=None)

    def missed(self) -> None:
        if self.state.get("step") == "form":
            return self.on_here("")  # they're typing instead of opening the form
        misses = self.state.get("misses", 0) + 1
        if misses >= 2:
            return self.hand_over(asked=True)
        self.menu("Sorry, I didn't catch that. ")  # C11.1
        self.state["misses"] = misses

    def urgent(self) -> None:
        self.hand_over(text=(
            f"If this is an emergency, please call {self.line.phone()} now or go to the nearest emergency department. Don't wait for a reply here."
            "\n\nI've also passed your message to our clinic team."
        ))

    # ---------- consent and registration (stage 1) ----------

    def ask_consent(self, first_message: str = "") -> None:  # C1.1
        self.state = {"step": "consent", "first": first_message}
        privacy = f" Privacy policy: {self.config.privacy_url}" if self.config.privacy_url else ""
        self.say(
            f"Welcome to {self.line.clinic.name}! 👋\nTo book a visit, we'll save the details you share with us. We'll also send your "
            f"appointment confirmations and reminders on this number. Your details stay with the clinic.{privacy}\n\nIs that OK?",
            CONSENT,
        )

    def answer_consent(self, text: str) -> None:
        word = _plain(text)
        if word in ("yes", "y", "ok", "okay", "sure", "yes please", "yes continue", "haan", "ha"):
            return self.on_consent("yes")
        if word in ("no", "n", "nope", "no thanks", "no thank you", "nahi"):
            return self.on_consent("no")
        self.state["first"] = f"{self.state.get('first', '')}\n{text}".strip()
        if self.state.get("asked_again"):
            return self.hand_over(asked=True)
        self.state["asked_again"] = True
        self.say("Please choose one of these first, so we know what we may save and send.", CONSENT)

    def on_consent(self, value: str) -> None:
        first = self.state.get("first", "")
        self.clear()
        if value == "no":
            self._consent("declined")
            return self.say(  # C1.12
                f"No problem. We won't save your details or message you first. You can still call us on {self.line.phone()}, or message here anytime.",
                [Option("info", "Timings & location"), TALK],
            )
        self._consent("granted" if value == "yes" else "replies_only")
        for patient in self.patients:  # known by their phone number only: this is their WhatsApp too
            patient.whatsapp_number = patient.whatsapp_number or f"+{self.chat.number}"
        if len(first.split()) > 2:
            return self.route(first)  # what they wanted before we asked
        if not self.patients:
            self.start_booking()
        elif not self.patient:
            self.ask_who()
        else:
            self.menu(f"Hi {self.name}, welcome to {self.line.clinic.name}! ")  # C1.8

    def need_patient(self, then: str) -> None:
        """Carries on with `then` (book or menu) once we know who this is for."""
        if self.patient:
            return self._carry_on(then)
        self.ask_who(then) if self.patients else self.ask_name(then)

    def _carry_on(self, then: str) -> None:
        self.state.pop("then", None)
        self.book() if then == "book" else self.menu()

    def ask_who(self, then: str = "menu") -> None:  # C1.9
        self.state.update(then=then, step=None)
        people = [Option(f"who:{p.id}", p.full_name[:24]) for p in self.patients[:9]]
        self.say("Who is this for?", [*people, Option("who:new", "Add a new patient")])

    def on_who(self, value: str) -> None:
        then = self.state.get("then", "menu")
        if value == "new":
            return self.ask_name(then)
        self.chat.patient_id = value if value in self.patient_ids else None
        self.need_patient(then)

    def on_switch(self, _: str) -> None:
        self.ask_who()

    def ask_name(self, then: str) -> None:  # C1.2
        self.state.update(step="name", then=then, reg={})
        self.say("Great! What's the patient's full name?")

    def answer_name(self, text: str) -> None:
        name = " ".join(text.split())
        ok = 2 <= len(name) <= 80 and len(name.split()) <= 5 and all(c.isalpha() or c in " .'-" or ord(c) > 127 for c in name)
        if ok and not NOT_A_NAME.search(name):
            return self._answered("name", name.title() if name.islower() else name, self.ask_age)
        if self.state.get("name_missed"):
            return self.hand_over(asked=True)
        self.state["name_missed"] = True
        self.say("Please type just the patient's full name, for example Priya Sharma.")

    def ask_age(self) -> None:  # C1.3
        self.state["step"] = "age"
        thanks = "" if self.state.get("fix") else f"Thanks, {first_name(self.state['reg']['name'])}. "
        self.say(f"{thanks}How old is the patient?")

    def answer_age(self, text: str) -> None:
        found = re.fullmatch(r"\D*(\d{1,3})\D*", text)
        if not found or not 1 <= int(found[1]) <= 120:
            return self.say("Please send the age as a number, for example 34.")
        self._answered("age", int(found[1]), self.ask_sex)

    def ask_sex(self) -> None:  # C1.4
        self.state["step"] = "sex"
        self.say("What's the patient's gender?", [Option(f"sex:{key}", title) for key, (title, _) in SEXES.items()])

    def answer_sex(self, text: str) -> None:
        word = _plain(text)
        self.on_sex({"m": "male", "man": "male", "boy": "male", "f": "female", "woman": "female", "girl": "female"}.get(word, word))

    def on_sex(self, value: str) -> None:
        if self._still_asking("sex"):
            self._answered("sex", value, self.ask_email) if value in SEXES else self.ask_sex()

    def ask_email(self) -> None:  # C1.5
        self.state["step"] = "email"
        self.say("What's your email address? We'll use it only for appointment details.", SKIP_EMAIL)

    def answer_email(self, text: str) -> None:
        email = text.strip().strip(".")
        if len(email) > 320 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", email):
            return self.say("That doesn't look like an email address. Please check it, or tap Skip.", SKIP_EMAIL)
        self._answered("email", email, self.check_details)

    def on_no_email(self, _: str) -> None:
        if self._still_asking("email"):
            self._answered("email", None, self.check_details)

    def _still_asking(self, step: str) -> bool:
        """False, after saying so, for a button left over from an earlier question."""
        if self.state.get("step") == step:
            return True
        self.menu("That question is closed now. ")
        return False

    def _answered(self, field: str, value, ask_next: Callable[[], None]) -> None:
        self.state["step"] = None
        fixing = self.state.pop("fix", None)
        if fixing == "patient":
            return self._correct(field, value)
        self.state["reg"] = {**self.state["reg"], field: value}
        self.check_details() if fixing else ask_next()

    def check_details(self) -> None:  # C1.7
        reg = self.state["reg"]
        self.state["step"] = "check"
        self.say(
            f"Here's what you've told us:\nName: {reg['name']}\nAge: {reg['age']}\nGender: {SEXES[reg['sex']][0]}\nEmail: {reg['email'] or 'Not provided'}",
            [Option("details_ok", "Looks right"), Option("fix", "Fix something")],
        )

    def answer_check(self, text: str) -> None:
        self.on_details_ok() if re.match(r"(yes|ok|okay|correct|right|looks|fine)\b", text.lower()) else self.ask_fix()

    def on_details_ok(self, _: str = "") -> None:
        if not self._still_asking("check"):
            return
        reg, then = self.state.pop("reg"), self.state.get("then", "book")
        self.register(reg)
        self._carry_on(then)

    def register(self, reg: dict) -> None:
        patient = Patient(
            full_name=reg["name"], email=reg["email"], sex=SEXES[reg["sex"]][1], whatsapp_number=f"+{self.chat.number}", notes=self._age_note(reg["age"]),
        )
        self.db.add(patient)
        self.db.flush()
        audit(self.db, None, "patient.created", "patient", patient.id, f"{patient.full_name} registered on WhatsApp")
        self._patients, self.chat.patient_id = None, patient.id

    def _age_note(self, age: int) -> str:
        """The record holds a date of birth, which an age doesn't give."""
        return f"Age {age}, told on WhatsApp on {self.now.day} {self.now:%b %Y}."

    def ask_fix(self) -> None:  # C1.10
        self.state["step"] = "fix"
        self.say("Which detail needs fixing?", [Option(f"fix_field:{field}", title) for field, title in FIELDS.items()])

    def on_fix(self, _: str) -> None:
        if self._still_asking("check"):
            self.ask_fix()

    def answer_fix(self, text: str) -> None:
        field = next((f for f, title in FIELDS.items() if title.lower() in text.lower()), None)
        self.on_fix_field(field) if field else self.ask_fix()

    def on_fix_details(self, _: str) -> None:
        """On templates T1 and T2, to someone already registered."""
        self._appointment_of_notice()
        self.clear()
        self.ask_fix()

    def on_fix_field(self, field: str) -> None:
        registering = bool(self.state.get("reg"))
        if not registering and not self.patient:
            return self.need_patient("menu")
        self.state["fix"] = "registration" if registering else "patient"
        if field == "name":
            self.state["step"] = "name"
            return self.say("What's the patient's full name?")
        {"age": self.ask_age, "sex": self.ask_sex, "email": self.ask_email}[field]()

    def _correct(self, field: str, value) -> None:
        patient = self.patient
        if field == "age":
            patient.notes = "\n".join(filter(None, (patient.notes, self._age_note(value))))
        elif field == "sex":
            patient.sex = SEXES[value][1]
        else:
            setattr(patient, "full_name" if field == "name" else field, value)
        audit(self.db, None, "patient.updated", "patient", patient.id, f"{FIELDS[field]} corrected on WhatsApp")
        self.menu("Updated, thank you! ")

    # ---------- menu and clinic details ----------

    def menu(self, before: str = "") -> None:  # C1.11
        self.clear()
        options = [Option("book", "Book an appointment"), Option("appointments", "My appointments"), Option("info", "Timings & location"), TALK]
        if len(self.patients) > 1:
            options.append(Option("switch", "Switch patient"))
        self.say(f"{before}What would you like to do?", options)

    def on_menu(self, _: str) -> None:
        self.menu() if self.consented else self.ask_consent()

    def on_info(self, _: str = "") -> None:  # C11.5
        rows = [self.line.clinic.name, f"Open: {opening_hours(self.config)}", f"Address: {self.line.address()}", f"Phone: {self.line.phone()}"]
        if self.config.maps_url:
            rows.append(f"Directions: {self.config.maps_url}")
        self.say("\n".join(rows), [BACK, TALK])

    # ---------- the web form (links.py, form.py): everything at once instead of question by question ----------

    def offer_form(self, intro: str) -> bool:
        """False when they've had the link and typed instead: carry on here."""
        if self.state.get("step") == "form" or not bookable_doctors(self.db):
            return False
        draft = {k: v for k, v in self.draft.items() if v is not None}
        self.state["step"] = "form"
        url = form_link(self.line, self.chat, draft, self.patient.id if self.patient else None)
        self.say(f"{intro}\n\n👉 {url}\n\nThis link is just for you and works for 2 hours.", [Option("here", "Answer here instead")])
        return True

    def start_booking(self) -> None:
        full = len(self._upcoming()) + sum(not r.moves for r in self._requested()) >= MAX_UPCOMING
        # What the form asks first: it knows the details of whoever is registered on this number.
        if self.patient:
            ask = "Tell us what the visit is for"
        else:
            ask = "Choose who the visit is for" if self.patients else "Add your details"
        if full or not self.offer_form(
            f"{self.welcome_back()}Let's book your visit to {self.line.clinic.name}! 🗓️\n{ask} and pick a time that suits you. It takes about a minute."
        ):
            self.need_patient("book")

    def answer_form(self, text: str) -> None:
        self.menu() if _plain(text) in ("menu", "help", "main menu") else self.route(text)

    def on_here(self, _: str) -> None:
        self.state["step"] = None
        book = self.draft
        if book.get("move"):
            moving = self.appointment(book["move"])
            if not moving:
                return self.changed(self.db.get(Appointment, book["move"]))
            return self.book() if book.get("day") else self._nearest_times(moving, book.get("clinic_change", False))
        if book.get("near"):
            return self._ask_day(near=datetime.date.fromisoformat(book["near"]))
        self.need_patient("book")

    # ---------- booking (stage 2); also finds the new time when moving a visit (stage 5) ----------

    def book(self) -> None:
        """Asks for whatever is still missing, then to confirm."""
        self.state["step"] = None
        book, doctors = self.draft, bookable_doctors(self.db)
        if not doctors:
            return self.hand_over(asked=True)
        if not book.get("move") and len(self._upcoming()) + sum(not r.moves for r in self._requested()) >= MAX_UPCOMING:
            return self.hand_over(text="You already have several visits booked here, so I've passed this to our clinic team. They'll get back to you shortly.")
        if not book.get("reason"):
            return self._ask_reason()
        if not book.get("doctor") and len(doctors) > 1 and self.config.choose_doctor:
            return self._ask_doctor(doctors)
        if book.get("doctor") not in [d.id for d in doctors]:
            book["doctor"] = ANY_DOCTOR
        if not book.get("day"):
            return self._ask_day()
        if not book.get("start"):
            return self._ask_time()
        self._ask_confirm()

    def _ask_reason(self) -> None:  # C2.1
        kinds = [Option(f"why:{t.name}", t.name) for t in self.config.visit_types]
        self.state["step"] = "reason"
        self.say("What's the visit for?", [Option("why:Follow-up visit", "Follow-up visit"), *kinds, Option("why:other", "Other")])

    def on_why(self, value: str) -> None:
        if value == "other":
            self.state["step"] = "reason"
            return self.say("Please describe it in a few words.")
        self.draft["reason"] = value
        self.need_patient("book")

    def answer_reason(self, text: str) -> None:
        self.draft["reason"] = " ".join(text.split())[:200]
        self.need_patient("book")

    def _ask_doctor(self, doctors: List[Doctor]) -> None:  # C2.2
        rows = [Option(f"doctor:{d.id}", doctor_name(d)[:24], (d.specialty or "Doctor")[:72]) for d in doctors[:9]]
        self.say("Which doctor would you like to see?", [Option(f"doctor:{ANY_DOCTOR}", "First available", "Whoever is free soonest"), *rows])

    def on_doctor(self, value: str) -> None:
        self.draft["doctor"] = value
        self.need_patient("book")

    def _minutes(self) -> int:
        """A moved visit keeps its length."""
        moving = self.appointment(self.draft.get("move"))
        return int((moving.end_at - moving.start_at).total_seconds() // 60) if moving else self.line.clinic.default_slot_minutes

    def _slots(self, first: datetime.date, days: int = 1, doctor_id: Optional[str] = None) -> dict[datetime.date, List[Slot]]:
        wanted = doctor_id or self.draft.get("doctor", ANY_DOCTOR)
        doctors = [d for d in bookable_doctors(self.db) if wanted in (ANY_DOCTOR, d.id)]
        return free_slots(self.db, self.config, self._minutes(), self.now, doctors, first, days, step=self.line.clinic.default_slot_minutes)

    def _ask_day(self, before: str = "", near: Optional[datetime.date] = None) -> None:  # C2.3
        found = self._slots(self.now.date(), LOOK_AHEAD_DAYS)
        days = sorted(sorted(found, key=lambda d: abs((d - near).days))[:7]) if near else list(found)[:7]
        if not days:
            return self.hand_over(text="I couldn't find a free time in the coming weeks, so I've passed this to our clinic team. They'll get back to you shortly.")
        self.say(f"{before}Which day suits you?", [
            Option(f"day:{d.isoformat()}", day_short(d), f"{len(found[d])} time{'s' if len(found[d]) > 1 else ''} free") for d in days
        ])

    def on_day(self, value: str) -> None:
        self.draft.update(day=value, part=None, start=None, time=None)
        self.need_patient("book")

    def on_another_day(self, _: str = "") -> None:
        self.on_day("")

    def _ask_time(self, offset: int = 0, before: str = "") -> None:  # C2.4, C2.5
        book = self.draft
        chosen = datetime.date.fromisoformat(book["day"])
        slots = self._slots(chosen).get(chosen, [])
        if not slots:
            book.update(day=None, part=None, time=None)
            return self._ask_day(f"{before}There are no free times on {day(chosen)}. ")
        wanted = book.pop("time", None)
        if wanted:
            exact = next((s for s in slots if f"{s.start:%H:%M}" == wanted), None)
            if exact:
                book.update(start=exact.start.isoformat(), with_doctor=exact.doctor_id)
                return self._ask_confirm()
            before = f"{clock(datetime.time.fromisoformat(wanted))} isn't free. "
        parts = sorted({session_of(self.config, s.start) for s in slots})
        if book.get("part") is None and len(parts) > 1:
            sessions = [(p, self.config.sessions[p]) for p in parts]
            hours = " or ".join(
                f"{s.label.lower()} ({clock(datetime.time.fromisoformat(s.start))} to {clock(datetime.time.fromisoformat(s.end))})" for _, s in sessions
            )
            return self.say(f"{before}On {day(chosen)}, {hours}?", [*(Option(f"part:{p}", s.label) for p, s in sessions), Option("another_day", "Another day")])
        here = [s for s in slots if session_of(self.config, s.start) == book.get("part")] or slots
        page = here[offset:]
        more = [Option(f"more:{offset + 8}", "More times")] if len(page) > 9 else []
        rows = [self._slot_option(s, clock(s.start)) for s in (page[:8] if more else page)]
        self.say(f"{before}Here are the free times on {day(chosen)}:", [*rows, *more, Option("another_day", "Another day")])

    @staticmethod
    def _slot_option(slot: Slot, title: str) -> Option:
        return Option(f"slot:{slot.start.isoformat()}|{slot.doctor_id}", title)

    def on_part(self, value: str) -> None:
        if self.draft.get("day") and self.patient:
            self.draft["part"] = int(value)
            return self._ask_time()
        self.on_another_day()

    def on_more(self, value: str) -> None:
        self._ask_time(offset=int(value)) if self.draft.get("day") and self.patient else self.on_another_day()

    def on_slot(self, value: str) -> None:
        start, _, doctor_id = value.partition("|")
        self.draft.update(start=start, day=start[:10], with_doctor=doctor_id)
        self.need_patient("book")

    def _ask_confirm(self) -> None:  # C2.6, C5.5
        book = self.draft
        start, doctor = datetime.datetime.fromisoformat(book["start"]), self.db.get(Doctor, book["with_doctor"])
        if book.get("move"):
            moving = self.appointment(book["move"])
            if not moving:
                return self.changed(self.db.get(Appointment, book["move"]))
            return self.say(
                f"Ask the clinic to move your appointment from {when(moving.start_at)} to {when(start)}?",
                [Option("move_yes", "Yes, move it"), Option("move_no", "Keep original"), Option("another_day", "Another day")],
            )
        self.say(
            f"Please confirm:\n{self._title(book['reason'])} with {doctor_name(doctor)}\n{when(start)}\nPatient: {self.patient.full_name}",
            [Option("book_yes", "Confirm"), Option("another_day", "Change")],
        )

    def _title(self, reason: Optional[str]) -> str:
        called = visit_called(reason, self.config)
        return called[:1].upper() + called[1:]

    def _claim_slot(self) -> Optional[tuple[datetime.datetime, Doctor]]:
        """The chosen time, if it's still free. Locks the doctor until this conversation is saved,
        so two patients can't both get it."""
        book = self.draft
        start = datetime.datetime.fromisoformat(book["start"])
        doctor = self.db.scalar(select(Doctor).where(Doctor.id == book["with_doctor"], Doctor.is_active).with_for_update(of=Doctor))
        if doctor and any(s.start == start for s in self._slots(start.date(), doctor_id=doctor.id).get(start.date(), [])):
            return start, doctor
        book["start"] = None
        self._ask_time(before="Sorry, that time was just taken. ")  # C2.8
        return None

    def on_book(self, _: str) -> None:
        self._appointment_of_notice()
        self.state = {"book": {}}
        self.start_booking()

    def on_book_yes(self, _: str) -> None:
        book = self.draft
        if not book.get("start") or not book.get("reason") or book.get("move") or not self.patient:
            return self.menu("That booking is closed now. ")
        claimed = self._claim_slot()
        if not claimed:
            return
        self.send_request(book["reason"], *claimed)

    def send_request(self, reason: str, start: datetime.datetime, doctor: Doctor) -> None:
        # A request for the clinic to approve (Requests on the Schedule). It holds the time (slots.free_slots).
        # Approving sends the booking confirmation (T3); declining tells the patient (notices.declined).
        appointment = booking.book(self.db, self.patient, doctor, start, None, reason=reason, source="whatsapp", requested=True)
        self.clear()
        place = ", ".join(filter(None, (self.line.clinic.name, self.config.address)))
        self.say(  # C2.7
            f"Thanks, {self.name}! We've sent your request to the clinic:\n{self._title(appointment.reason)} with {doctor_name(doctor)}\n"
            f"{when(start)}\n{place}\n\nWe'll confirm it here soon.",
            appointment=appointment,
        )

    def _tell_others(self, appointment: Appointment, notify: Callable, *args) -> None:
        """The doctor, the calendar and the patient's email. The patient has it on WhatsApp already."""
        appointment_id = appointment.id
        self.after.append(lambda: notify(appointment_id, *args, patient_whatsapp=False))

    # ---------- their appointments (stage 5) ----------

    def _upcoming(self) -> List[Appointment]:
        """Of everyone on this number."""
        return list(self.db.scalars(select(Appointment).where(
            Appointment.patient_id.in_(self.patient_ids), Appointment.start_at > self.now, Appointment.status.in_(ACTIVE_APPOINTMENT_STATUSES),
        ).order_by(Appointment.start_at)).unique())

    def _requested(self) -> List[Appointment]:
        """Of everyone on this number: bookings still waiting for the clinic to approve."""
        return list(self.db.scalars(select(Appointment).where(
            Appointment.patient_id.in_(self.patient_ids), Appointment.start_at > self.now, Appointment.status == "requested",
        ).order_by(Appointment.start_at)).unique())

    def _waiting_note(self) -> str:
        """One line per pending request, for the list of their appointments."""
        several = len(self.patients) > 1
        return "".join(
            f"Waiting for the clinic to confirm{' your new time' if a.moves else ''}: {f'{first_name(a.patient.full_name)}, ' if several else ''}"
            f"{self._title(a.reason)} with {doctor_name(a.doctor)}, {when(a.start_at)}\n"
            for a in self._requested()
        )

    def appointment(self, appointment_id: Optional[str]) -> Optional[Appointment]:
        """Only if it's this number's, still on and still to come."""
        return next((a for a in self._upcoming() if a.id == appointment_id), None) if appointment_id else None

    def on_appointments(self, _: str) -> None:
        self.my_appointments()

    def my_appointments(self, action: str = "visit") -> None:  # C5.1
        """action: what choosing one does (visit, move or cancel_visit)."""
        upcoming, waiting = self._upcoming(), self._waiting_note()
        if not upcoming:
            self.clear()
            if waiting:  # C5.7
                return self.say(f"{waiting}\nWe'll message you here once it's confirmed.", [Option("book", "Book an appointment"), TALK, BACK])
            return self.say("You don't have any upcoming appointments.", [Option("book", "Book an appointment"), BACK])
        if len(upcoming) == 1 and not (waiting and action == "visit"):
            return getattr(self, f"on_{action}")(upcoming[0].id)
        several = len(self.patients) > 1
        heading = f"{waiting}\nYour booked appointments:" if waiting else "Your upcoming appointments:"
        self.say(heading if action == "visit" else "Which appointment?", [
            Option(
                f"{action}:{a.id}", f"{day_short(a.start_at)}, {clock(a.start_at)}",
                f"{f'{first_name(a.patient.full_name)}: ' if several else ''}{self._title(a.reason)}, {doctor_name(a.doctor)}",
            )
            for a in upcoming[:10]
        ])

    def _with_appointment(self, appointment_id: str, then: Callable[[Appointment], None]) -> None:
        found = self.appointment(appointment_id)
        then(found) if found else self.changed(self.db.get(Appointment, appointment_id))

    def on_visit(self, value: str) -> None:
        self._with_appointment(value, self.show)

    def on_move(self, value: str) -> None:
        self._with_appointment(value, self.ask_move)

    def on_cancel_visit(self, value: str) -> None:
        self._with_appointment(value, self.ask_cancel)

    def show(self, a: Appointment) -> None:  # C5.2
        who = f"\nPatient: {a.patient.full_name}" if len(self.patients) > 1 else ""
        self.say(
            f"{self._title(a.reason)} with {doctor_name(a.doctor)}\n{when(a.start_at)}{who}",
            [Option(f"move:{a.id}", "Reschedule"), Option(f"cancel_visit:{a.id}", "Cancel"), BACK],
        )

    def changed(self, a: Optional[Appointment]) -> None:  # C11.6
        self.clear()
        if not a or a.patient_id not in self.patient_ids:
            state = ""
        elif self.appointment(a.id):
            state = f" It's now {when(a.start_at)}."
        elif (a.cancel_reason or "").startswith(booking.MOVED):
            state = " It's been moved."
        else:
            state = " It's cancelled." if a.status == "cancelled" else " It's over now."
        self.say(f"That appointment has changed.{state}", [Option("appointments", "My appointments"), BACK])

    def _appointment_of_notice(self) -> Optional[Appointment]:
        """The appointment the tapped message was about. The chat is about its patient from here on."""
        a = self.source and self.source.appointment_id and self.db.get(Appointment, self.source.appointment_id)
        if not a or a.patient_id not in self.patient_ids:
            return None
        self.chat.patient_id = a.patient_id
        return a

    def _on_notice(self, then: Callable[[Appointment], None]) -> None:
        """For template buttons: does `then`, unless the visit was moved or cancelled since."""
        self.state.pop("book", None)
        a = self._appointment_of_notice()
        if not a:
            return self.my_appointments()
        told = (self.source.dedupe_key or "").split(":", 2)[2:]  # the time the notice was about
        if self.appointment(a.id) and (not told or told[0] == a.start_at.isoformat()):
            return then(a)
        self.changed(a)

    def _too_close(self, a: Appointment) -> bool:  # C5.3
        if a.start_at - self.now >= TOO_CLOSE:
            return False
        self._wait_for_clinic()
        self.say(f"Your appointment is very soon, so please call us on {self.line.phone()} to change it.")
        return True

    def on_reschedule(self, _: str) -> None:
        self._on_notice(self.ask_move)

    def on_pick_new_time(self, _: str) -> None:
        self._on_notice(lambda a: self.ask_move(a, clinic_change=True))

    def ask_move(self, a: Appointment, clinic_change: bool = False) -> None:  # C5.4, C6.1
        if not clinic_change and self._too_close(a):
            return
        self.chat.patient_id = a.patient_id
        wishes = {k: v for k, v in self.draft.items() if k in ("day", "time", "part") and v is not None}
        self.state["book"] = {
            "move": a.id, "reason": a.reason or "Follow-up visit", "doctor": a.doctor_id if a.doctor and a.doctor.is_active else ANY_DOCTOR, **wishes
        }
        if clinic_change:
            self.draft["clinic_change"] = True
        sorry = "Thank you for understanding, and sorry again for the change. " if clinic_change else ""
        if self.offer_form(
            f"{sorry}Let's find you a new time. 🗓️\nYour visit is on {when(a.start_at)} for now. Pick what suits you better:"
        ):
            return
        self.book() if wishes.get("day") else self._nearest_times(a, clinic_change)

    def _nearest_times(self, a: Appointment, clinic_change: bool) -> None:
        # When the clinic asked, the doctor can't make that day: start from the next one.
        first = a.start_at.date() + datetime.timedelta(days=1) if clinic_change else self.now.date()
        slots = [s for of_day in self._slots(first, LOOK_AHEAD_DAYS).values() for s in of_day]
        nearest = sorted(sorted(slots, key=lambda s: abs(s.start - a.start_at))[:3])
        if not nearest:
            return self._ask_day()
        before = "Thank you for understanding, and sorry again for the change. " if clinic_change else ""
        self.say(f"{before}Here are the nearest free times:", [
            *(self._slot_option(s, f"{day_short(s.start)}, {clock(s.start)}") for s in nearest), Option("another_day", "Pick another day"),
        ])

    def on_move_yes(self, _: str) -> None:
        a = self.appointment(self.draft.get("move"))
        if not a or not self.draft.get("start"):
            return self.menu("That change is closed now. ")
        start = datetime.datetime.fromisoformat(self.draft["start"])
        doctor = None
        if not any(r.start_at == start for r in booking.move_requests(self.db, a)):
            claimed = self._claim_slot()
            if not claimed:
                return
            doctor = claimed[1]
        self.send_move(a, start, doctor)

    def send_move(self, a: Appointment, start: datetime.datetime, doctor: Optional[Doctor]) -> None:
        # Asking for the same time again: their own request is what holds it.
        request = next((r for r in booking.move_requests(self.db, a) if r.start_at == start), None)
        if not request:
            # A request, like a new booking (Requests on the Schedule). Approving moves the visit.
            request = booking.request_move(self.db, a, doctor, start)
        self.clear()
        # If the clinic asked for the change, the old time isn't one to promise.
        stays = "" if notices.NEW_TIME_KEY in (a.notification_results or {}) else f"Until then, it stays on {when(a.start_at)}.\n\n"
        self.say(  # C5.6
            f"Thanks, {self.name}! We've asked the clinic to move your appointment to {when(start)}.\n{stays}We'll confirm it here soon.",
            appointment=request,
        )

    def on_move_no(self, _: str) -> None:
        a = self.appointment(self.draft.get("move"))
        self.clear()
        self.say(f"No change made. See you {when_from(a.start_at, self.now)}!" if a else "No change made.", [BACK])

    def on_cancel(self, _: str) -> None:
        self._on_notice(self.ask_cancel)

    def ask_cancel(self, a: Appointment) -> None:  # C5.7
        self.state.pop("book", None)
        if not self._too_close(a):
            self.say(f"Cancel your {visit_called(a.reason, self.config)} on {when(a.start_at)}?", [
                Option(f"cancel_yes:{a.id}", "Yes, cancel"), Option("keep", "No, keep it"), Option(f"move:{a.id}", "Reschedule instead"),
            ])

    def on_keep(self, _: str) -> None:
        self.clear()
        self.say("Great, your appointment stays as it is. See you then!", [BACK])

    def _cancel(self, a: Appointment, reason: str) -> None:
        booking.set_status(self.db, a, "cancelled", None, reason)
        self.clear()
        self._tell_others(a, booking.notify_change, "cancelled")

    def on_cancel_yes(self, value: str) -> None:  # C5.8
        def cancel(a: Appointment) -> None:
            self._cancel(a, "Cancelled by the patient on WhatsApp")
            self.say("Your appointment is cancelled. Could you tell us why? This helps us improve.", [
                Option(f"why_cancelled:{a.id}|{reason}", reason) for reason in ("Feeling better", "Schedule clash", "Booked elsewhere", "Other", "Skip")
            ])
        self._with_appointment(value, cancel)

    def on_why_cancelled(self, value: str) -> None:  # C5.9
        appointment_id, _, reason = value.partition("|")
        a = self.db.get(Appointment, appointment_id)
        if a and a.status == "cancelled" and a.patient_id in self.patient_ids and reason != "Skip":
            a.cancel_reason = f"Cancelled by the patient on WhatsApp: {reason}"
        self.say("Thank you. We hope to see you soon, so just tap below whenever you'd like to book again.", [Option("book", "Book again")])

    def on_cancel_after_clinic_change(self, _: str) -> None:  # C6.2
        def cancel(a: Appointment) -> None:
            self._cancel(a, "Cancelled by the patient after the clinic's change")
            self.say("Your appointment is cancelled. We're sorry for the inconvenience. Tap below whenever you'd like to book again.", [Option("book", "Book again")])
        self._on_notice(cancel)

    # ---------- before, during and after the visit (stages 3, 4, 7, 8) ----------

    def on_confirm(self, _: str) -> None:
        self._on_notice(self.confirm)

    def confirm(self, a: Appointment) -> None:  # C4.1
        if a.status == "scheduled":
            booking.set_status(self.db, a, "confirmed", None, "By the patient on WhatsApp")
        # For the bell. Kept apart from the status: a request the clinic accepted is confirmed already.
        said = f"{a.patient.full_name} is coming on {a.start_at:%Y-%m-%d %H:%M}"
        told = select(AuditEvent.id).where(
            AuditEvent.action == "appointment.patient_confirmed", AuditEvent.entity_id == a.id, AuditEvent.summary == said,
        )
        if not self.db.scalar(told.limit(1)):
            audit(self.db, None, "appointment.patient_confirmed", "appointment", a.id, said)
        self.say(f"Wonderful, thank you {first_name(a.patient.full_name)}! We'll see you {when_from(a.start_at, self.now)}. 😊")

    def _visits_today(self) -> List[Appointment]:
        """With any that started in the last hour: that's when people say they're late."""
        tomorrow = datetime.datetime.combine(self.now.date() + datetime.timedelta(days=1), datetime.time.min)
        return list(self.db.scalars(select(Appointment).where(
            Appointment.patient_id.in_(self.patient_ids), Appointment.status.in_(("scheduled", "confirmed")),
            Appointment.start_at > self.now - datetime.timedelta(hours=1), Appointment.start_at < tomorrow,
        ).order_by(Appointment.start_at)).unique())

    def on_running_late(self, _: str = "") -> None:  # C4.2
        today = self._visits_today()
        if not today:
            return self.my_appointments()
        self.say("Thanks for letting us know. About how late will you be?", [
            Option(f"late:{today[0].id}|{minutes}", f"{minutes} minutes") for minutes in ("10", "20", "30+")
        ])

    def on_late(self, value: str) -> None:  # C4.3
        appointment_id, _, minutes = value.partition("|")
        a = next((a for a in self._visits_today() if a.id == appointment_id), None)
        if not a:
            return self.my_appointments()
        note = f"Running about {minutes} minutes late (WhatsApp, {clock(self.now)})"
        a.notes = "\n".join(filter(None, (note, a.notes)))
        audit(self.db, None, "appointment.running_late", "appointment", a.id, f"{a.patient.full_name}, about {minutes} minutes")
        self.say("No worries, we've let the clinic know. Take care on the way, see you soon!")

    def preparation(self, a: Appointment) -> bool:  # C3.1
        kind = visit_type_for(a.reason, self.config)
        if not kind or not kind.prep_steps:
            return False
        self.say(f"Here's how to prepare for your {visit_called(a.reason, self.config)} on {day(a.start_at)}:\n\n{kind.prep_steps}")
        key = f"prep:{a.id}:{a.start_at.isoformat()}"  # the notice's own key, so it isn't sent as well
        used = self.db.scalar(select(WhatsAppMessage.id).where(WhatsAppMessage.dedupe_key == key))
        self.say(
            "Did you get everything?", [Option("prep_read", "Understood"), Option("ask_question", "I have a question")],
            appointment=a, dedupe_key=None if used else key,
        )
        return True

    def on_view_preparation(self, _: str) -> None:
        self._on_notice(lambda a: self.preparation(a) or self.hand_over())

    def on_prep_read(self, _: str) -> None:  # C3.2
        a = self._appointment_of_notice()
        if not a or not self.appointment(a.id):
            return self.say("Thank you!")
        audit(self.db, None, "appointment.preparation_read", "appointment", a.id, a.patient.full_name)
        self.say(f"Thank you! We'll see you on {when(a.start_at)}. 😊")

    def on_view_aftercare(self, _: str) -> None:  # C8.1
        a = self._appointment_of_notice()
        kind = a and visit_type_for(a.reason, self.config)
        if not kind or not kind.aftercare:
            return self.hand_over()
        self.say(f"Here's how to look after yourself after your {visit_called(a.reason, self.config)}:\n\n{kind.aftercare}")
        self.say("Did you get everything?", [Option("aftercare_read", "Got it"), Option("ask_question", "I have a question")], appointment=a)

    def on_aftercare_read(self, _: str) -> None:
        self.say("Thank you! Message us here if you need anything.")  # C8.2

    def on_all_good(self, _: str) -> None:
        self.say("So glad to hear that! Take care, and message us anytime.")  # C8.3

    def on_no_thanks(self, _: str) -> None:
        self.say("No problem. Message us anytime you'd like to book.")  # C7.1

    def on_got_it(self, _: str) -> None:
        self.menu("Thank you! ")

    # ---------- follow-ups (stage 9) ----------

    def _followup(self) -> Optional[tuple[Visit, datetime.date]]:
        """The visit that asked for it, and when it's due. The notice's key names the visit."""
        key = ((self.source and self.source.dedupe_key) or "").split(":")
        visit = self.db.get(Visit, key[1]) if key[0] == "followup" else None
        due = visit and (visit.next_visit_note or {}).get("date")
        if not visit or visit.patient_id not in self.patient_ids or not valid_iso_date(due):
            return None
        self.chat.patient_id = visit.patient_id
        return visit, datetime.date.fromisoformat(due)

    def on_book_followup(self, _: str) -> None:  # C9.1
        found = self._followup()
        if not found:
            return self.on_book("")
        visit, due = found
        self.state = {"book": {"reason": "Follow-up visit", "doctor": visit.doctor_id if visit.doctor and visit.doctor.is_active else ANY_DOCTOR}}
        self.draft["near"] = due.isoformat()
        asked = f"{doctor_name(visit.doctor)} would like to see you around {due.day} {due:%B}. "
        if not self.offer_form(f"{asked}🗓️\nPick a time that suits you:"):
            self._ask_day(asked, near=due)

    def on_followup_later(self, _: str) -> None:  # C9.2
        found = self._followup()
        if found:
            visit_id, count = found[0].id, int(self.source.dedupe_key.rsplit(":", 1)[1])
            self.after.append(lambda: notices.repeat_followup(visit_id, count + 1))
        self.say("Sure, we'll remind you again in 3 days.")

    def on_followup_not_needed(self, _: str) -> None:  # C9.3
        found = self._followup()
        if found:
            audit(self.db, None, "visit.followup_declined", "visit", found[0].id, f"{found[0].patient.full_name} said on WhatsApp it isn't needed")
        self.say(f"Noted. We've let {doctor_name(found[0].doctor) if found else 'the clinic'} know. Message us anytime if that changes.")

    # ---------- the clinic's team (stage 10) ----------

    def on_talk_to_clinic(self, _: str) -> None:
        self.hand_over()

    def on_ask_question(self, _: str) -> None:
        self._appointment_of_notice()
        self.hand_over()

    def on_view_reply(self, _: str) -> None:
        """Waiting replies go out before this, so there were none."""
        self.say("You've seen all our replies. Type your message here if there's anything else.")

    def hand_over(self, asked: bool = False, text: str = "") -> None:  # C10.1, C10.2
        """asked: they've already written their question."""
        self.clear()
        self.chat.mode = "staff"
        self._wait_for_clinic()
        if text:
            return self.say(text)
        if is_open(self.config, self.now):
            return self.say(
                "I've passed your message to our clinic team. Someone will get back to you here shortly." if asked
                else "Of course! I've passed this to our clinic team. Please type your question here and someone will get back to you shortly."
            )
        opens = next_opening(self.config, self.now)
        if not opens:
            reply = "We'll reply as soon as we can."
        elif (opens.date() - self.now.date()).days <= 1:
            reply = f"We'll reply after we open {when_from(opens, self.now)}."
        else:
            reply = f"We'll reply after we open on {when(opens)}."
        self.say(
            f"{'Thanks for your message.' if asked else 'Please type your question here.'} The clinic is closed right now. {reply}\n"
            f"If it's urgent, please call {self.line.phone()} or go to the nearest emergency department."
        )
