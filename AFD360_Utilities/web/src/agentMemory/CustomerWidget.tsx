import { useEffect, useRef } from "react";
import { ArrowUp, Landmark, Loader2, MessageCirclePlus } from "lucide-react";
import type { ConfirmDecision } from "../chat/ApprovalCard";
import { Parts } from "../chat/MessageView";
import { BANK_NAME, stripLead } from "../../../shared/memoryDemo";
import type { Message, Part } from "../../../shared/types";

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const textOf = (m: Message) => m.parts.map((p) => (p.kind === "text" ? p.markdown : "")).join("");

// What the customer sees: this session's thread with the bank and the composer; Start conversation when none is live.
export function CustomerWidget({
  first,
  messages,
  draft,
  orgId,
  myDomain,
  onConfirm,
  onStart,
  starting,
  input,
  onInput,
  onSend,
  canSend,
  busy,
  error,
  notice,
  footnote,
}: {
  first: string;
  messages: Message[];
  draft: Part[] | null; // the agent's reply while it streams
  orgId: string;
  myDomain: string;
  onConfirm?: ConfirmDecision;
  onStart?: () => void; // set when no conversation is live
  starting: boolean;
  input: string;
  onInput: (text: string) => void;
  onSend: () => void;
  canSend: boolean;
  busy: boolean;
  error: string;
  notice: string;
  footnote: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, draft]);

  const empty = messages.length === 0 && !draft;
  return (
    <section aria-label={`What ${first} sees`} className="flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-surface shadow-[var(--shadow-widget)]">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <span aria-hidden className="grid size-[38px] shrink-0 place-items-center rounded-full bg-action text-action-ink">
          <Landmark size={18} />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{BANK_NAME}</p>
          <p className="text-xs text-ink-3">What {first} sees</p>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-5" aria-live="polite">
        {empty && (
          <div className="grid h-full place-items-center px-6 text-center">
            {onStart ? <StartButton onStart={onStart} starting={starting} first={first} /> : <p className="text-sm text-ink-2">Type as {first}.</p>}
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} message={m} orgId={orgId} myDomain={myDomain} onConfirm={onConfirm} />
        ))}
        {draft && (
          <div className="flex justify-start">
            <div className="max-w-[88%] rounded-[20px_20px_20px_6px] bg-tint wrap-anywhere px-4 py-3 text-[15px] leading-relaxed text-ink">
              {draft.length ? <Parts parts={draft} orgId={orgId} myDomain={myDomain} streaming /> : <Loader2 size={16} className="animate-spin text-ink-3" aria-label="Replying" />}
            </div>
          </div>
        )}
        {!empty && onStart && (
          <div className="grid place-items-center pt-3">
            <StartButton onStart={onStart} starting={starting} first={first} />
          </div>
        )}
        {!empty && <div ref={end} />}
      </div>

      <div className="space-y-2 px-4 pb-4">
        {error && <p role="alert" className="rounded-xl bg-err/10 px-3 py-2 text-sm text-err">{error}</p>}
        {notice && <p className="rounded-xl bg-tint px-3 py-2 text-sm text-ink-2">{notice}</p>}
        <div className="flex items-end gap-2 rounded-[22px] bg-ground py-1.5 pl-4 pr-1.5 focus-within:ring-2 focus-within:ring-action/40">
          <textarea
            value={input}
            onChange={(e) => onInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            rows={1}
            aria-label={`Message as ${first}`}
            placeholder={`Say something as ${first}`}
            className="max-h-32 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[15px] text-ink outline-none [field-sizing:content] placeholder:text-ink-3"
          />
          <button
            onClick={onSend}
            disabled={!canSend}
            aria-label="Send"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-action text-action-ink disabled:opacity-40"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={18} strokeWidth={2.5} />}
          </button>
        </div>
        <p className="px-1 text-xs text-ink-3">{footnote}</p>
      </div>
    </section>
  );
}

function StartButton({ onStart, starting, first }: { onStart: () => void; starting: boolean; first: string }) {
  return (
    <div className="space-y-2">
      <button
        onClick={onStart}
        disabled={starting}
        className="inline-flex items-center gap-2 rounded-full bg-action px-5 py-2.5 text-sm font-semibold text-action-ink shadow-card disabled:opacity-60"
      >
        {starting ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <MessageCirclePlus size={16} aria-hidden />}
        {starting ? "Starting" : "Start conversation"}
      </button>
      <p className="text-xs text-ink-3">The agent greets {first} first.</p>
    </div>
  );
}

// One message: the customer's words on the right, the bank's reply (and any approval card) on the left.
function Bubble({ message: m, orgId, myDomain, onConfirm }: { message: Message; orgId: string; myDomain: string; onConfirm?: ConfirmDecision }) {
  if (m.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[20px_20px_6px_20px] bg-action px-4 py-2.5 text-[15px] leading-relaxed text-action-ink">
          {stripLead(textOf(m))}
        </div>
        <time className="px-1 text-[11px] text-ink-3">{clock(m.createdAt)}</time>
      </div>
    );
  }
  if (m.role === "error") {
    return <p role="alert" className="rounded-xl bg-err/10 px-3 py-2 text-sm text-err">{textOf(m)}</p>;
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="max-w-[88%] rounded-[20px_20px_20px_6px] bg-tint wrap-anywhere px-4 py-3 text-[15px] leading-relaxed text-ink">
        <Parts parts={m.parts} orgId={orgId} myDomain={myDomain} confirm={m.confirm} onConfirm={onConfirm} />
      </div>
      <time className="px-1 text-[11px] text-ink-3">{clock(m.createdAt)}</time>
    </div>
  );
}
