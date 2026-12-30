import type { WireEntry } from "./types.ts";
import { streamsByTurn, turnStats, type StepTiming } from "./turnStats.ts";

// What a customer might say in a demo, by scenario. Picking one fills the message box. Each line is one fact the agent
// can keep, so the lines stay first-person and specific; Recall and Corrections are the ones that test memory itself.
export const TOPICS: Record<string, string[]> = {
  "Life events": [
    "I just accepted a new job in Denver, so we're moving there in March.",
    "My wife and I are expecting our first baby in June.",
    "I'm getting married in the fall and we want to combine accounts afterwards.",
    "I'm planning to retire in about five years and want to start preparing.",
    "My father passed away last month and I'm the executor of his estate.",
    "I'm going through a divorce and need to separate our joint accounts.",
    "I just inherited some money from my aunt and I'm not sure what to do with it.",
    "My son turned 18 this month and I want him to have his own account.",
    "I got laid off last week and I'm worried about my upcoming payments.",
  ],
  Financials: [
    "My direct deposit is changing next month because I switched employers.",
    "I was charged a $35 overdraft fee last week and I'd like it reversed.",
    "I'm saving $20,000 for a house down payment by next summer.",
    "My income went up this year and I want to pay my credit card down faster.",
    "I'd like to set up an automatic transfer of $500 to savings every payday.",
    "I want to build an emergency fund that covers six months of expenses.",
    "My rent is going up by $300 in January, so I need to trim my budget.",
    "I have a large tax bill coming in April and want to set money aside for it.",
    "I get paid on the 15th and the last day of the month. Please plan around that.",
  ],
  Travel: [
    "I'll be in Portugal and Spain from May 3 to May 20. Please don't block my card.",
    "My card was declined at a hotel in London last trip, and that was embarrassing.",
    "I travel for work about twice a month, mostly to Chicago and Austin.",
    "Does my card include travel insurance? I'm booking a trip to Japan.",
    "I need about $1,000 in euros before I leave. Can I pick it up at a branch?",
    "I'm taking the family to Orlando for spring break and will use the card a lot.",
    "I'm worried about foreign transaction fees on my trip to Mexico City.",
    "My passport expires soon, so my international trips are on hold until I renew it.",
  ],
  Fraud: [
    "There's a $482 charge from an online electronics store that I didn't make.",
    "Someone called pretending to be the bank and asked for my PIN. I hung up.",
    "I lost my debit card at the airport this morning.",
    "I got a text saying my account was locked, with a link. Was that you?",
    "I think someone opened a credit card in my name. I saw an inquiry on my credit report.",
    "I clicked a link in an email and entered my password. What should I do now?",
    "A check I deposited last week bounced and I think the sender scammed me.",
    "Please text me before approving any transfer over $2,000.",
  ],
  Disputes: [
    "I was billed twice for the same gym membership in March.",
    "I returned a laptop six weeks ago and the refund still hasn't shown up.",
    "The contractor never finished the work, and I want to dispute the $3,200 deposit.",
    "A subscription kept charging me after I cancelled it in January.",
    "The ATM took my deposit but the money never appeared in my account.",
    "I was charged a late fee but my payment went out on time.",
  ],
  Business: [
    "I'm starting a landscaping LLC and need a business checking account.",
    "I'll have three employees by spring and need help setting up payroll.",
    "My business partner should see the business account but not my personal ones.",
    "I want to keep business and personal spending completely separate.",
    "My bakery needs a $75,000 line of credit to buy a second oven.",
    "I invoice clients monthly and some pay 60 days late. I need to smooth out cash flow.",
    "I'm opening a second location in Tampa by the end of the year.",
    "I accept card payments at farmers markets and need a mobile reader.",
  ],
  Investments: [
    "I'd like to move more toward bonds. The market swings make me nervous.",
    "I want to roll over the 401(k) from my previous employer.",
    "I'm comfortable with more risk now. I have a long time until retirement.",
    "Please keep me out of anything tied to fossil fuels.",
    "I want to put $10,000 a year into a Roth IRA.",
    "I'd like to start a 529 plan for my daughter.",
    "I'm holding too much of my employer's stock and want to diversify.",
    "I'd rather talk to a human advisor before making any big changes.",
    "I'd like to give $15,000 to my grandson this year. How do I do that?",
  ],
  Retirement: [
    "I plan to stop working at 62 and travel for the first few years.",
    "I'll start taking Social Security at 67, so I need my savings to cover the gap.",
    "My pension pays $2,400 a month. Can you check whether that's enough with my savings?",
    "I want my retirement income to stay steady, even if the market drops.",
    "My spouse will keep working for three more years after I retire.",
    "I want to leave my house and about $200,000 to my two kids.",
  ],
  Products: [
    "I'm thinking about refinancing my mortgage if rates drop.",
    "Tell me about a home equity line of credit for a kitchen remodel.",
    "I have $50,000 sitting in checking. Is there a CD that makes sense?",
    "My daughter starts college next year. What can we do for her?",
    "I'd like a credit card with good travel rewards and no annual fee.",
    "I want to open a high-yield savings account for my emergency fund.",
    "I'm shopping for a car loan and want to be preapproved before I go to the dealer.",
    "I'd like to consolidate my credit cards into one lower-rate loan.",
  ],
  "Home buying": [
    "We're looking for our first home, somewhere around $450,000.",
    "I want to be preapproved for a mortgage before we start touring houses.",
    "We have 10% saved for a down payment. Is that enough?",
    "I'm selling my condo and buying a bigger place in the same town.",
    "We want a 15-year mortgage so we pay it off before my daughter starts college.",
    "My offer was accepted and the closing is set for August 14.",
  ],
  Family: [
    "My daughter starts at Ohio State in August and I'm paying her tuition.",
    "I help my mother with her bills and want to add her as an authorized contact.",
    "I want my husband to be able to talk to you about our joint accounts.",
    "My twins turn 16 next year and I'd like to teach them about money.",
    "My son has special needs and I'm setting up a trust for him.",
    "I'm caring for my father, so I'll often be calling on his behalf.",
  ],
  Service: [
    "This is the third time I've called about the same issue and nobody has fixed it.",
    "The mobile app logged me out twice today while I was paying a bill.",
    "The branch on Main Street was really helpful last week. Ask for Maria.",
    "I waited 40 minutes on hold yesterday and the call dropped.",
    "I was told the problem was fixed, but it's still happening.",
    "I'm unhappy with how my complaint was handled and want to speak to a manager.",
    "Thank you, the wire transfer arrived exactly when you said it would.",
  ],
  Preferences: [
    "Please email me rather than call. I'm in meetings most of the day.",
    "If you need to call, after 3 p.m. works best.",
    "I prefer Spanish for anything written.",
    "Please stop sending me paper statements.",
    "I want to keep it short. Give me the answer first and details only if I ask.",
    "I'm hard of hearing, so please don't leave voicemails. Text me instead.",
    "I'd like to be called Mike, not Michael.",
    "Please don't send me marketing offers. Only tell me about things I ask for.",
    "I like to see the numbers in a table, not a paragraph.",
  ],
  Corrections: [
    "Actually, I moved. My new address is 214 Elm Street in Austin.",
    "I changed my mind about retiring at 62. I'm planning on 65 now.",
    "Scratch what I said about bonds. I'm fine with the market after all.",
    "My trip to Portugal was cancelled, so you can ignore those travel dates.",
    "I got a new phone number. Please use the new one for texts.",
    "I said I wanted email only, but call me for anything urgent.",
  ],
  Recall: [
    "What do you remember about me?",
    "Remind me what we talked about last time.",
    "Is there anything I asked you to follow up on?",
    "What did I tell you about my travel plans?",
    "How do I like to be contacted?",
    "What are my goals for the next few years?",
  ],
};

export interface KnownCustomer {
  id: string;
  name: string;
  // Set when the agent must not write for this customer, and why.
  writeBlock?: string;
}

// The finsdc3 rehearsal customers. The three IDs differ by one character and are all person Accounts.
export const KNOWN_CUSTOMERS: KnownCustomer[] = [
  { id: "001am00000qvjsGAAQ", name: "Nigel E Morris" },
  { id: "001am00000qvjsAAAQ", name: "Julie Morris", writeBlock: "Read-only: the empty client." },
  { id: "001am00000qvjsCAAQ", name: "Rachel E Morris", writeBlock: "Holds curated test notes that can't be deleted." },
];

export const writeBlock = (id: string): string | undefined => KNOWN_CUSTOMERS.find((c) => c.id === id)?.writeBlock;

// The Customer_Context_Agent learns who the conversation is about from the Individual ID in the message, and keeps one
// customer per conversation, so the first message names the customer.
const LEAD = "Individual ID ";
export const firstMessage = (ownerId: string, text: string) => `${LEAD}${ownerId}. ${text}`;
export const stripLead = (text: string) => text.replace(/^Individual ID [A-Za-z0-9]{15,18}\. /, "");

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export type StepKind = "read" | "write" | "other";

// The agent's tool steps show only as progress labels; the context load and the note write are told apart by name.
export function stepKind(label: string): StepKind {
  if (/\b(record|save|saved|write|note)\b/i.test(label)) return "write";
  if (/context|memor|recall|look ?up|load|retriev|read/i.test(label)) return "read";
  return "other";
}

export interface TurnSteps {
  steps: (StepTiming & { kind: StepKind })[];
  wrote: boolean;
  read: boolean;
}

export function turnSteps(stream: WireEntry): TurnSteps {
  const steps = turnStats(stream).steps.map((s) => ({ ...s, kind: stepKind(s.label) }));
  return { steps, wrote: steps.some((s) => s.kind === "write"), read: steps.some((s) => s.kind === "read") };
}

export type RowKind = "session" | "message" | "end" | "usage" | "login" | "conversations" | "conversation" | "memories" | "context" | "search" | "other";

export interface RowInfo {
  kind: RowKind;
  title: string;
  hint?: string; // what the call is for, in a few words
}

const BEACON = /^Agent Memory: /;

// Names a wire entry the way the demo talks about it.
export function describeWire(w: WireEntry): RowInfo {
  const label = w.label.replace(BEACON, "");
  if (w.url.includes("/messages/stream")) return { kind: "message", title: "Send message", hint: "The agent replies, reads context and writes notes" };
  if (w.label === "Start session") return { kind: "session", title: "Start session" };
  if (w.label === "End session") return { kind: "end", title: "End session" };
  if (w.label === "Submit SQL query") return { kind: "search", title: "Search customers", hint: "Finds the customer to talk as" };
  if (w.label.startsWith("Record lookup")) return { kind: "search", title: "Load search fields", hint: "How customers can be searched" };
  if (w.label.startsWith("Turn usage")) return { kind: "usage", title: "Look up usage", hint: "Token counts from Data 360" };
  if (/JWT bearer login|a360 token exchange/.test(w.label)) return { kind: "login", title: label.includes("JWT") ? "Sign in to Agent Memory" : "Exchange token", hint: "Plumbing for the reads below" };
  if (BEACON.test(w.label)) {
    if (label === "Read conversation") return { kind: "conversation", title: "Read conversation", hint: "What Agent Memory captured" };
    if (label === "List conversations") return { kind: "conversations", title: "Find conversation", hint: "Which conversation the agent wrote to" };
    if (label.startsWith("Memories:")) return { kind: "memories", title: "Read memories", hint: label.slice("Memories:".length).trim() };
    if (label.startsWith("Context")) return { kind: "context", title: "Get context", hint: "What the agent is told about the customer" };
    return { kind: "other", title: label };
  }
  return { kind: "other", title: w.label.replace(/ \(stream\)$/, "") };
}

export interface WireGroup {
  turn: number; // 0 = before the first message
  entries: WireEntry[]; // oldest first
}

const isAgentApi = (w: WireEntry) => w.turn !== null && !BEACON.test(w.label);

// Files every call under the turn it belongs to: Agent API and usage calls carry their turn; Agent Memory reads go with
// the latest turn that had started when they were made.
export function groupWire(wire: WireEntry[]): WireGroup[] {
  const sorted = [...wire].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const starts = sorted.filter((w) => isAgentApi(w) && w.turn! > 0 && w.url.includes("/messages/stream")).map((w) => ({ turn: w.turn!, at: w.startedAt }));
  const turnAt = (at: string) => starts.filter((s) => s.at <= at).reduce((n, s) => Math.max(n, s.turn), 0);
  const groups = new Map<number, WireEntry[]>();
  for (const w of sorted) {
    const turn = w.turn !== null && !BEACON.test(w.label) ? w.turn : turnAt(w.startedAt);
    groups.set(turn, [...(groups.get(turn) ?? []), w]);
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([turn, entries]) => ({ turn, entries }));
}

export interface MemoryLike {
  memoryId: string;
}

// Memories that weren't there when the conversation started.
export const newMemoryIds = (before: ReadonlySet<string>, now: MemoryLike[]) => new Set(now.filter((m) => !before.has(m.memoryId)).map((m) => m.memoryId));

// The conversation the agent wrote to: the newest one that wasn't there before this chat began.
export function agentConversation(known: ReadonlySet<string>, list: { id: string; startTime?: string }[]): string | null {
  const fresh = list.filter((c) => !known.has(c.id));
  fresh.sort((a, b) => (b.startTime ?? "").localeCompare(a.startTime ?? ""));
  return fresh[0]?.id ?? null;
}

export interface WireKpis {
  turns: number;
  calls: number;
  contextReads: number; // the agent's read steps, plus any direct get-context call
  memoryWrites: number; // the agent's write steps
  avgReplyMs: number | null;
  tokens: number;
  tokenTurns: number; // turns whose usage has landed, so the total can say it is partial
}

// The numbers at the top of the Wire; tokensOf gives a trace's total once Data 360 has it.
export function wireKpis(wire: WireEntry[], tokensOf: (traceId: string) => number | undefined): WireKpis {
  const streams = streamsByTurn(wire);
  const steps = streams.flatMap((w) => turnSteps(w).steps);
  const replies = streams.map((w) => w.durationMs).filter((n): n is number => typeof n === "number");
  const tokenList = streams.map((w) => tokensOf(turnStats(w).traceId ?? "")).filter((n): n is number => n !== undefined);
  return {
    turns: streams.length,
    calls: wire.length,
    contextReads: steps.filter((s) => s.kind === "read").length + wire.filter((w) => describeWire(w).kind === "context").length,
    memoryWrites: steps.filter((s) => s.kind === "write").length,
    avgReplyMs: replies.length ? replies.reduce((a, b) => a + b, 0) / replies.length : null,
    tokens: tokenList.reduce((a, b) => a + b, 0),
    tokenTurns: tokenList.length,
  };
}
