# Live-call answer + transcript in the Service desk (short design)

*Part of the Service Workbench redesign (ReactRetail / ReactRetailV2, org jdo-oe0sdd). Status: draft for approval, 2026-11-25. Grounded in Spike B (throwaway, proven on a real call through Fin on 2026-11-25).*

## Intent

Sarah answers a real Service Cloud Voice call from the React desk's **Answer call** button, and the live-call panel shows the conversation as it happens: who said what, a couple of seconds behind the speech. That way the "Agentforce is listening" story runs on a real call, not only on scripted lines.

## Goals

- **Answer:** Answer in the desk accepts the Omni-Channel voice work offered to the signed-in user. The answer has to be reliable, including a click that arrives before the offer.
- **Transcript:** caller and agent lines appear in the live-call transcript, in order, with speaker labels, each about 2 to 3 seconds after it's spoken.
- **Honest states:** the desk shows a plain message when it can't take calls ("Open the Service Console to take calls") or when no call is waiting.

## Non-goals

- Fin's part of the call before the handoff. Bringing it back needs approach C, which is out of scope.
- Hold, mute, transfer or end call from the desk. Those stay in the console softphone.
- Correcting transcription errors. Text is shown as the transcription produced it.

## Anti-goals

- Writing anything to Salesforce records the user didn't confirm. Transcript lines are working data, not case notes.
- Breaking the scripted demo path. Video takes must stay deterministic.

## Constraints (from the spike)

- **Accepting needs the console.** It only works through the Omni toolkit (`acceptAgentWork`) in an open Service Console tab; Salesforce has no server API for it.
- **The transcript needs the console too.** Under the UI-bundle session, the Connect conversation API returns 401 from Apex, so the transcript comes from the SCV toolkit's `TRANSCRIPT` conversation events in the console.
- **Event shape:** `{ id, clientSentTimestamp, serverReceivedTimestamp, callId, sender: { role: 'Agent' | 'EndUser' }, content: { formatType, text } }`.
- **Gaps:** lines spoken while the console bridge isn't loaded (or is reloading) are lost.
- **Transcription errors:** for example, "escrow" was heard as "net bill". Agentforce suggestions must not depend on exact words.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Sturdier console bridge: a console utility handles Answer and forwards transcript lines to a store; the desk reads them | The console must be open in another tab, but it already is for SCV audio. Proven on a real call |
| B | Host the desk inside the console so bridge and desk share a page | One screen and no store, but unproven: a cross-domain frame inside the console, and it changes how the desk is opened and recorded |
| C | Named Credential so Apex reads the full transcript server-side | No gaps and includes Fin, but adds an auth setup, lines arrive at poll speed, and Answer still needs the console |

The user picked **A**. C stays possible later as a backfill for Fin's part of the call.

## Design

1. **Console utility (`voiceDeskBridge`, Aura, Service Console utility bar, eager load).**
   - Subscribes to a `Voice_Desk_Command__e` platform event, filtered to the current user.
   - On `accept`, matches the work by id. If no offer exists yet, it holds the request for up to 2 minutes and accepts the next `omniChannelWorkAssigned` offer.
   - Listens to `TRANSCRIPT` and saves each line with `callId`, role, text, `serverReceivedTimestamp` and the event `id`. The event `id` is unique, so a resent event can't create a duplicate.
   - Sends a heartbeat so the desk can tell whether a console is open.
   - Production quality: an LWC wrapper isn't required; Aura is fine where the toolkit needs it.
2. **Store:** a custom object for transcript lines, keyed by VoiceCall and event id. A cleanup job removes lines older than N days. Access comes from a permission set in the app's existing permission set group.
3. **Apex REST (`/voice/*`):**
   - `GET state` returns the user's open voice work, its VoiceCall, the lines after a given cursor, and whether the console is alive (last heartbeat).
   - `POST answer` publishes the accept command.
   - All endpoints run `with sharing` and are scoped to the current user's own work.
4. **Desk (`retailLiveAssist.tsx`):**
   - When the state shows a real voice offer, the banner's Answer button sends the accept, and the panel shows "Connecting…" until the work is Opened.
   - Real lines feed the existing transcript component, replacing the scripted lines for that call.
   - Polling runs about every 1 s during a call and backs off when idle.
   - Agentforce facts and the suggestion run on the real text. They still read the Data 360 and CRM evidence, not transcript keywords.
5. **Scripted mode stays.** With no real voice work, the desk behaves exactly as it does today (scripted lines, Play caller line), so `record.mjs` takes don't change. *(My call: keeps videos deterministic. Tell me if you'd rather the video use a real call.)*

## Left to the builder

- The object and field names, the heartbeat mechanism (a field update or a small event), the cleanup schedule, and the exact poll intervals.
- How the spike's throwaway pieces are replaced or removed: utility bar entry, `Voice_Desk_Line__c`, `Voice_Desk_Spike`, the React hook, and the General Voice queue membership.

## Success criteria

On a real call to Fin that's handed to General Voice:
- Answer in the desk accepts the work. This includes a click made up to 2 minutes before the offer.
- Every caller and agent line spoken after the accept appears in the desk within 3 s, in order, with no duplicates.
- Closing the console tab shows "Open the Service Console to take calls" within 10 s.
- With no real call, a scripted video take produces the same log as today.
