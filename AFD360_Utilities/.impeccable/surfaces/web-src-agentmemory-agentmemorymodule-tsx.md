---
version: 1
slug: "web-src-agentmemory-agentmemorymodule-tsx"
primary_target: "web/src/agentMemory/AgentMemoryModule.tsx"
related_targets: ["web/src/agentMemory/TimelineView.tsx","web/src/agentMemory/messenger.css"]
---

Mode: operate

THESIS: The Memory tab shows the full loop on one screen. A customer says something, the agent reads Salesforce and Agent Memory, changes a record only after approval, saves a note, and that note becomes a memory a later conversation recalls.

OWN-WORLD: Messenger (look B, seed:4faba5928de8d1dc). It is calm and app-like, in the style of Linear and Intercom's messenger. A light ground (#f3f4f8) holds white rounded surfaces (24px) with soft shadows rather than borders. DM Sans is the voice; mono is used only for IDs, durations and pack names. The darker action blue (#2445b5) carries the customer's bubbles and the one primary button. Warm amber marks Agent Memory. The tab is always light, even under dark app themes; only the rail keeps the app theme.

STORY: Pick a customer and a scenario. The "earlier" and "today" lines guide the demo. On the left, the customer widget shows what the customer sees: bubbles, progress chips and approval cards. On the right, Behind the scenes has three tabs. Steps lists each turn's reads, the approval, the update, the note, and the extraction ticking until "Became a memory". All calls lists the masked Sent/Received wire. Memory lists the customer's memories, and a new one is marked New. A Live/Timeline toggle swaps in a swimlane (Customer, Agent, Salesforce, Agent Memory, Wire) across conversations, with a dashed break at each new conversation.

FIRST VIEWPORT: The customer header (avatar, name, ID, agent status), then Live/Timeline, Statements, Prompts and New conversation. Below that, the scenario picker with its guide lines, then the widget and Behind the scenes side by side.

FORM: Statements and Prompts open as right-side sheets with a scrim. Focus moves in, Escape closes the sheet, and focus returns to the trigger. Read-only customers keep the composer but say that writes are off, and Send is disabled.

FINISH: Text contrast reaches 4.5:1 on the light tokens. There is no horizontal page scroll from 900 to 2560 px; the Timeline scrolls inside its own card, with sticky lane labels. Arriving memories fade in, and reduced motion turns that off. There are no glow shadows, no eyebrow labels, and no text under 12px.
