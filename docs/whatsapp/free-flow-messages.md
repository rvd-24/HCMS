# WhatsApp Conversation Messages

**Dr. Rajeev Dental Clinic** · Draft for review · 3 November 2026

## What this document is

These are the messages the clinic's WhatsApp sends **while a patient is chatting with it**: after they message the clinic, or after they tap a button on one of the clinic's messages. WhatsApp allows these to be sent freely for 24 hours after the patient's last message, so they don't need WhatsApp's approval. They still need yours.

Messages the clinic sends first (confirmations, reminders, changes) are in the companion document, **WhatsApp Message Templates**, numbered T1 to T15.

## What the app does differently

Built in December 2026 (`backend/prescript/messaging/chat.py`). The wording there is what patients get. Differences from this draft:

- Free times aren't held. The app checks again when the patient confirms, and offers other times if it was just taken.
- Preparation and aftercare instructions are sent as text, not as PDFs. Directions are a Google Maps link.
- The age a patient gives is saved in their notes, because the record holds a date of birth.
- The clinic moving a visit sends "Appointment booked" (T3) again with the new time.
- Photos and files from patients aren't shown in the app: the clinic sees that one arrived.

## How to read this document

- Each message has a number, such as **C1.3**, so you can refer to it in your comments.
- **{curly brackets}** are filled in for each patient, for example {first name} or {date and time}.
- **[Square brackets]** show buttons. Up to 3 buttons fit under a message.
- **Lists** open when the patient taps a "Choose" button and can hold up to 10 options.
- Button labels can be at most 20 characters, and list options at most 24 (with an optional second line of up to 72).
- **Next** says what happens after the patient answers.

## Stages

1. Registration
2. Booking
3. Before the procedure
4. Reminders
5. The patient changes or cancels
6. The clinic changes or cancels
7. Visit day
8. Aftercare
9. Follow-up visits
10. Talking to the clinic team
11. Always available (help, STOP)

---

## Stage 1: Registration

A patient starts the chat by scanning the QR code at reception, tapping the WhatsApp link on the website or visiting card, or simply messaging the clinic's number. Whatever they write first, the clinic replies with C1.1 (new number) or C1.8 / C1.9 (known number).

### New patient

**C1.1 · Welcome and consent**
*When:* a number the clinic doesn't know sends its first message.
> Welcome to Dr. Rajeev Dental Clinic! 👋\
> To book a visit, we'll save the details you share with us. We'll also send your appointment confirmations and reminders on this number. Your details stay with the clinic. Privacy policy: [link]\
> \
> Is that OK?

[Yes, continue] [Book, no reminders] [No thanks]

*Next:* **Yes, continue** → C1.2, with updates turned on. **Book, no reminders** → C1.2, but the clinic will only reply and never message first. **No thanks** → C1.12.

**C1.2 · Name**
> Great! What's the patient's full name?

*Next:* the patient types the name → C1.3. If the reply doesn't look like a name, C1.2 is asked once more. After a second miss, the chat goes to the clinic team (C10.1).

**C1.3 · Age**
> Thanks, {first name}. How old is the patient?

*Next:* a number from 1 to 120 → C1.4. Anything else gets "Please send the age as a number, for example 34."

**C1.4 · Gender**
> What's the patient's gender?

List: Male · Female · Other · Prefer not to say

*Next:* C1.5

**C1.5 · Email**
> What's your email address? We'll use it only for appointment details.

[Skip]

*Next:* an email address or Skip → C1.6. An invalid address gets "That doesn't look like an email address. Please check it, or tap Skip."

**C1.6 · Reason for visit**
> What would you like to see the doctor about?

List (*clinic to confirm the options*): Tooth pain · Check-up or cleaning · Braces or aligners · Filling or root canal · Tooth removal · Other

*Next:* C1.7. **Other** asks "Please describe it in a few words."

**C1.7 · Check details**
> Here's what you've told us:\
> Name: {full name}\
> Age: {age}\
> Gender: {gender}\
> Email: {email or "Not provided"}\
> Reason: {reason}

[Looks right] [Fix something]

*Next:* **Looks right** → the patient is registered and booking starts at C2.2. Their reason is already known, so C2.1 is skipped. **Fix something** → C1.10.

### Returning patient

**C1.8 · Known number, one patient**
> Welcome back, {first name}! 👋 What would you like to do?

With the main menu (C1.11). *When:* they greet us after more than 24 hours without writing. If they ask to book instead, "Welcome back,
{first name}! 👋" starts the form link message (C0.1). Their name is left out when several patients share the number.

If the clinic has no consent on record for this number (for example, a patient registered before WhatsApp was set up), C1.1 is shown first. Once they agree, they go straight to the menu without re-entering their details.

**C1.9 · Known number, several patients** (a family sharing one phone)
> Hi! Who is this for?

List: {each patient on this number} · Add a new patient

*Next:* a patient → main menu (C1.11) for that patient, or on with the booking. **Add a new patient** → C1.2 to register them.

### Correcting details

**C1.10 · Fix my details**
*When:* the patient taps "Fix something" (C1.7) or "Fix my details" (templates T1 and T2).
> Which detail needs fixing?

List: Name · Age · Gender · Email · Reason

*Next:* the matching question (C1.2 to C1.6), then "Updated, thank you!" and C1.7 again.

### Main menu and declining

**C1.11 · Main menu**
> What would you like to do?

List: Book an appointment · My appointments · Timings & location · Talk to the clinic · Switch patient *(only when several patients share this number)*

*Next:* **Book** → Stage 2. **My appointments** → C5.1. **Timings** → C11.5. **Talk to the clinic** → C10.1. **Switch patient** → C1.9.

**C1.12 · No thanks**
> No problem. We won't save your details or message you first. You can still call us on [clinic phone], or message here anytime.

[Timings & location] [Talk to the clinic]

---

## Stage 2: Booking

Booking in the chat sends a request: the clinic accepts or declines it from Requests on the Schedule (C2.7, C2.9).

**C2.1 · Reason for visit** (returning patients)
> What's the visit for?

List: Follow-up visit · plus the same options as C1.6

**C2.2 · Doctor** (*only if more than one doctor sees this kind of visit*)
> Which doctor would you like to see?

List: First available · {each doctor}

**C2.3 · Day**
> Which day suits you?

List: the next 7 days that have free times, for example "Thu 5 Nov", with "6 times free" on the second line

**C2.4 · Morning or evening**
> Morning (9 am to 1 pm) or evening (4 pm to 6 pm)?

[Morning] [Evening] [Another day]

*Only one session is shown if the other has no free times.*

**C2.5 · Time**
> Here are the free times on {day}:

List: up to 9 free times · Another day

*Next:* the chosen time is held for 10 minutes so no one else can take it → C2.6.

**C2.6 · Confirm booking**
> Please confirm:\
> {visit} with {doctor}\
> {day, date and time}\
> Patient: {full name}

[Confirm] [Change]

*Next:* **Confirm** → C2.7. **Change** → back to C2.3.

**C2.7 · Request sent**
> Thanks, {first name}! We've sent your request to the clinic:\
> {visit} with {doctor}\
> {day, date and time}\
> Dr. Rajeev Dental Clinic, [clinic address]\
> \
> We'll confirm it here soon.

The visit waits under Requests on the Schedule, and its time isn't offered to anyone else meanwhile. When the clinic
accepts it, the patient gets template T3 (Appointment booked), also if they chose "Book, no reminders". When the clinic
declines it, C2.9 follows.

**C2.9 · Request declined**
*When:* the clinic declines a request made in the chat, within 24 hours of the patient's last message. Later, the clinic's
general message template says the same.
> Sorry, {first name}, the clinic can't see you on {day, date and time} as you asked ({reason, if given}). Would you like to pick another time?

[Pick another time] [Talk to the clinic]

*Next:* **Pick another time** → Stage 2 again. **Talk to the clinic** → C10.1.

**C2.8 · Time no longer free**
*When:* the time was taken in the meantime. Times aren't held while a patient is choosing.
> Sorry, that time was just taken. Here are the other free times:

Then C2.5 again.

---

## Stage 3: Before the procedure

**C3.1 · Preparation steps**
*When:* the patient taps "View instructions" on T4, or right after booking a procedure less than 48 hours away.
> Here's how to prepare for your {procedure} on {date}:\
> {preparation steps written by the doctor for this procedure}

Then the PDF, if the clinic has uploaded one. Then a short last message with the buttons, so they sit at the bottom of the chat:
> Did you get everything?

[Understood] [I have a question]

*Next:* **Understood** → C3.2, and the dashboard shows "Preparation read". **I have a question** → C10.1.

**C3.2 · Acknowledged**
> Thank you! We'll see you on {day, date and time}. 😊

*Preparation steps are written once per procedure and are the same for every patient. They never mention anything about one patient's condition.*

---

## Stage 4: Reminders

**C4.1 · Confirmed**
*When:* the patient taps "I'll be there" on T3, T5 or T6.
> Wonderful, thank you {first name}! We'll see you {when}. 😊

**C4.2 · Running late**
*When:* the patient taps "Running late" on T7.
> Thanks for letting us know. About how late will you be?

[10 minutes] [20 minutes] [30+ minutes]

*Next:* C4.3, and the dashboard shows a late alert with the time.

**C4.3 · Late noted**
> No worries, we've let the clinic know. Take care on the way, see you soon!

---

## The web form

Wherever a booking or a new time starts (after consent, "Book an appointment", "Reschedule", a follow-up), the patient first
gets a link to fill everything in at once:

**C0.1 · Form link**
> Let's book your visit to {clinic}! 🗓️\
> Add your details and pick a time that suits you. It takes about a minute.\
> \
> 👉 {link}\
> \
> This link is just for you and works for 2 hours.

*To a patient we already know, the second line is:* Tell us what the visit is for and pick a time that suits you. It takes about a minute.
*When several patients share the number:* Choose who the visit is for and pick a time that suits you. It takes about a minute. The form
then lists them, with "Add a new patient" at the end.

*For a new time, the first lines are:* Let's find you a new time. 🗓️ Your visit is on {day, date and time} for now. Pick what suits you better:

*For a follow-up:* {doctor} would like to see you around {date}. 🗓️ Pick a time that suits you:

[Answer here instead]

Submitting it sends C2.7 (or C5.6) in the chat. **Answer here instead**, or typing instead of opening the link, carries on
with the questions below.

---

## Stage 5: The patient changes or cancels

The patient can start this in three ways: a Reschedule or Cancel button on any clinic message, "My appointments" in the menu, or typing something like "can I come tomorrow instead?"

**C5.1 · My appointments**
> Your upcoming appointments:

List: each upcoming visit, for example "Thu 5 Nov, 4:30 pm", with "Consultation, Dr. Rajeev Kumar" on the second line

*Next:* C5.2. If there's only one, C5.2 is shown directly.

Requests the clinic hasn't answered yet come first, one line each: "Waiting for the clinic to confirm: {visit} with
{doctor}, {day, date and time}". With nothing booked yet:

**C5.7 · Only requests waiting**
> Waiting for the clinic to confirm: {visit} with {doctor}, {day, date and time}\
> \
> We'll message you here once it's confirmed.

[Book an appointment] [Talk to the clinic] [Back to menu]

**C5.2 · One appointment**
> {visit} with {doctor}\
> {day, date and time}

[Reschedule] [Cancel] [Back to menu]

### Reschedule

**C5.3 · Too close to change**
*When:* the visit is less than 2 hours away.
> Your appointment is very soon, so please call us on [clinic phone] to change it.

The dashboard is alerted.

**C5.4 · New time**
> Here are the nearest free times:

List: the 3 nearest free times · Pick another day

*Next:* a time → C5.5. **Pick another day** → C2.3.

**C5.5 · Confirm the move**
> Ask the clinic to move your appointment from {old day and time} to {new day and time}?

[Yes, move it] [Keep original]

**C5.6 · Move requested**
> Thanks, {first name}! We've asked the clinic to move your appointment to {new day, date and time}.\
> Until then, it stays on {old day, date and time}.\
> \
> We'll confirm it here soon.

The request appears under Requests on the Schedule. The old visit stays booked until the clinic accepts, which cancels it and sends the confirmation (T3) for the new time. If the clinic asked for the change, the "Until then" line is left out.

**C5.11 · Move declined**
> Sorry, {first name}, the clinic can't see you on {new day, date and time} as you asked. Your appointment is still on {old day, date and time}. Would you like to pick another time?

[Pick another time] [Talk to the clinic]

### Cancel

**C5.7 · Confirm cancel**
> Cancel your {visit} on {day, date and time}?

[Yes, cancel] [No, keep it] [Reschedule instead]

**C5.8 · Reason (optional)**
> Could you tell us why? This helps us improve.

List: Feeling better · Schedule clash · Booked elsewhere · Other · Skip

**C5.9 · Cancelled**
> Your appointment is cancelled. We hope to see you soon, so just tap below whenever you'd like to book again.

[Book again]

---

## Stage 6: The clinic changes or cancels

**C6.1 · New time after a clinic change**
*When:* the patient taps "Pick a new time" on T8 or T9.
> Thank you for understanding, and sorry again for the change. Here are the nearest free times:

List: the 3 free times closest to the original · Pick another day

*Next:* C5.5 and C5.6, the same as a patient-initiated change.

**C6.2 · Cancelled after a clinic change**
*When:* the patient taps "Cancel appointment" on T8 or T9.
> Your appointment is cancelled. We're sorry for the inconvenience. Tap below whenever you'd like to book again.

[Book again]

---

## Stage 7: Visit day

**C7.1 · Missed appointment, no thanks**
*When:* the patient taps "No thanks" on T11.
> No problem. Message us anytime you'd like to book.

*"Book again" on T11 starts booking at C2.1.*

---

## Stage 8: Aftercare

**C8.1 · Care instructions**
*When:* the patient taps "Care instructions" on T12, or is already chatting with the clinic when the visit is completed.
> Here's how to look after yourself after your {procedure}:\
> {dos and don'ts written by the doctor for this procedure}

Then the PDF, if uploaded. Then a short last message with the buttons:
> Did you get everything?

[Got it] [I have a question]

*Next:* **Got it** → C8.2. **I have a question** → C10.1.

**C8.2 · Acknowledged**
> Thank you! Message us here if you need anything.

**C8.3 · Check-in, all good**
*When:* the patient taps "All good" on T13.
> So glad to hear that! Take care, and message us anytime.

---

## Stage 9: Follow-up visits

**C9.1 · Book the follow-up**
*When:* the patient taps "Book now" on T14.
> {doctor} would like to see you around {due date}. Here are the free days closest to it:

List: up to 7 days near the due date

*Next:* C2.4 onwards, as in normal booking.

**C9.2 · Remind me later**
> Sure, we'll remind you again in 3 days.

**C9.3 · Not needed**
> Noted. We've let {doctor} know. Message us anytime if that changes.

---

## Stage 10: Talking to the clinic team

**C10.1 · Passed to the clinic**
*When:* the patient taps "Talk to the clinic" or "I have a question", or the clinic's WhatsApp can't understand the patient twice in a row.
> Of course! I've passed this to our clinic team. Please type your question here and someone will get back to you shortly.

During clinic hours, staff reply from the dashboard. The automatic replies pause for this patient until staff hand the chat back.

**C10.2 · Outside clinic hours**
> Thanks for your message. The clinic is closed right now. We'll reply after we open at {next opening time}.\
> If it's urgent, please call [clinic phone] or go to the nearest emergency department.

**C10.3 · Reply from the clinic**
> {the staff member's reply, sent as written}

*Questions about a procedure or aftercare go to the doctor for that visit. Questions about bookings go to front desk. Both can see the chat.*

---

## Stage 11: Always available

**C11.1 · Didn't understand**
> Sorry, I didn't catch that. Here's what I can help with:

Then the main menu (C1.11). A second miss in a row goes to C10.1.

**C11.2 · Voice note, photo or file**
> I can only read typed messages and button taps for now. Please type your message, or choose from the menu.

**C11.3 · STOP**
> You won't get WhatsApp updates from us anymore. You can still message us here anytime. Send START to turn updates back on.

**C11.4 · START**
> Updates are back on. We'll send your confirmations and reminders here.

**C11.5 · Clinic timings and location**
> Dr. Rajeev Dental Clinic\
> Open: [days], 9 am to 1 pm and 4 pm to 6 pm\
> Address: [clinic address]\
> Phone: [clinic phone]

Followed by the location pin.

**C11.6 · Old button tapped**
*When:* the patient taps a button on an older message about an appointment that has since moved or been cancelled.
> That appointment has changed. It's now {new day and time / cancelled}.

[My appointments] [Back to menu]

---

## Values and decisions needed from the clinic

| Item | Used in | Answer |
|---|---|---|
| Privacy policy link | C1.1 | |
| Reasons for visit (list of up to 9) | C1.6, C2.1 | |
| Can patients choose their doctor, or always first available? | C2.2 | |
| Clinic open days | C11.5 | |
| Clinic phone and address | C1.12, C2.7, C5.3, C10.2, C11.5 | |
| Who can reply to clinical questions: doctor only, or front desk too? | C10.3 | |
| Should automatic replies resume after staff reply, or only when staff hand the chat back? | C10.1 | |
