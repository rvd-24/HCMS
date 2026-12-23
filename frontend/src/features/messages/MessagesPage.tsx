// WhatsApp conversations with patients. The assistant answers until someone here takes over;
// a patient who needs a person shows up as waiting.
import clsx from "clsx";
import { ArrowLeft, Bot, Check, CheckCheck, Clock, MessageCircle, SendHorizontal, TriangleAlert, UserRound } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Avatar, Badge, Button, Card, EmptyState, Notice, PageHeader, PageLoader, Segmented, Textarea } from "@/components/ui/primitives";
import { fmtDateTime, fmtRelativeDay, fmtTime } from "@/lib/format";
import { useChat, useChatActions, useChats, useMessagingSummary } from "@/lib/queries";
import type { Chat, ChatDetail, ChatMessage } from "@/lib/types";

const chatName = (c: Chat) => c.patient?.full_name ?? (c.patients.map((p) => p.full_name).join(", ") || c.profile_name || `+${c.number}`);

/* ---------- List ---------- */
function ChatRow({ c, active }: { c: Chat; active: boolean }) {
  return (
    <li>
      <Link
        to={`/messages/${c.id}`}
        aria-current={active ? "true" : undefined}
        className={clsx("flex items-center gap-3 rounded-[14px] px-3 py-2.5 transition-colors", active ? "bg-brand-50" : "hover:bg-sunk")}
      >
        <Avatar name={chatName(c)} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <strong className="min-w-0 flex-1 truncate font-semibold text-ink">{chatName(c)}</strong>
            {c.last_message_at && <span className="shrink-0 text-xs text-ink-faint">{shortTime(c.last_message_at)}</span>}
          </span>
          <span className="flex items-center gap-2">
            <span className={clsx("min-w-0 flex-1 truncate text-[13px]", c.unread ? "font-medium text-ink" : "text-ink-soft")}>{c.last_text?.replace(/\*/g, "")}</span>
            {c.waiting_since && <Badge tone="amber">Waiting</Badge>}
          </span>
        </span>
      </Link>
    </li>
  );
}

function shortTime(iso: string) {
  const day = fmtRelativeDay(iso);
  return day === "Today" ? fmtTime(iso) : day;
}

/* ---------- Conversation ---------- */
/** WhatsApp's own *bold*. */
function Body({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words">
      {text.split(/(\*[^*\n]+\*)/g).map((part, i) => (/^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : part))}
    </p>
  );
}

const DELIVERY: Partial<Record<ChatMessage["status"], { label: string; icon: typeof Check }>> = {
  queued: { label: "Goes out at 8 am", icon: Clock },
  held: { label: "Waiting for the patient to tap", icon: Clock },
  sending: { label: "Sending", icon: Clock },
  sent: { label: "Sent", icon: Check },
  delivered: { label: "Delivered", icon: CheckCheck },
  read: { label: "Read", icon: CheckCheck },
};

function Bubble({ m }: { m: ChatMessage }) {
  const theirs = m.sender === "patient";
  const who = { patient: null, bot: "Assistant", clinic: "Automatic message", staff: m.author ?? "Clinic" }[m.sender];
  const delivery = theirs ? undefined : DELIVERY[m.status];
  return (
    <li className={clsx("flex flex-col", theirs ? "items-start" : "items-end")}>
      <div
        className={clsx(
          "max-w-[min(85%,34rem)] rounded-[18px] px-3.5 py-2.5 text-[15px] leading-relaxed text-ink",
          theirs ? "rounded-bl-md bg-sunk ring-1 ring-inset ring-line" : m.sender === "staff" ? "rounded-br-md bg-info-bg" : "rounded-br-md bg-brand-50",
        )}
      >
        {who && <span className={clsx("mb-0.5 block text-xs font-semibold", m.sender === "staff" ? "text-info" : "text-brand-700")}>{who}</span>}
        <Body text={m.body} />
        {m.options.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Choices offered">
            {m.options.map((o, i) => (
              <li key={i} className="rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-ink-soft ring-1 ring-inset ring-line">
                {o}
              </li>
            ))}
          </ul>
        )}
      </div>
      <span className="mt-1 flex items-center gap-1 px-1 text-xs text-ink-faint">
        {fmtTime(m.created_at)}
        {delivery && (
          <>
            <delivery.icon className={clsx("ml-1 h-3.5 w-3.5", m.status === "read" && "text-info")} aria-hidden /> {delivery.label}
          </>
        )}
      </span>
      {m.status === "failed" && (
        <span className="flex max-w-[min(85%,34rem)] items-start gap-1 px-1 text-xs text-danger">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> Not delivered{m.error && `. ${m.error}`}
        </span>
      )}
    </li>
  );
}

function Reply({ chat, on }: { chat: ChatDetail; on: boolean }) {
  const { reply } = useChatActions(chat.id);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const name = chatName(chat);

  if (!on) return <Notice tone="slate">Patient messaging is off. Turn it on under <Link to="/clinic" className="font-semibold underline">Clinic Profile</Link> to reply.</Notice>;
  if (chat.consent === "stopped" && !chat.open) return <Notice tone="slate">{name} asked for no more messages. They can write to you again at any time.</Notice>;

  const send = () => {
    if (!text.trim() || reply.isPending) return;
    setError(null);
    reply.mutate(text, {
      onSuccess: ({ result }) => {
        if (result !== "sent" && result !== "held") return setError(result.replace(/^error: /, "").replace(/^skipped \((.*)\)$/, "Not sent: $1"));
        setText("");
        if (result === "held") toast.success(`We asked ${name} to tap to read your reply`);
      },
      onError: (e) => setError(e.message),
    });
  };
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {error && <Notice tone="red">{error}</Notice>}
      {!chat.open && (
        <p className="text-[13px] text-ink-soft">
          They haven’t written in the last 24 hours, so WhatsApp doesn’t allow a free reply. We’ll tell them you replied, and they get your message once they tap.
        </p>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          rows={2}
          aria-label={`Reply to ${name}`}
          maxLength={4000}
          placeholder={chat.mode === "bot" ? "Write a reply. The assistant stops answering this chat." : "Write a reply"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
        />
        <Button type="submit" icon={SendHorizontal} loading={reply.isPending} disabled={!text.trim()}>
          Send
        </Button>
      </div>
    </form>
  );
}

function Conversation({ id, on }: { id: string; on: boolean }) {
  const { data: chat, error } = useChat(id);
  const { read, setMode } = useChatActions(id);
  const list = useRef<HTMLDivElement>(null);
  const last = chat?.messages[chat.messages.length - 1]?.id;

  // New messages scroll into view, unless you're reading further up.
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last]);

  const unread = chat?.unread ?? 0;
  const markRead = read.mutate;
  useEffect(() => {
    if (unread) markRead();
  }, [unread, markRead]);

  if (error) return <div className="p-5"><Notice tone="red">{error.message}</Notice></div>;
  if (!chat) return <PageLoader />;

  const person = chat.patient ?? chat.patients[0];
  const others = chat.patients.filter((p) => p.id !== person?.id);
  const change = (mode: Chat["mode"], done: string) => setMode.mutate(mode, { onSuccess: () => toast.success(done), onError: (e) => toast.error(e.message) });
  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
        <Link to="/messages" aria-label="Back to all messages" className="grid h-10 w-10 place-items-center rounded-full text-ink-soft hover:bg-sunk lg:hidden">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-[1_1_220px]">
          <h2 className="truncate font-display text-lg font-semibold text-ink">
            {person ? (
              <Link to={`/patients/${person.id}`} className="hover:underline">
                {person.full_name}
              </Link>
            ) : (
              (chat.profile_name ?? `+${chat.number}`)
            )}
          </h2>
          <p className="truncate text-[13px] text-ink-soft">
            +{chat.number}
            {others.length > 0 && (
              <>
                {" · also "}
                {others.map((p, i) => (
                  <Fragment key={p.id}>
                    {i > 0 && ", "}
                    <Link to={`/patients/${p.id}`} className="font-medium hover:underline">
                      {p.full_name}
                    </Link>
                  </Fragment>
                ))}
              </>
            )}
          </p>
        </div>
        {chat.mode === "bot" ? (
          <>
            <Badge tone="green" dot={false}>
              <Bot className="h-3.5 w-3.5" /> Assistant answers
            </Badge>
            <Button size="sm" variant="secondary" loading={setMode.isPending} onClick={() => change("staff", "You’re answering this chat now")}>
              Take over
            </Button>
          </>
        ) : (
          <>
            <Badge tone={chat.waiting_since ? "amber" : "blue"} dot={false}>
              <UserRound className="h-3.5 w-3.5" /> {chat.waiting_since ? `Waiting since ${fmtDateTime(chat.waiting_since)}` : "Your team answers"}
            </Badge>
            <Button size="sm" variant="secondary" icon={Bot} loading={setMode.isPending} onClick={() => change("bot", "The assistant answers again")}>
              Back to assistant
            </Button>
          </>
        )}
      </header>
      <div
        ref={list}
        tabIndex={0}
        role="log"
        aria-label={`Conversation with ${chatName(chat)}`}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none sm:px-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <ol className="grid gap-3">
          {chat.messages.map((m, i) => {
            const day = fmtRelativeDay(m.created_at);
            const before = chat.messages[i - 1];
            return (
              <Fragment key={m.id}>
                {(!before || fmtRelativeDay(before.created_at) !== day) && <li className="py-1 text-center text-xs font-semibold text-ink-faint">{day}</li>}
                <Bubble m={m} />
              </Fragment>
            );
          })}
        </ol>
      </div>
      <div className="border-t border-line p-4">
        <Reply key={chat.id} chat={chat} on={on} />
      </div>
    </>
  );
}

/* ---------- Page ---------- */
export function MessagesPage() {
  const { id } = useParams();
  const { data: chats, error } = useChats();
  const { data: summary } = useMessagingSummary();
  const [show, setShow] = useState<"all" | "waiting">("all");
  const waiting = chats?.filter((c) => c.waiting_since) ?? [];
  const shown = show === "waiting" ? waiting : (chats ?? []);

  if (error) return <Notice tone="red">{error.message}</Notice>;
  if (!chats || !summary) return <PageLoader />;
  return (
    <>
      <div className={clsx(id && "hidden lg:block")}>
        <PageHeader title="Messages" subtitle="WhatsApp conversations with patients" />
      </div>
      {!chats.length ? (
        <Card>
          <EmptyState
            icon={MessageCircle}
            title={summary.on ? "No messages yet" : "Patient messaging is off"}
            description={summary.on ? "When a patient writes to the clinic’s WhatsApp number, the conversation shows up here." : "Turn it on to send reminders and let patients book on WhatsApp."}
            action={
              !summary.on && (
                <Link to="/clinic#messaging" className="font-semibold text-brand-700 hover:underline">
                  Open Clinic Profile
                </Link>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:h-[calc(100vh-196px)] lg:min-h-[480px] lg:grid-cols-[340px_minmax(0,1fr)]">
          <Card className={clsx("flex min-h-0 flex-col p-3", id && "hidden lg:flex")}>
            <div className="px-1 pb-3 pt-1">
              <Segmented
                label="Show"
                value={show}
                onChange={setShow}
                options={[
                  { value: "all", label: "All", count: chats.length },
                  { value: "waiting", label: "Waiting for you", count: waiting.length },
                ]}
              />
            </div>
            {shown.length ? (
              <ul className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-0.5 overflow-y-auto">
                {shown.map((c) => (
                  <ChatRow key={c.id} c={c} active={c.id === id} />
                ))}
              </ul>
            ) : (
              <p className="px-3 py-6 text-center text-sm text-ink-soft">Nobody is waiting for a reply.</p>
            )}
          </Card>
          <Card className={clsx("min-h-0 flex-col overflow-hidden", id ? "flex h-[calc(100vh-96px)] lg:h-auto" : "hidden lg:flex")}>
            {id ? <Conversation key={id} id={id} on={summary.on} /> : <EmptyState icon={MessageCircle} title="Pick a conversation" description="Choose a patient on the left to read and reply." />}
          </Card>
        </div>
      )}
    </>
  );
}
