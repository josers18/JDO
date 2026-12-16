# Q&A Calibration (Tableau Next testing center)

Q&A Calibration (`/tableau/q-a-calibration/questions?agentId=<0Xx…>` and `/batchRegression`) lets you add test questions for an Analytics agent, mark each answer Verified/Inaccurate, and group verified questions into regression suites. **None of this is in the published AMF spec.** What follows comes from the app bundle (`analytics_semantic_model:testingCenterContainer`) plus a live round trip on `jdo-gj9q5q` (2026-12-16).

Confidence labels: **[captured]** = request body recorded from the UI and replayed result confirmed; **[bundle]** = route/schema seen in the JS bundle only; **[probed]** = REST method probe only. The REST routes table is its own live test (see that section).

## Data model

```
utterance (1pM…, apiName X<uuid_with_underscores>)
  → interaction (1YC…)   one agent run of the utterance, holds the answer
    → classification (1a5…)   status: New | NeedsValidation | Verified | Inaccurate | Regression
regression test suite (9Mw…, apiName = dev name) → N utterances
```

Agent type is `CONCIERGE`. The agent's API name for suites is `AnalyticsAgentConcierge`; its record id (`0Xx…`) is used for the interaction `agent` field and list filters.

## Public REST routes (`/services/data/v66.0/ssot/tableau/…`)

Tested live on `jdo-gj9q5q` with `sf api request rest` / curl (2026-12-16). **Create → verify → delete works entirely over REST; suite create does not.**

| Route | Result |
|---|---|
| `GET analytics-full-interactions?limit=&offset=&agentId=&agentType=CONCIERGE` | **Works.** Returns `{items:[{analyticsClassification, analyticsUtterance}], pagination:{count,total,totalByClassification,nextOffset,…}}`. `orderBy` must be `"<column> ASC\|DESC"` (default `lastModifiedDate ASC`); an empty `orderBy=` is a 400. `fetchInteractions=true` on the list is a 400 ("can only be fetched for one semantic model at a time"); the model-selector param name was not found. |
| `GET analytics-full-interactions/{utteranceApiName}[?fetchInteractions=true]` | **Works.** One item. A deleted/unknown apiName returns a 500 `Unexpected Error`, not a 404. |
| `POST analytics-utterances` | **Works.** Body is the bare collection, no wrapper (Aura wraps it in `analyticsUtteranceCollection`). Response `{items:[{agentId, agentType, apiName, id, source:{apiName,id,label,type:"Sdm"}, userUtterance, utteranceSourceType, createdBy, …}]}`. A classification is created with `status:"New"` but **no interaction and no agent run**. |
| `PUT analytics-interactions/{classificationId}` | **Works.** `{id}` is the **classification id** (`1a5…`), not an interaction id. Body is the inner `analyticsInteractionWithClassificationInputRepresentation` object (see below). Creates the interaction and sets the status. |
| `DELETE analytics-utterances?ids=<utteranceApiName>` | **Works** (204, no body). The param is **`ids`** but the value is the utterance **apiName** (`X…`). `utteranceApiNames`, `apiNames`, `apiName`, `utteranceApiName`, `names`, `utterances` and a JSON body all return 400 "Utterance apiNames cannot be null or empty". Deletes the classification and interaction with it. |
| `POST analytics-regression-test-suites` | **Not usable.** Declared (`PUT/PATCH/DELETE` reply "Allowed are GET,HEAD,POST") but POST returns 405 `HTTP method not allowed.` for every body, including `{}` and the captured Aura `input`, on v66.0 (v65.0 same, v67.0 404). Create suites through the Aura action. |
| `GET analytics-regression-test-suites` | **Works.** `{items:[], pagination:{total,totalByClassification}}`. |
| `analytics-utterances/validate` (POST) | **[bundle]** not tried. |

Not found over REST: suite delete, suite run/re-run/cancel, run detail. The UI uses the Aura actions below. The suite auto-runs on creation. Suite delete over REST was not probed because no suite route with an id/name was found; `DELETE` on the collection is 405.

### REST bodies

Create question:

```json
{"analyticsUtterances":[{"userUtterance":"…","agentType":"CONCIERGE","utteranceSourceType":"MANUAL","modelApiName":"Financial_Accounts","agentId":"0Xxam000000tsvpCAA"}]}
```

Verify / classify (`PUT analytics-interactions/1a5…`), same shape as the Aura param without the wrapper key and without `classificationId`:

```json
{"interaction":{"analyticsUtteranceId":"1pM…","agentUtterance":"…","agentInteractionData":"<JSON string>","error":"","agent":"0Xxam000000tsvpCAA","sessionInteraction":"","origin":"TestingCenter","sources":[]},
 "classification":{"analyticsUtteranceId":"1pM…","status":"Verified","classificationReason":[],"expectedResult":""}}
```

**Re-classifying a question that already has an interaction** (e.g. NeedsValidation → Verified after the UI ran it): the PUT above fails with "Analytics interaction X is associated with classification Y. The same interaction id should be reused…" unless the body sets **`classification.analyticsInteractionId`** to the existing `1YC…` id (from `analytics-full-interactions/{apiName}`). Putting `id` or `analyticsInteractionId` on the `interaction` object does not help.

Response `{analyticsClassification:{analyticsInteractionId:"1YC…", id:"1a5…", status:"Verified", …}}`. The server does **not** check that `agentInteractionData` belongs to the question: the probe reused another question's data and it was accepted. Build it from a real agent run if you want a meaningful Verified record.

## Running the agent on a question (getting a real answer)

REST `POST analytics-utterances` never runs the agent. To get a real `agentInteractionData`, open the question in the UI:

```
https://<lightning-host>/tableau/q-a-calibration/questions?agentId=<0Xx…>&utteranceApiName=<apiName>
```

Opening it runs the agent (about 15–25 s) through the **Agent API**, with an SFAP JWT from Aura `getSFAPLightningJwtService`:

- `POST https://api.salesforce.com/einstein/ai-agent/v1/agents/{agentId}/sessions`
- `POST …/sessions/{sessionId}/messages/stream`. This is SSE with events `PROGRESS_INDICATOR`, `INFORM`, `END_OF_TURN`. The `INFORM` event's `message.result[0].value` has `answer`, `answerArtifacts` and `visualizationMetadata`.

The first classification after the run creates the interaction (`targetEntityId` = model apiName, `targetEntityState` = `QACalibration`). `ERR_CONNECTION_CLOSED` on the stream ("Something went wrong") was a transient proxy reset; reload.

Created apiNames do **not** always start with `X`. The server prefixes `X` only when the UUID starts with a digit (`X3b7b…` vs `d04a6a5a_…`).

### Bulk verify through the UI (Playwright)

This worked for 60 questions with 4–5 concurrent tabs (`page.context().newPage()`):

1. Listen for the `messages/stream` response and read its body. Retry the page on `requestfailed`.
2. Parse `INFORM` → `answer`. Skip the question if the answer is empty or contains failure phrasing ("unfortunately", "couldn't", "not available", "skipped", "something went wrong"). Those need a human look, not a Verified stamp.
3. Wait about 7 s more. The classification cards stay `aria-disabled="true"` until the answer finishes rendering.
4. Click `.classification-card[aria-disabled="false"]` filtered by text `This example will be saved`, which is the Verified card.
5. Click the button `Mark as Verified` in the confirm panel. The status badge becomes Verified.
6. Confirm afterwards with `analytics-full-interactions` (`pagination.totalByClassification`).

`browser_run_code_unsafe` runs longer than 120 s move to the background. The result arrives as a task notification, and there is no output file to poll.

## Aura transport

The UI calls Aura, not REST. Replaying requires a browser session (frontdoor login) because the request carries `aura.token`; whether the `sf` bearer token works against `/aura` was **not tested**.

```
POST /aura?r=<n>&ui-semantic-authoring-experience-components-controllers.SemanticModel.<action>=1
Content-Type: application/x-www-form-urlencoded
message=<urlencoded JSON>&aura.context=<…>&aura.pageURI=<…>&aura.token=<session token>
```

`message` JSON shape (same for every action):

```json
{"actions":[{"id":"129;a",
  "descriptor":"serviceComponent://ui.semantic.authoring.experience.components.controllers.SemanticModelController/ACTION$<action>",
  "callingDescriptor":"UNKNOWN",
  "params":{ ... }}]}
```

Success response: `{"actions":[{"id":"…","state":"SUCCESS","returnValue":<obj|null>,"error":[]}], "context":{…}}`.

## Action bodies (`params`) — all [captured]

### createUtterances — add a test question

```json
{"analyticsUtteranceCollection":{"analyticsUtterances":[
  {"userUtterance":"How many financial accounts are there?",
   "agentType":"CONCIERGE",
   "utteranceSourceType":"MANUAL",
   "modelApiName":"Financial_Accounts"}]}}
```

The UI sends **no `agentId`** even though the REST schema allows it. The utterance `apiName` is generated server-side (`X<uuid>`). Creating a question makes a classification with status `New` and no interaction. In the UI the agent runs when the question is opened, and the first classify call creates the interaction.

### updateInteractionWithClassification — Verify / Inaccurate

```json
{"analyticsInteractionWithClassificationInputRepresentation":{
   "interaction":{
     "analyticsUtteranceId":"1pM…",
     "agentUtterance":"<agent's answer text>",
     "agentInteractionData":"<JSON STRING, ~17K chars>",
     "error":"",
     "agent":"0Xx…",
     "sessionInteraction":"",
     "origin":"TestingCenter",
     "sources":[]},
   "classification":{
     "analyticsUtteranceId":"1pM…",
     "status":"Verified",
     "classificationReason":[],
     "expectedResult":""}},
 "classificationId":"1a5…"}
```

- `agentInteractionData` is a JSON **string** (not an object) holding the agent run: `sdmApiNames, sdmLabels, sdmIds, mainContributorSource, answerStatus, explanation, query, generatedSql, data, metrics, actionContext, fullArtifacts, agentVersion, answerActions, utterance, analyticalIntent, queryIntent, userSentiment, dcObjectApiNames, dcObjectLabels, structuredSources`. Take it from the existing interaction (`analytics-full-interactions`) rather than composing it.
- Response: `{"analyticsClassification":{"analyticsInteractionId":"1YC…","analyticsUtteranceId":"1pM…","status":"Verified","id":"1a5…",…}}`.
- `status` values: `Verified`, `Inaccurate` (Inaccurate uses `classificationReason`; the reason values were not captured).

### createRegressionTestSuite

```json
{"input":{
  "label":"ZZ_CAPTURE_SUITE",
  "apiName":null,
  "description":"…",
  "utteranceApiNames":["X376717b0_95e6_4a2e_be27_a17bdbbfec9a"],
  "agentApiName":"AnalyticsAgentConcierge"}}
```

- Only **Verified** questions are offered in the dialog's "Add Tests" picker.
- `apiName:null` → server derives it from the label (`ZZ_CAPTURE_SUITE` → `ZZ_CAPTURE_SUITE`).
- Response `returnValue`: `{agentApiName, agentId, apiName, description, failedTests:0, id:"9Mw…", label, passedTests:0, testSuiteExecutionStatus:"InProgress", createdBy:{}, lastModifiedBy:{}}`. The run starts immediately; the UI then polls `getTestSuiteRunDetail` with `{"testSuiteDevName":"<apiName>"}` until Success (1 question took seconds).

### deleteRegressionTestSuites

```json
{"testSuiteDevNames":"ZZ_CAPTURE_SUITE"}
```

The UI sends a **string**, not an array (multi-select behaviour not captured; the bundle schema suggests the plural takes a list, so try an array for several). Response `returnValue:null`, state SUCCESS. Delete the suite **before** deleting its questions.

### deleteUtterances

```json
{"utteranceApiNames":["X376717b0_95e6_4a2e_be27_a17bdbbfec9a"]}
```

Response `returnValue:null`. Removes the utterance together with its interaction and classification (including Verified ones). The UI says "You can't undo this action."

## Other actions seen in the bundle — [bundle], bodies not captured

`getUtteranceByApiName`, `getAnalyticsFullInteractions`, `getAnalyticsFullInteractionByApiName`, `updateClassification({classificationId, analyticsClassificationInputRepresentation})`, `runBatchRegression({regressionV2InputRepresentation})`, `reRunRegressionTestSuite({testSuiteDevName})`, `cancelRegressionTestSuiteRun({testSuiteApiName})`, `getCalibrationSuggestion`, `getRegressionTestSuites`, `getTestSuiteRunDetail` (body captured above).

## Gotchas

- **Locked models block calibration.** A model with `lockedActions: {"EDIT":["EDIT_LOCKED"]}` (`isLocked: true`) disables Verify/Inaccurate ("You do not have permissions to classify this question or to calibrate the semantic model"), even for an admin with `TableauEinsteinAdmin`. Check `GET /ssot/semantic/models` for `isLocked` and test on an unlocked, agent-enabled model. Whether REST `PUT analytics-interactions` also respects the lock was deliberately **not** tested; treat the lock as intentional and get it lifted rather than going around it.
- Verifying a question needs the agent to have actually answered it (`answerStatus: SUCCESS` in `agentInteractionData`).
- UI automation: the datagrid row checkbox is covered by the cell, so click the **gridcell** (not the checkbox); Delete is an icon button outside the accessibility snapshot, target it with `button:has-text("Delete")`.
- Clean up test data in order: suite → question. Verify the count returns to baseline via `analytics-full-interactions?limit=1`. Questions delete over REST (`DELETE analytics-utterances?ids=<apiName>`); suites only via the Aura `deleteRegressionTestSuites`.
- `sf api request rest` printed `fetch failed` / `unable to refresh auth` when the corporate proxy intermittently reset connections to the org host (same host 200 then reset seconds apart). Retrying fixed it; the saved auth was fine. `sf api request rest -X DELETE` does not send a body, so use curl (`sf org auth show-access-token --no-prompt`) when a DELETE needs one.
- Captured raw request files contain `aura.token`; don't commit or share them.
