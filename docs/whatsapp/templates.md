# WhatsApp Message Templates

**Dr. Rajeev Dental Clinic** · Draft for review · 3 November 2026

## What this document is

When the clinic messages a patient first, for example to confirm a booking, send a reminder or change a time, WhatsApp only allows a message that it has approved in advance. These are called **templates**. Each template below will be sent to WhatsApp (Meta) for approval before launch, so the wording needs your sign-off first. Once a template is approved, changing its wording means approving it again.

Messages that answer the patient, such as the list of free times shown after they tap "Reschedule", are not templates. Those are in the companion document, **WhatsApp Conversation Messages**.

## How to read each template

- **{{1}}, {{2}} …** are filled in separately for each patient. The table under each template shows what goes there, with an example.
- **[Text in square brackets]** needs a value from you, such as the clinic address.
- **\*Text between stars\*** shows in bold on WhatsApp.
- **Buttons** appear under the message. What happens after a tap is described in the conversation document.
- Every template has at most 3 buttons, so all of them show directly under the message, on phones and on computers.
- Button labels can be at most 20 characters.
- All buttons are reply buttons. The clinic phone number and the Google Maps link are written in the message text instead, where WhatsApp makes them tappable.

## Tone

Every message greets the patient by name, keeps the key detail (date, time) on its own line in bold, invites a tap rather than instructing, and signs off with the clinic's name. Buttons are written in the patient's voice where possible, such as "I'll be there" rather than "Confirm".

## Rules every template follows

- Sent only to patients who agreed to receive WhatsApp updates, either at the front desk or in the chat.
- No diagnoses, test results, prescriptions or medicine names. Only names, dates, times, the type of visit and general preparation or care steps.
- Not sent between 11 pm and 8 am. Anything due in those hours goes out at 8 am.
- A patient who replies STOP gets none of them until they reply START.
- All are submitted as "Utility" (service) messages. WhatsApp makes the final decision. Wording that sounds promotional (offers, discounts, general health tips) can be reclassified as marketing, which costs more and is limited.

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

## Summary

| # | Template | Sent when | Stage |
|---|---|---|---|
| T1 | Welcome with appointment | Front desk registers a new patient and books their first visit | 1 |
| T2 | Welcome, registration only | Front desk registers a new patient without booking a visit | 1 |
| T3 | Appointment booked | Front desk books a visit for a registered patient, or the doctor sets an exact follow-up date | 2, 9 |
| T4 | Preparation steps ready | 48 hours before a procedure that needs preparation | 3 |
| T5 | Appointment reminder | 24 hours before a visit that needs no preparation | 4 |
| T6 | Appointment reminder with preparation | 24 hours before a visit that needs preparation | 4 |
| T7 | See you today | 2 hours before the visit (8 am for visits before 10 am) | 4 |
| T8 | Appointment needs a new time | The doctor becomes unavailable for a booked visit | 6 |
| T9 | Still need a new time | 12 hours after T8 if the patient hasn't responded | 6 |
| T10 | Cancelled by the clinic | The clinic cancels a visit with no new time to offer | 6 |
| T11 | Missed appointment | The patient didn't arrive for their visit | 7 |
| T12 | Care instructions ready | Within 1 hour after the visit is marked complete | 8 |
| T13 | Aftercare check-in | 2 days after selected procedures | 8 |
| T14 | Follow-up due | 3 days before a follow-up the doctor asked for | 9 |
| T15 | Clinic has replied | The clinic answers a patient's question more than 24 hours after it was asked | 10 |

No templates are needed for Stage 5 (the patient changes or cancels) or Stage 11 (STOP and help). Those messages are always replies to the patient.

---

## Stage 1: Registration

### T1 · Welcome with appointment

**Sent when:** front desk registers a new patient at the clinic and books their first appointment.

> Hello {{1}},\
> \
> Welcome to Dr. Rajeev Dental Clinic! We're so glad to have you with us. 😊 You're all registered, and your first visit is booked.\
> \
> *Your appointment*\
> {{2}} with {{3}}\
> *{{4}}*\
> [clinic address]\
> \
> *Your details*\
> Name: {{5}}\
> Age: {{6}}\
> Gender: {{7}}\
> Email: {{8}}\
> \
> If anything doesn't look right, just tap below and we'll sort it out. We'll send you a friendly reminder before your visit. You can reply STOP anytime to turn off WhatsApp updates.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Type of visit | Consultation |
| {{3}} | Doctor | Dr. Rajeev Kumar |
| {{4}} | Date and time | Thursday 5 Nov at 4:30 pm |
| {{5}} | Full name | Priya Sharma |
| {{6}} | Age | 34 |
| {{7}} | Gender | Female |
| {{8}} | Email | priya@example.com |

| Button | What happens |
|---|---|
| Reschedule | The patient is shown other free times (Stage 5) |
| Cancel | The patient is asked to confirm the cancellation (Stage 5) |
| Fix my details | The patient picks which detail is wrong and types the correct one (Stage 1) |

**Notes:** there's no Confirm button, because the patient booked in person. The day-before reminder asks them to confirm. If the patient didn't give a detail (for example email), it shows as "Not provided". The reason for the visit is not included, because it can be medical.

### T2 · Welcome, registration only

**Sent when:** front desk registers a new patient but no visit is booked yet. *Only needed if the clinic registers patients without booking. Please confirm whether this happens.*

> Hello {{1}},\
> \
> Welcome to Dr. Rajeev Dental Clinic! We're so glad to have you with us. 😊 You're all registered.\
> \
> *Your details*\
> Name: {{2}}\
> Age: {{3}}\
> Gender: {{4}}\
> Email: {{5}}\
> \
> Whenever you'd like to visit, you can book right here on WhatsApp, and we'll remind you before each appointment. You can reply STOP anytime to turn off WhatsApp updates.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Full name | Priya Sharma |
| {{3}} | Age | 34 |
| {{4}} | Gender | Female |
| {{5}} | Email | priya@example.com |

| Button | What happens |
|---|---|
| Book appointment | Booking starts in the chat (Stage 2) |
| Fix my details | The patient corrects a detail (Stage 1) |
| Got it | A short thank-you and the main menu |

---

## Stage 2: Booking

### T3 · Appointment booked

**Sent when:** front desk books a visit for a patient who is already registered, or the doctor sets an exact date for a follow-up visit (Stage 9). Patients who book in the chat get a conversation message instead.

> Hello {{1}},\
> \
> You're all set! Your {{2}} with {{3}} is booked for:\
> \
> *{{4}}*\
> [clinic address]\
> \
> We'll send you a friendly reminder the day before. A quick tap below lets us know the time works for you.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Type of visit | follow-up visit |
| {{3}} | Doctor | Dr. Rajeev Kumar |
| {{4}} | Date and time | Thursday 5 Nov at 4:30 pm |

| Button | What happens |
|---|---|
| I'll be there | Marked confirmed, short thank-you |
| Reschedule | Other free times are shown (Stage 5) |
| Cancel | The patient is asked to confirm (Stage 5) |

---

## Stage 3: Before the procedure

### T4 · Preparation steps ready

**Sent when:** 48 hours before a procedure that has preparation steps, or when the doctor presses "Send now" on the dashboard. If the patient is already chatting with the clinic, the steps are sent directly and this template is skipped.

> Hello {{1}},\
> \
> Your {{2}} is coming up on *{{3}}*. To help everything go smoothly, there are a few simple things to do beforehand.\
> \
> Tap below to see the steps. It only takes a minute.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Procedure | root canal treatment |
| {{3}} | Date and time | Thursday 5 Nov at 4:30 pm |

| Button | What happens |
|---|---|
| View instructions | The preparation steps (text and PDF) are sent (Stage 3) |
| Talk to clinic | The chat is passed to the clinic team (Stage 10) |

---

## Stage 4: Reminders

### T5 · Appointment reminder

**Sent when:** 24 hours before a visit that needs no preparation. Not sent for visits booked less than 24 hours ahead.

> Hello {{1}},\
> \
> We're looking forward to seeing you for your {{2}} with {{3}}:\
> \
> *{{4}}*\
> \
> Just tap below to let us know you're coming.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Type of visit | consultation |
| {{3}} | Doctor | Dr. Rajeev Kumar |
| {{4}} | When | tomorrow at 4:30 pm |

| Button | What happens |
|---|---|
| I'll be there | Marked confirmed, short thank-you |
| Reschedule | Other free times are shown (Stage 5) |
| Cancel | The patient is asked to confirm (Stage 5) |

**Note:** if the patient doesn't tap anything within 6 hours, the dashboard marks the visit "unconfirmed" so staff can call. No second message is sent.

### T6 · Appointment reminder with preparation

**Sent when:** 24 hours before a visit that needs preparation, instead of T5. It carries a one-line summary of the preparation, so the patient sees the key step even if they never opened T4.

> Hello {{1}},\
> \
> We're looking forward to seeing you for your {{2}} with {{3}}:\
> \
> *{{4}}*\
> \
> A small reminder before you come: {{5}}\
> \
> Just tap below to let us know you're coming.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Procedure | root canal treatment |
| {{3}} | Doctor | Dr. Rajeev Kumar |
| {{4}} | When | tomorrow at 4:30 pm |
| {{5}} | Preparation in one line | Please have a light meal 2 hours before and bring any previous X-rays. |

| Button | What happens |
|---|---|
| I'll be there | Marked confirmed, short thank-you |
| Reschedule | Other free times are shown (Stage 5) |
| Cancel | The patient is asked to confirm (Stage 5) |

**Note on {{5}}:** WhatsApp doesn't allow line breaks inside a filled-in value, so this must be a single line of up to about 200 characters. For each procedure, the doctor writes a one-line summary alongside the full steps. The full steps (with the PDF) are still sent through T4.

### T7 · See you today

**Sent when:** 2 hours before the visit, or at 8 am for visits before 10 am.

> Hello {{1}},\
> \
> See you today at *{{2}}*! 😊\
> \
> 📍 Directions: [Google Maps link]\
> \
> If you're running a little late, just tap below and we'll let the doctor know.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Time | 4:30 pm |

| Button | What happens |
|---|---|
| Running late | The patient picks how late they'll be and the clinic is told (Stage 4) |

**Note:** the directions link opens Google Maps when tapped. Nothing is sent back to the clinic.

---

## Stage 6: The clinic changes or cancels

### T8 · Appointment needs a new time

**Sent when:** the doctor blocks time on the dashboard (leave, emergency) and presses "Notify patients" for the affected visits. Nothing is sent until someone presses that button.

> Hello {{1}},\
> \
> We're really sorry, but {{2}} won't be available for your appointment on *{{3}}*.\
> \
> We'd love to find you a new time that works. Just tap below to choose one, or call us on [clinic phone] if you'd prefer to talk.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Doctor | Dr. Rajeev Kumar |
| {{3}} | Original date and time | Thursday 5 Nov at 4:30 pm |

| Button | What happens |
|---|---|
| Pick a new time | The nearest free times are shown and held for 30 minutes (Stage 6) |
| Cancel appointment | The visit is cancelled and the patient is offered "Book again" |

**Note:** the phone number in the message is tappable and starts a call.

### T9 · Still need a new time

**Sent when:** 12 hours after T8, if the patient hasn't responded. Sent once only. After that, the patient appears on the dashboard's call list.

> Hello {{1}},\
> \
> Just checking in. We'd still love to find you a new time for your appointment that was on *{{2}}*.\
> \
> Tap below whenever you're ready, or call us on [clinic phone].\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Original date and time | Thursday 5 Nov at 4:30 pm |

Buttons are the same as T8.

### T10 · Cancelled by the clinic

**Sent when:** the clinic cancels a visit and has no new time to offer.

> Hello {{1}},\
> \
> We're very sorry, but we've had to cancel your appointment on *{{2}}*. We apologise for the inconvenience.\
> \
> Whenever you're ready, tap below and we'll find you a new time, or call us on [clinic phone].\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Date and time | Thursday 5 Nov at 4:30 pm |

| Button | What happens |
|---|---|
| Book a new time | Booking starts in the chat (Stage 2) |

---

## Stage 7: Visit day

### T11 · Missed appointment

**Sent when:** front desk marks the visit as a no-show.

> Hello {{1}},\
> \
> We missed you at your appointment today, and we hope everything is OK.\
> \
> Would you like to book another time? Just tap below.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |

| Button | What happens |
|---|---|
| Book again | Booking starts in the chat (Stage 2) |
| No thanks | A short acknowledgement. Nothing else is sent |

---

## Stage 8: Aftercare

### T12 · Care instructions ready

**Sent when:** within 1 hour after the doctor marks the visit complete and chooses aftercare instructions. If the patient is already chatting with the clinic, the instructions are sent directly and this template is skipped.

> Hello {{1}},\
> \
> Thank you for visiting us today! We've put together some care instructions for your {{2}} to help you recover comfortably.\
> \
> Tap below to read them.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Procedure | tooth extraction |

| Button | What happens |
|---|---|
| Care instructions | The dos and don'ts (text and PDF) are sent (Stage 8) |
| Talk to clinic | The chat is passed to the clinic team (Stage 10) |

### T13 · Aftercare check-in

**Sent when:** 2 days after procedures the clinic chooses. *Please list which procedures should get this.* It asks only whether the patient has questions, never about symptoms.

> Hello {{1}},\
> \
> We hope you're recovering well after your {{2}}. If you have any questions about your care, we're always happy to help.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Procedure | tooth extraction |

| Button | What happens |
|---|---|
| All good | A short reply. Nothing else is sent |
| I have a question | The chat is passed to the clinic team (Stage 10) |

---

## Stage 9: Follow-up visits

### T14 · Follow-up due

**Sent when:** the doctor asked for a follow-up "in N days or weeks" without a fixed date. Sent 3 days before the due date. If the patient taps "Remind me later", it is sent once more 3 days later. If the doctor set an exact date instead, the patient gets T3.

> Hello {{1}},\
> \
> It's almost time for your follow-up visit. {{2}} would like to see you again around *{{3}}*.\
> \
> Tap below to pick a time that suits you.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |
| {{2}} | Doctor | Dr. Rajeev Kumar |
| {{3}} | Due date | 20 November |

| Button | What happens |
|---|---|
| Book now | Free times around the due date are shown (Stage 9) |
| Remind me later | The same message is sent again in 3 days, then no more |
| Not needed | The follow-up is closed and the doctor sees a note |

---

## Stage 10: Talking to the clinic team

### T15 · Clinic has replied

**Sent when:** a doctor or front desk answers a patient's question more than 24 hours after the patient's last message. WhatsApp doesn't allow a direct reply after that, so this message lets the patient open it. Replies within 24 hours go directly and need no template.

> Hello {{1}},\
> \
> Thanks for your patience! The clinic team has replied to your message. Tap below to read it.\
> \
> — Dr. Rajeev Dental Clinic

| Variable | What goes there | Example |
|---|---|---|
| {{1}} | First name | Priya |

| Button | What happens |
|---|---|
| View reply | The clinic's reply is shown |

---

## Values needed from the clinic

| Item | Used in | Value |
|---|---|---|
| Clinic address (one line) | T1, T3 | |
| Google Maps link (full link, not shortened) | T7 | |
| Clinic phone number | T8, T9, T10 | |
| One-line preparation summary for each procedure | T6 | |
| Registration without booking: does it happen? | T2 | |
| Procedures that get the day-2 check-in | T13 | |
| Languages at launch (English only, or Hindi / Kannada too) | All | |
