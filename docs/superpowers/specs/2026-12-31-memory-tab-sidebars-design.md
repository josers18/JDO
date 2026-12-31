# Memory tab: side bars, KPIs, greeting start and reset

Date: 2026-12-31. Follows [the Memory tab redesign](2026-12-30-memory-tab-redesign-design.md) and depends on
Customer_Context_Agent v16 (PR #278: session variables, `[conversation started]` greeting, record links).

## Why

In a live demo the presenter needs to watch the agent's steps while they open the raw calls or the customer's
memories. They also need to start from a clean slate. Today the tab has three problems:

- the tabs hide Steps whenever All calls or Memory is open;
- the six KPI tiles were dropped from All calls;
- the scenario guide ("Earlier, Nigel said … Lisbon") shows for every customer before anything has happened.

The tab should open the way a real bank chat does: a blank chat, then a greeting from the Cumulus agent by name.
After that, the presenter picks statements or prompts from a side bar.

## Goals

- Steps stays in place. All calls, Memory, Statements and Prompts open beside it, one at a time.
- The KPIs are back on All calls.
- A blank start, then a greeting by name from the agent.
- A reset that clears everything.

## Non-goals

- No changes to Timeline's layout, to MemoryCards or to the agent beyond v16.

## Anti-goals

- Anything that auto-starts a session without the presenter pressing a button.
- Anything that hides what was sent to Salesforce.

## Approaches (for the side bars)

- **A. Slide-over.** All calls and Memory slide over Steps from the right. This takes the least layout work, but it
  covers Steps, which is what the presenter wants to keep in view.
- **B. Third column (picked by the user).** All calls and Memory open as a third column beside Steps. Steps stays put
  and narrows. Only one side bar is open at a time. Below about 1400 px the side bar falls back to sliding over.

## Decisions (all the user's)

1. **KPIs.** The six KPI tiles come back at the top of the All calls side bar: Turns, Calls, Tokens, Context reads,
   Memory writes and Avg reply. The per-turn telemetry cards (Timing, Usage, Trust and trace) stay.
2. **Side bars, option B.** The open buttons sit in the Steps header: "All calls N" and "Memory N". One side bar is
   open at a time. Below about 1400 px it slides over.
3. **Reset.**
   - **New conversation** keeps today's behavior: it ends the session, keeps it for Timeline and keeps watching for its
     memory. It now also starts the next session and greets right away.
   - A separate **Start over** button clears Steps, All calls and Timeline back to a blank start, with the greeting.
4. **The guide moves into Steps.** The scenario picker and checklist move into a small card at the top of the Steps
   column. The suggestion chip above the composer is removed.
5. **No scenario at first.** The Steps card starts with no scenario selected. The checklist appears only once one is
   picked.
6. **First greeting.** The empty chat shows a **Start conversation** button. It starts the session and brings in the
   greeting. Nothing starts on its own when the tab opens or reloads.
7. **Customer change.** Picking a different customer clears the chat back to the Start conversation button. It does not
   greet on its own.
8. **The greeting turn** shows as a "Conversation started" group in Steps and All calls only. It does not appear in
   Timeline columns or in the Turns KPI count.
9. **Statements and Prompts** open in the same side bar slot as All calls and Memory, one at a time. They stay open while
   lines are inserted (today they are an overlay that closes on insert).
10. **v16 ride-alongs.**
    - The session start sends `individual_id` and `customer_first_name` as Text variables.
    - The Memory tab sends the hidden `[conversation started]` text and hides it in the thread, so the agent's reply is
      the first bubble.
    - The `https://salesforce.rel/...` link rewrite (PR #278) opens record links on the org's My Domain.

## What's left to the builder

- **Prefix.** v16 reads the customer from `individual_id`, verified live through the Agent API. So once the start
  sends the variables, the Memory tab's messages no longer need the "Individual ID <id>. " prefix. The agent still
  accepts the prefix as a fallback, and `stripLead` stays for older history.
- **Layout.** The exact column widths and the slide-over breakpoint, kept within the 900–2560 px range with no
  horizontal scroll.
- **Remembered side bar.** Which side bar is open is remembered the way the current tab is (localStorage). "None" is a
  valid choice.
