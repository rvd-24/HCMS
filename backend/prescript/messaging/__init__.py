"""WhatsApp conversations with patients, through a clinic's own Twilio account.

    settings.py   what the clinic decides: hours, kinds of visit, days off, what the assistant may say
    line.py       the clinic's WhatsApp line: sends replies and approved templates, and records them
    notices.py    messages the clinic sends first (templates T1 to T15) and when each is due
    chat.py       the bot's conversation: registering, booking, moving, cancelling, handing over
    brain.py      the LLM that works out what a typed message asks for
    slots.py      free times
    worker.py     answers incoming messages and sends what falls due

Wording: docs/whatsapp/templates.md and docs/whatsapp/free-flow-messages.md.
"""
