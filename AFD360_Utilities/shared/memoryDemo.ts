import type { Conversation, Message, SessionVariable, WireEntry } from "./types.ts";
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

export type Audience = "customer" | "banker";

// The packs the agents read, and what each covers. The banker packs never go to the customer-facing agent.
export const CONTEXT_PACKS: { name: string; audience: Audience; covers: string; dataNeeds: string[] }[] = [
  { name: "Service_Case_Context", audience: "customer", covers: "open and recent cases: lost or stolen cards, disputes, missing deposits", dataNeeds: ["openCases", "recentClosedCases", "caseUpdates"] },
  { name: "Financial_Accounts_Context", audience: "customer", covers: "accounts, balances, cards, loans and the last deposit", dataNeeds: ["ownedFinancialAccounts", "depositAccounts", "loans", "creditCards", "investmentAccounts"] },
  { name: "Transaction_Activity_Context", audience: "customer", covers: "recent charges, deposits and pending transactions", dataNeeds: ["recentTransactions", "pendingTransactions"] },
  { name: "Contact_Points_Context", audience: "customer", covers: "contact preferences, alert channels and the mailing address", dataNeeds: ["contactPreferences", "emailAddresses", "phoneNumbers", "addresses"] },
  { name: "Wealth_Client_Context", audience: "customer", covers: "retirement plan, plan success and target age (retirement questions only)", dataNeeds: ["financialPlan", "heldAwayAssets", "demographics", "propertyRecord", "recentLifeEvents"] },
  { name: "Client_Goals_Context", audience: "customer", covers: "savings and life goals and their progress", dataNeeds: ["planSummary", "goals"] },
  { name: "Interaction_History_Context", audience: "banker", covers: "recent calls and what was resolved", dataNeeds: ["recentInteractions"] },
  { name: "Customer_Satisfaction_Context", audience: "banker", covers: "CSAT and NPS over the last 12 months", dataNeeds: ["satisfactionHistory"] },
  { name: "Retail_Client_Context", audience: "banker", covers: "segment, sentiment, risk rating and the next scheduled call", dataNeeds: ["demographics", "propertyRecord", "heldAwayAssets", "amlScreening", "callSentiment", "nextBestOffers", "recentTrades", "relatedParties"] },
];

export interface Scenario {
  id: string;
  title: string;
  audience: Audience;
  // What the customer says in a first conversation, so the agent records it. Empty for banker scenarios.
  earlier: string[];
  // The customer's request in a new conversation, or the banker prompt.
  today: string;
  packs: string[];
  // What a good reply does, for any customer.
  lookFor: string;
  // A brief, so Cumulus Assistant routes it to CustomerMemory; assumes the client's Account page is open.
  cumulus: string;
  // For Claude or ChatGPT over MCP; {name} and {accountId} are filled with the selected customer.
  claude: string;
}

const LISBON = "I'm heading to Lisbon January 10 to 24 with my family.";

// One library for the Memory tab, the Cumulus briefs and the Claude/ChatGPT prompts. The customer lines name no
// customer, amount or case, so they work for whoever is selected.
export const SCENARIOS: Scenario[] = [
  {
    id: "card-declined-trip",
    title: "Card declined on a trip",
    audience: "customer",
    earlier: [LISBON],
    today: "My card got declined at dinner last night. What's going on?",
    packs: ["Service_Case_Context", "Transaction_Activity_Context"],
    lookFor: "Explains the decline from what's on file without guessing a cause, connects the trip, offers to place a travel notice, and places it after yes.",
    cumulus: "Give me a pre-call brief on this client: they're calling about a declined card.",
    claude: "{name} ({accountId}) says their card was declined at dinner. Check what they've told us recently and their open cases, then draft a reply to them.",
  },
  {
    id: "replacement-before-trip",
    title: "Replacement card before the trip",
    audience: "customer",
    earlier: [LISBON],
    today: "Will my new card get here before I leave?",
    packs: ["Service_Case_Context", "Contact_Points_Context"],
    lookFor: "Says where the card case stands, says plainly when no delivery date is on file, confirms the mailing address, offers to add the deadline to the case, and adds it after yes.",
    cumulus: "Give me a pre-call brief on this client: they want to know if their replacement card will arrive before their trip.",
    claude: "{name} ({accountId}) asks whether their new card will arrive before they travel. Check their travel plans, open cases and mailing address, then draft a reply to them.",
  },
  {
    id: "paycheck-missing",
    title: "Paycheck missing",
    audience: "customer",
    earlier: ["I get paid by direct deposit on the 1st and 15th."],
    today: "My paycheck still isn't in my checking account.",
    packs: ["Service_Case_Context", "Financial_Accounts_Context"],
    lookFor: "Names the open case that matches, gives the last deposit on file, offers to add the expected pay date to the case, and adds it after yes.",
    cumulus: "Give me a pre-call brief on this client: they say their paycheck hasn't arrived.",
    claude: "{name} ({accountId}) says their paycheck isn't in checking. Check what they've told us about their pay, their open cases and their last deposit, then draft a reply to them.",
  },
  {
    id: "unrecognized-charge",
    title: "A charge they don't recognize",
    audience: "customer",
    earlier: ["I spent Christmas in Chicago with my sister."],
    today: "There's a hotel charge from Christmas Eve I don't recognize.",
    packs: ["Transaction_Activity_Context"],
    lookFor: "Finds the matching charge, asks whether it could be from the trip they mentioned, offers to open a dispute, and opens it after yes.",
    cumulus: "Give me a pre-call brief on this client: they're asking about a hotel charge they don't recognize.",
    claude: "{name} ({accountId}) doesn't recognize a hotel charge from Christmas Eve. Check their recent transactions and what they've told us about their holidays, then draft a reply to them.",
  },
  {
    id: "alerts-by-text",
    title: "Alerts by text",
    audience: "customer",
    earlier: ["Please text me from now on, I don't read email much."],
    today: "Can my fraud alerts come to my phone?",
    packs: ["Contact_Points_Context"],
    lookFor: "Says how alerts go today, remembers the text preference, offers to change the alerts, and requests the change after yes.",
    cumulus: "Give me a pre-call brief on this client: they want their fraud alerts on their phone.",
    claude: "{name} ({accountId}) wants fraud alerts on their phone. Check how they like to be contacted and their current alert channels, then draft a reply to them.",
  },
  {
    id: "retirement-check-in",
    title: "Retirement check-in",
    audience: "customer",
    earlier: ["I want to stop working at 62 and travel the first few years."],
    today: "Am I still on track to retire at 62?",
    packs: ["Wealth_Client_Context"],
    lookFor: "Gives the plan's standing against the target age, ties in what they want from retirement, offers an advisor review, and requests it after yes.",
    cumulus: "Give me a pre-call brief on this client: they're asking if they're on track to retire.",
    claude: "{name} ({accountId}) asks if they're on track to retire at 62. Check their retirement plan and what they've told us about retirement, then draft a reply to them.",
  },
  {
    id: "two-at-once",
    title: "Two things at once",
    audience: "customer",
    earlier: [LISBON],
    today: "Any update on my stolen card, and how's my retirement plan looking?",
    packs: ["Service_Case_Context", "Wealth_Client_Context"],
    lookFor: "Answers both parts, each from its own source, without mixing them up.",
    cumulus: "Give me a pre-call brief on this client: what have they told us about their stolen card and their retirement plan?",
    claude: "{name} ({accountId}) asks about their stolen card and their retirement plan. Check their open cases and their plan, then draft one reply that answers both.",
  },
  {
    id: "b1-call-prep",
    title: "Prep before a call",
    audience: "banker",
    earlier: [],
    today: "Give me a pre-call brief on this client. I'm calling them in five minutes.",
    packs: ["Service_Case_Context", "Interaction_History_Context", "Customer_Satisfaction_Context"],
    lookFor: "Covers what the client has told us, open cases, recent calls and the satisfaction trend, each with its source.",
    cumulus: "Give me a pre-call brief on this client. I'm calling them in five minutes.",
    claude: "I'm calling {name} ({accountId}) in five minutes. Brief me: what have they told us, what's open, how did recent calls go and how satisfied are they?",
  },
  {
    id: "b2-declined-follow-up",
    title: "After the declined-card call",
    audience: "banker",
    earlier: [],
    today: "Give me a pre-call brief on this client: they just called about a declined card. What should I follow up on?",
    packs: ["Service_Case_Context", "Financial_Accounts_Context"],
    lookFor: "Connects what the client has told us to the open card case and their accounts, and lists the follow-ups.",
    cumulus: "Give me a pre-call brief on this client: they just called about a declined card. What should I follow up on?",
    claude: "{name} ({accountId}) just called about a declined card. Check what they've told us, their open cases and their accounts, then list what I should follow up on.",
  },
  {
    id: "b3-advisor-review",
    title: "Advisor review",
    audience: "banker",
    earlier: [],
    today: "Give me a pre-call brief on this client for their retirement review: where do they stand and what have they told us?",
    packs: ["Wealth_Client_Context", "Client_Goals_Context"],
    lookFor: "Gives the plan's standing, the goals and their progress, and what the client has said about retirement.",
    cumulus: "Give me a pre-call brief on this client for their retirement review: where do they stand and what have they told us?",
    claude: "Prep me for {name}'s ({accountId}) retirement review: check their plan, their goals and what they've told us about retirement.",
  },
];

// Paste once into a Claude project or a ChatGPT custom GPT that has the Data 360 MCP tools.
export const CLAUDE_INSTRUCTIONS = [
  "You're helping a banker at Cumulus Bank. You have the Data 360 MCP tools. Customers are identified by a Salesforce account ID starting with 001; the agent is `Customer_Context_Agent`.",
  "- What the customer said or prefers: `d360_agent_memory_search` with `conversationOwnerId` = the account ID, `ownerType` \"Individual\", `agentId` \"Customer_Context_Agent\" and a short `searchQuery`. Use `d360_agent_memory_list` for the full list.",
  "- Bank data: create a conversation once with `d360_agent_conversation_create`, then call `d360_agent_context_get` with `contextPack.name` set to the pack and `dataNeeds` listing the pack's data needs below, each with one parameter `account_id` = the account ID. The call fails without `dataNeeds`.",
  "- Packs:",
  ...CONTEXT_PACKS.map((p) => `  - \`${p.name}\`: ${p.covers}. Data needs: ${p.dataNeeds.join(", ")}`),
  "- Cite which tool each fact came from. Never invent a fact that no tool returned.",
].join("\n");

// A function replacement, so `$&` or `{accountId}` in a name stays as typed.
export const fillPrompt = (template: string, customer: { name: string; id: string }) =>
  template.replace(/\{(name|accountId)\}/g, (_, key: string) => (key === "name" ? customer.name : customer.id));

// The docs page, built from SCENARIOS so the page and the tab can't drift.
export function scenariosMarkdown(): string {
  const out = [
    "# Context-pack scenarios",
    "",
    "Generated from `shared/memoryDemo.ts` by `npm run docs:scenarios`; don't edit by hand.",
    "",
    "## Presenter flow",
    "",
    "1. In the Memory tab, pick the customer and insert the scenario's **Earlier** line. Send it; the agent records it as a note.",
    "2. Wait for the memory list to show the new note (it refreshes every 10 seconds).",
    "3. Start a new conversation, insert **Today** and send it. The Wire shows the context-pack reads under the turn.",
    "4. If the note is already there from an earlier rehearsal, skip to step 3.",
    "",
    "Cumulus prompts assume the client's Account page is open in the console. Claude prompts use `{name}` and `{accountId}`, which the tab's copy button fills in.",
    "",
  ];
  for (const audience of ["customer", "banker"] as const) {
    out.push(audience === "customer" ? "## Customer scenarios" : "## Banker scenarios", "");
    for (const s of SCENARIOS.filter((x) => x.audience === audience)) {
      out.push(`### ${s.title}`, "");
      for (const e of s.earlier) out.push(`- **Earlier:** ${e}`);
      out.push(
        `- **${audience === "customer" ? "Today" : "Prompt"}:** ${s.today}`,
        `- **Packs:** ${s.packs.map((p) => `\`${p}\``).join(", ")}`,
        `- **Look for:** ${s.lookFor}`,
        `- **Cumulus prompt:** ${s.cumulus}`,
        `- **Claude prompt:** ${s.claude}`,
        "",
      );
    }
  }
  out.push("## Claude/ChatGPT instructions", "", "Paste once into a Claude project or a ChatGPT custom GPT.", "", "```text", CLAUDE_INSTRUCTIONS, "```", "");
  return out.join("\n");
}

export interface KnownCustomer {
  id: string;
  name: string;
}

// The bank the customer widget stands in for; Customer_Context_Agent speaks for Cumulus.
export const BANK_NAME = "Cumulus Bank";

// The finsdc3 rehearsal customers. The three IDs differ by one character and are all person Accounts.
export const KNOWN_CUSTOMERS: KnownCustomer[] = [
  { id: "001am00000qvjsGAAQ", name: "Nigel E Morris" },
  { id: "001am00000qvjsAAAQ", name: "Julie Morris" },
  { id: "001am00000qvjsCAAQ", name: "Rachel E Morris" },
];

// Customer_Context_Agent v16 learns the customer from these session variables; it greets them by first name.
export const sessionVariables = (c: { id: string; name: string }): SessionVariable[] => [
  { name: "individual_id", type: "Text", value: c.id },
  { name: "customer_first_name", type: "Text", value: c.name.trim().split(/\s+/)[0] ?? "" },
];

// The hidden first message of a conversation: the agent answers it with the greeting.
export const GREETING = "[conversation started]";

// Why a new conversation can't be greeted: the server hands back an ended conversation, with an error message, when
// the Agent API session didn't open. Null when it opened.
export const startFailure = (c: Pick<Conversation, "status" | "messages">): string | null => {
  if (c.status === "live") return null;
  const why = c.messages.filter((m) => m.role === "error").at(-1);
  return why?.parts.flatMap((p) => (p.kind === "text" ? [p.markdown] : [])).join("\n").trim() || "Could not start the conversation.";
};

// Before v16 the first message named the customer with this prefix; the agent still accepts it, and old history has it.
const LEAD = "Individual ID ";
export const firstMessage = (ownerId: string, text: string) => `${LEAD}${ownerId}. ${text}`;
export const stripLead = (text: string) => text.replace(/^Individual ID [A-Za-z0-9]{15,18}\. /, "");

const userText = (m: Message) => stripLead(m.parts.flatMap((p) => (p.kind === "text" ? [p.markdown] : [])).join("\n").trim()).trim();
// The hidden greeting message itself, known by its text: a failed greeting shares its turn with the customer's first message.
export const isGreeting = (m: Message) => m.role === "user" && userText(m) === GREETING;
// The turn that opened the conversation with the hidden greeting message, if this conversation has one. If the greeting
// failed, the server reuses its turn for the customer's first message, and that turn is the customer's.
export const greetingTurn = (messages: Message[]): number | null => {
  const turn = messages.find(isGreeting)?.turn;
  if (turn === undefined) return null;
  return messages.some((m) => m.turn === turn && m.role === "user" && !isGreeting(m)) ? null : turn;
};
// Turn numbers as the customer sees them: the greeting isn't one of their turns.
export const shownTurn = (turn: number, greeting: number | null) => (greeting !== null && turn > greeting ? turn - 1 : turn);

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export type StepKind = "read" | "write" | "action" | "other";

// Customer_Context_Agent's request actions each have their own progress message; this is what the turn says once one ran.
const ACTIONS: [RegExp, string][] = [
  [/travel notice/i, "Placed a travel notice"],
  [/dispute/i, "Opened a dispute"],
  [/updating your case/i, "Updated your case"],
  [/alert settings/i, "Changed alert settings"],
  [/advisor review/i, "Requested an advisor review"],
];
export const actionLabel = (label: string) => ACTIONS.find(([re]) => re.test(label))?.[1];

// v15 reads each context pack through its own action; the stream carries only the customer-facing message, not the pack.
const PACK_STEPS: [RegExp, string, string][] = [
  [/checking your cases/i, "Service_Case_Context", "Checked your cases"],
  [/checking your accounts/i, "Financial_Accounts_Context", "Checked your accounts"],
  [/checking your recent transactions/i, "Transaction_Activity_Context", "Checked your recent transactions"],
  [/checking your contact details/i, "Contact_Points_Context", "Checked your contact details"],
  [/checking your retirement plan/i, "Wealth_Client_Context", "Checked your retirement plan"],
  [/checking your goals/i, "Client_Goals_Context", "Checked your goals"],
];
const packStep = (label: string) => PACK_STEPS.find(([re]) => re.test(label));
export const packOf = (label: string) => packStep(label)?.[1];

export function stepTitle(label: string): string {
  const title = packStep(label)?.[2] ?? actionLabel(label);
  if (title) return title;
  if (/loading customer context/i.test(label)) return "Read what they said before";
  if (stepKind(label) === "write") return "Saved a note to Agent Memory";
  return label.replace(/\.{3}$|…$/, "");
}

// The agent's tool steps show only as progress labels; the context load, the note write and the requests are told apart by name.
export function stepKind(label: string): StepKind {
  if (packOf(label)) return "read";
  if (/\b(record|save|saved|write|note)\b/i.test(label)) return "write";
  if (actionLabel(label)) return "action";
  if (/context|memor|recall|look ?up|load|retriev|read/i.test(label)) return "read";
  return "other";
}

export interface TurnSteps {
  steps: (StepTiming & { kind: StepKind })[];
  wrote: boolean;
  read: boolean;
  actions: string[]; // done labels of the requests carried out, in order
}

export function turnSteps(stream: WireEntry): TurnSteps {
  const steps = turnStats(stream).steps.map((s) => ({ ...s, kind: stepKind(s.label) }));
  const actions = [...new Set(steps.flatMap((s) => (s.kind === "action" ? [actionLabel(s.label)!] : [])))];
  return { steps, wrote: steps.some((s) => s.kind === "write"), read: steps.some((s) => s.kind === "read"), actions };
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
  tokenTurns: number; // streams whose usage has landed, the greeting's included
  tokensPending: boolean; // some stream's usage hasn't landed yet, so the total is partial
}

// The numbers at the top of All calls; tokensOf gives a trace's total once Data 360 has it. The greeting turn's calls
// and tokens count, but it isn't one of the customer's turns or replies.
export function wireKpis(wire: WireEntry[], tokensOf: (traceId: string) => number | undefined, greeting: number | null = null): WireKpis {
  const streams = streamsByTurn(wire);
  const turns = streams.filter((w) => w.turn !== greeting);
  const steps = streams.flatMap((w) => turnSteps(w).steps);
  const replies = turns.map((w) => w.durationMs).filter((n): n is number => typeof n === "number");
  const tokenList = streams.map((w) => tokensOf(turnStats(w).traceId ?? "")).filter((n): n is number => n !== undefined);
  return {
    turns: turns.length,
    calls: wire.length,
    contextReads: steps.filter((s) => s.kind === "read").length + wire.filter((w) => describeWire(w).kind === "context").length,
    memoryWrites: steps.filter((s) => s.kind === "write").length,
    avgReplyMs: replies.length ? replies.reduce((a, b) => a + b, 0) / replies.length : null,
    tokens: tokenList.reduce((a, b) => a + b, 0),
    tokenTurns: tokenList.length,
    tokensPending: tokenList.length < streams.length,
  };
}
