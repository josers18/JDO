# Live-Call Answer + Transcript Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sarah answers a real Service Cloud Voice call from the React desk, and the live-call panel streams the real transcript. With no real call, the scripted demo is unchanged.

**Architecture:**
- A Service Console utility (Aura `voiceDeskBridge`):
  - accepts Omni work on command from the desk (platform event);
  - forwards SCV `TRANSCRIPT` events to Apex, which stores them as `Voice_Transcript_Line__c` records;
  - writes a per-user heartbeat.
- The React desk polls `GET /voice/state` (Apex REST) for the open voice work, the new lines after a cursor, and whether a console is alive. It switches to "real mode" only when real voice work exists.

**Tech Stack:**
- Apex (API 67.0) and Aura with `lightning:omniToolkitAPI`, `force:serviceCloudVoiceToolkitApi` and `lightning:empApi`;
- React 19 + Vitest in the `ReactRetail` UI bundle, built to `ReactRetailV2` with `npm run build:atlas`;
- org `jdo-oe0sdd`.

**Spec:** `docs/superpowers/specs/2026-11-25-live-call-answer-transcript-design.md`

## Global Constraints

- **Target and API:** org `jdo-oe0sdd`, API version 67.0 for every new metadata file.
- **Deploying:** always pass `--json` and read `status` and `numberComponentErrors`. Never use `--ignore-conflicts`.
- **Apex:** runs `with sharing` and only reads or writes the current user's own work and lines.
- **Text and data:**
  - US English in every user-visible string.
  - No real customer names in new code or tests. Use Joshua U James, the existing demo client.
- **Scripted mode stays byte-for-byte:**
  - with no real voice work, the desk renders exactly what it does today;
  - the existing `retailLiveAssistLogic.test.ts` tests keep passing unchanged;
  - a UC-15 `record.mjs` take logs the same cues.
- **Timing targets:**
  - a desk Answer click made up to **120 s** before the offer is accepted when the offer arrives;
  - each line appears in the desk within **3 s**;
  - a missing console is reported within **10 s** (heartbeat every 5 s, stale after 10 s).
- **Duplicates:** the SCV event `id` is unique per line, so a resent event never creates a second line.
- **Never touch Case 00007854.**
- **No commits or deploys without the user's go-ahead for that step.** The user approved this plan's scope, not each deploy.

## Review Focus

1. **Two consoles open** (two Service Console tabs for the same user). Both receive TRANSCRIPT events. Expect one line per event `id` (upsert on `Event_Id__c`), and an accept attempted at most once per command. Task 2 test `saveLinesIsIdempotent`; Task 4 guards against a second accept for the same work.
2. **Real call while the desk is already in the scripted call view** (`?call=` set). Expect the desk to switch to the real panel, not to keep the scripted lines. Task 6 test `realModeWinsOverScriptedCall`.
3. **Line text with HTML entities or empty text**, for example `&amp;` or a blank interim result. Expect entities unescaped and blank lines dropped, never stored. Task 2 test `saveLinesSkipsBlank`; Task 5 test `mergeLines unescapes`.
4. **Call ends while the desk is polling.** Expect the panel to show "Call ended" and keep the transcript readable, instead of falling back to the scripted banner mid-review. Task 5 test `deriveDeskMode ended`.
5. **`GET /voice/state` fails** (network or session). Expect the desk to keep the last lines and show a one-line notice, not blank the transcript. Task 5 test `mergeLines keeps previous on error`.

---

### Task 1: Transcript line store, presence setting, access

**Files:**
- Create: `force-app/main/default/objects/Voice_Transcript_Line__c/` (object + fields)
- Create: `force-app/main/default/objects/Voice_Desk_Presence__c/` (hierarchy custom setting + field)
- Modify: `force-app/main/default/permissionsets/ReactRetail_Access.permissionset-meta.xml`, `ReactRetailV2_Access.permissionset-meta.xml`

**Interfaces:**
- Produces:
  - `Voice_Transcript_Line__c` with these fields:
    - `Voice_Call__c` (Lookup VoiceCall, required);
    - `Event_Id__c` (Text 80, External Id, Unique);
    - `Role__c` (Text 40);
    - `Line_Text__c` (Long Text 32000);
    - `Spoken_At__c` (Number 18,0, epoch ms).
  - The object uses Private sharing. The saving user owns each row, and `VoiceDeskRest.state` filters on `OwnerId = current user`. A lookup can't use `ControlledByParent`.
  - `Voice_Desk_Presence__c` (Hierarchy custom setting) with `Last_Seen__c` (DateTime).
  - Both permission sets gain CRUD on the line object (no View All), FLS on every field, and class access to `VoiceDeskRest` and `VoiceDeskBridgeController`.

- [ ] **Step 1:** Write the metadata. The object description reads "Live call transcript lines forwarded from the Service Console voice toolkit."
- [ ] **Step 2:** Deploy the objects and permission sets:
  `sf project deploy start -o jdo-oe0sdd -d force-app/main/default/objects/Voice_Transcript_Line__c -d force-app/main/default/objects/Voice_Desk_Presence__c --json`.
  Expect `Succeeded`, 0 component errors. Deploy the permission sets in Task 2, together with the classes they grant.
- [ ] **Step 3:** Commit `feat(voice): transcript line store and desk presence setting`.

### Task 2: Apex: bridge controller and desk REST

**Files:**
- Create: `force-app/main/default/classes/VoiceDeskBridgeController.cls` (+ meta), `VoiceDeskBridgeControllerTest.cls`
- Create: `force-app/main/default/classes/VoiceDeskRest.cls` (+ meta), `VoiceDeskRestTest.cls`

**Interfaces:**
- Consumes: the Task 1 objects.
- Produces:
  - `@AuraEnabled public static Integer saveLines(String linesJson)`:
    - input is a JSON array of `{ eventId, voiceCallId, role, text, at }`;
    - unescapes HTML entities and skips blank text;
    - upserts on `Event_Id__c`;
    - returns the number of rows saved;
    - throws `AuraHandledException` if the VoiceCall isn't readable by the user.
  - `@AuraEnabled public static void heartbeat()` upserts `Voice_Desk_Presence__c.getInstance(UserInfo.getUserId())` with `Last_Seen__c = now`.
  - `@RestResource(urlMapping='/voice/*') global with sharing class VoiceDeskRest`:
    - `@HttpGet state()` reads `?after=<epoch ms>` and returns:
      `{ work: { id, status, voiceCallId } | null, ended: Boolean, consoleAlive: Boolean, lines: [{ id, role, text, at }] }`.
    - The work is the user's newest `AgentWork` in `Assigned`/`Opened` whose `WorkItemId` is a VoiceCall. If there is none, it's the newest one `Closed` in the last 10 minutes, with `ended=true`.
    - `consoleAlive` is true when `Last_Seen__c` is within 10 s.
    - Lines are those with `Spoken_At__c > after`, in ascending order, limit 200.
    - `@HttpPost answer()` publishes `Voice_Desk_Command__e(Action__c='accept', Work_Id__c=<newest Assigned voice work or null>, User_Id__c=current user)` and returns `{ success, workId }`.

- [ ] **Step 1: Write the failing tests.**
  - `VoiceDeskBridgeControllerTest`:
    - `saveLinesStores`: 1 line, then `Line_Text__c == 'Hi & hello'` for input `'Hi &amp; hello'`.
    - `saveLinesIsIdempotent`: saving the same `eventId` twice leaves 1 row.
    - `saveLinesSkipsBlank`: `text:''` gives 0 rows and a return of 0.
    - `heartbeatSetsLastSeen`: `Last_Seen__c` is not null.
  - `VoiceDeskRestTest`:
    - `stateWithoutWork`: status 200, `work == null`, `lines.size() == 0`.
    - `stateConsoleAliveAfterHeartbeat`: `consoleAlive == true`.
    - `answerPublishes`: status 200.
  - Create the VoiceCall test data with the minimum required fields. If the org rejects VoiceCall DML in tests, the `saveLines` tests mock the readability check through a `@TestVisible` seam, and the plan step notes that.
- [ ] **Step 2:** Run `sf apex run test -o jdo-oe0sdd --tests VoiceDeskBridgeControllerTest --tests VoiceDeskRestTest --synchronous --json`. Expect a failure because the classes don't exist yet.
- [ ] **Step 3:** Implement both classes.
- [ ] **Step 4:** Deploy the classes and both permission sets with `--test-level RunSpecifiedTests --tests VoiceDeskBridgeControllerTest --tests VoiceDeskRestTest --json`, then rerun the tests. Expect all 7 to pass.
- [ ] **Step 5:** Commit `feat(voice): bridge controller and /voice REST for the desk`.

### Task 3: Cleanup job

**Files:**
- Create: `force-app/main/default/classes/VoiceTranscriptCleanup.cls` (+ meta), `VoiceTranscriptCleanupTest.cls`

**Interfaces:**
- Produces:
  - `public class VoiceTranscriptCleanup implements Schedulable, Database.Batchable<SObject>`, which deletes `Voice_Transcript_Line__c` rows with `CreatedDate < LAST_N_DAYS:7`;
  - `public static String scheduleDaily()`, which schedules it at 03:00 under the name `Voice transcript cleanup` and returns the job id.

- [ ] **Step 1:** Write the test `deletesOldKeepsNew`. Insert 2 lines and set one `CreatedDate` to 8 days ago with `Test.setCreatedDate`. Run the batch inside `Test.startTest`/`stopTest`. Expect 1 row left.
- [ ] **Step 2:** Run it. Expect a failure.
- [ ] **Step 3:** Implement the class.
- [ ] **Step 4:** Deploy with RunSpecifiedTests and expect a pass. Scheduling `scheduleDaily()` in the org needs the user's approval, so ask before running it.
- [ ] **Step 5:** Commit `feat(voice): daily cleanup of transcript lines`.

### Task 4: Production console bridge

**Files:**
- Modify (rewrite): `force-app/main/default/aura/voiceDeskBridge/voiceDeskBridge.cmp`, `voiceDeskBridgeController.js`, `voiceDeskBridgeHelper.js`

**Interfaces:**
- Consumes: `VoiceDeskBridgeController.saveLines`, `heartbeat`, and `Voice_Desk_Command__e`.
- Behavior the spike proved, now kept on purpose:
  - Set `controller="VoiceDeskBridgeController"`.
  - **Answer:**
    - On `accept`, call `getAgentWorks()` and match by the first 15 characters of the work id. If nothing matches, use the first work that isn't engaged.
    - If no work exists, hold the request for 120 s and accept on the next `lightning:omniChannelWorkAssigned`.
    - Track accepted work ids, and never call `acceptAgentWork` twice for the same id.
  - **Transcript:**
    - Register `addConversationEventListener('TRANSCRIPT', …)`, retrying every 1 s up to 10 times.
    - Map the event to `{ eventId: d.id, voiceCallId: d.callId || lastAssignedWorkItemId, role: d.sender.role, text: d.content.text, at: d.serverReceivedTimestamp || d.clientSentTimestamp }`. The VoiceCall comes from the latest `omniChannelWorkAssigned` `workItemId` when `callId` is a vendor key and not a record id; `callId` was a record id in the spike.
    - Batch lines and flush every 500 ms through `saveLines`.
    - If a flush fails, keep the lines and retry up to 3 times.
  - **Heartbeat:** call `heartbeat()` on init and every 5 s.
  - **Display:** the utility shows a 5-line status (listening, last command, last line, last error) under the heading "Voice Desk".

- [ ] **Step 1:** Rewrite the three files. Aura has no unit-test harness in this repo, so Task 7 verifies the bridge on a real call.
- [ ] **Step 2:** Deploy `-d force-app/main/default/aura/voiceDeskBridge --json`. Expect `Succeeded`.
- [ ] **Step 3:** Commit `feat(voice): production Voice Desk console bridge`.

### Task 5: Desk voice client and pure logic

**Files:**
- Create: `uiBundles/ReactRetail/src/atlas/voiceDesk.ts`, `uiBundles/ReactRetail/src/atlas/voiceDesk.test.ts`

**Interfaces:**
- Produces:
  - `type VoiceLine = { id: string; role: 'Agent' | 'Caller' | 'Other'; text: string; at: number }`
  - `type VoiceState = { work: { id: string; status: string; voiceCallId: string } | null; ended: boolean; consoleAlive: boolean; lines: VoiceLine[] }`
  - `function parseVoiceState(raw: unknown): VoiceState | null` is a type guard plus mapping: role `Agent` becomes Agent, `EndUser` becomes Caller, anything else becomes Other. Text is HTML-unescaped.
  - `function mergeLines(previous: VoiceLine[], incoming: VoiceLine[]): VoiceLine[]` dedupes by `id` and sorts by `at`.
  - `type DeskMode = 'scripted' | 'offer' | 'live' | 'ended' | 'no-console'`
  - `function deriveDeskMode(state: VoiceState | null): DeskMode`:
    - null or no work → `'scripted'`;
    - `Assigned` and `!consoleAlive` → `'no-console'`;
    - `Assigned` → `'offer'`;
    - `Opened` → `'live'`;
    - `ended` → `'ended'`.
  - `function useVoiceDesk(): { mode: DeskMode; lines: VoiceLine[]; notice: string; answer: () => Promise<void> }`:
    - polls `GET /services/apexrest/voice/state?after=<last at>` through `createDataSDK().fetch`;
    - polls every 1000 ms in `offer`/`live`, every 4000 ms otherwise;
    - keeps the lines when a poll fails and sets `notice` to "Live transcript paused, retrying.";
    - `answer` POSTs `/voice/answer`.

- [ ] **Step 1: Write the failing tests** in `voiceDesk.test.ts`:
  - `parseVoiceState maps roles`: `EndUser` → `Caller`, `Agent` → `Agent`, `IVR` → `Other`.
  - `parseVoiceState rejects junk`: `parseVoiceState({}) === null`.
  - `mergeLines dedupes and orders`: inputs with a repeated id and out-of-order `at` give unique ids in ascending order.
  - `mergeLines unescapes`: `'Hi &amp; hello'` → `'Hi & hello'`. The unescape lives in `parseVoiceState`, so the test goes through it.
  - `mergeLines keeps previous on error`: `mergeLines(prev, [])` deep-equals `prev`.
  - `deriveDeskMode`: one `it` per mode, covering scripted, no-console, offer, live and ended.
- [ ] **Step 2:** Run `npm run test -- run src/atlas/voiceDesk.test.ts`. Expect a failure because the module isn't found.
- [ ] **Step 3:** Implement `voiceDesk.ts`.
- [ ] **Step 4:** Run the tests and expect them to pass.
- [ ] **Step 5:** Commit `feat(desk): voice desk client and mode logic`.

### Task 6: Desk UI wiring, replacing the spike hook

**Files:**
- Modify: `uiBundles/ReactRetail/src/atlas/retailLiveAssist.tsx`. Remove `RealCallSpike`, `voiceFetch` and `isVoiceState`, the `createDataSDK` import if unused, and the spike `onClick` POST.
- Modify: `uiBundles/ReactRetail/src/atlas/retailWorkbench.tsx:77-80`
- Test: `uiBundles/ReactRetail/src/atlas/retailLiveAssist.test.tsx` (create)

**Interfaces:**
- Consumes: `useVoiceDesk`, `VoiceLine` and `DeskMode` from Task 5.
- Behavior:
  - **Workbench:** call `useVoiceDesk()` once in `retailWorkbench.tsx` and pass `voice` down.
    - `mode === 'scripted'`: today's code path, untouched.
    - `offer`: the banner shows "Incoming call", and Answer calls `voice.answer()` and then the existing `answer()`.
    - `no-console`: the banner shows "Open the Service Console to take calls", with Answer disabled.
    - `live`/`ended`: render `LiveAssist` with `real={voice}`, even if `?call=` is already set.
  - **`LiveAssist` with `real`:**
    - the transcript lists `real.lines` labeled "Joshua" (Caller) or "Sarah" (Agent);
    - `q1` counts as heard once there is ≥1 Caller line, and `q2` once there are ≥2;
    - `heardText` is the Caller lines' text;
    - no "Play caller line" button;
    - the header subtitle reads "Live call" instead of "Recording-safe simulation";
    - `ended` shows "Call ended" next to End call.
  - Facts, the suggestion and wrap-up are unchanged and still built from Data 360 and CRM.

- [ ] **Step 1: Write the failing tests** with Testing Library and mock `useVoiceDesk` and the data readers:
  - `scriptedModeUnchanged`: with mode `scripted`, the banner says "Incoming call · Joshua U James" and no "Open the Service Console" text appears.
  - `noConsoleDisablesAnswer`: the Answer button is disabled and the message is shown.
  - `realLinesRender`: two Caller lines and one Agent line render in order with the labels Joshua/Sarah, and no "Play caller line".
  - `realModeWinsOverScriptedCall`: with `?call=<LIVE_CALL.accountId>` and mode `live`, real lines show and the scripted `data-line="q1"` doesn't.
  - `suggestEnabledAfterTwoCallerLines`: the "Suggest a reply" button is enabled with 2 Caller lines and the mocked Data 360 change.
- [ ] **Step 2:** Run `npm run test -- run src/atlas/retailLiveAssist.test.tsx` and expect a failure.
- [ ] **Step 3:** Implement the changes.
- [ ] **Step 4:** Run `npm run test -- run`, `npm run lint` and `npm run build:atlas`. Expect everything to pass, 0 lint errors and a build to `ReactRetailV2/dist`. Run `usspell.py` on the changed files and expect 0 findings.
- [ ] **Step 5:** Commit `feat(desk): answer and stream real voice calls in the live panel`.

### Task 7: Deploy, verify on a real call, retire the spike

**Files:**
- Delete (destructive manifest): `Voice_Desk_Line__c`, permission set `Voice_Desk_Spike`, `VoiceBridgeRest` and `VoiceBridgeRestTest`, all spike-only.
- Keep: `Voice_Desk_Command__e`, the `voiceDeskBridge` utility bar entry and the General Voice queue membership. The design reuses all three, and the user decides on the membership separately.

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1:** With the user's go-ahead, deploy `ReactRetailV2` (`sf project deploy start -o jdo-oe0sdd -d force-app/main/default/uiBundles/ReactRetailV2 --json`). Expect `Succeeded`.
- [ ] **Step 2:** Run the real-call check with `/tmp/vspike/call.sh`, the Mac dial that the user approved earlier; confirm again before dialing. Hard-reload the console and check that Omni shows Phone - Available. Then:
  - (a) Click Answer in the desk *before* the offer, and confirm the AgentWork becomes `Opened` once the offer arrives.
  - (b) Confirm each caller line appears in the desk within 3 s, with no duplicates (`SELECT Event_Id__c, COUNT(Id) FROM Voice_Transcript_Line__c GROUP BY Event_Id__c HAVING COUNT(Id) > 1` returns 0 rows).
  - (c) Close the console tab, and confirm the desk shows "Open the Service Console to take calls" within 10 s on the next offer.
- [ ] **Step 3:** Run one UC-15 scripted take (`make-video.sh` in `Demo_Seeds/connected_experiences/uc15/video`) with no real call. Expect the same 14 cues, 0 overruns and 0 late clips as in `/tmp/takes.log`.
- [ ] **Step 4:** With the user's go-ahead, delete the spike-only metadata with a destructive manifest from a throwaway DX project. That's needed because `_shared` breaks `sf project delete source`.
- [ ] **Step 5:** Commit `chore(voice): retire spike bridge pieces`. Don't push until the user says so.
