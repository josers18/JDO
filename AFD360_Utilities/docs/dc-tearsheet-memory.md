# DC_Tearsheet: Latest Updates from Agent Memory

The **AI Summary** header on the Account page (flexipage `FINS_PersonAccount_Retail_Banking_Starter`) is the
`DC_Tearsheet` prompt template. Version 16 adds a **LATEST UPDATES** section that shows what the customer told
`Customer_Context_Agent`, taken from Agent Memory. Verified in finsdc3 (`jdo-gj9q5q`) on 2026-12-29.

## Pieces

| Piece | Where | What it does |
|---|---|---|
| `AgentMemoryRead` | Apex invocable (`salesforce/force-app/main/default/classes`) | Read-only. Input `accountId`; outputs `memoriesText`, `count`, `status` (`OK`, `EMPTY`, `UNAVAILABLE`, `INVALID_INPUT`). Reads `Customer_Context_Agent` memory. |
| `DC_Tearsheet_Memory_Updates` | Prompt flow (`salesforce/force-app/main/default/flows`), API 62, Active | Trigger `PromptTemplateType://einstein_gpt__recordSummary`, input `objectToSummarize` (Account). Calls `AgentMemoryRead` with `$Input.objectToSummarize.Id`. On `OK` it appends the notes (newest first, each with its saved date) to `$Output.Prompt`; otherwise it appends a "no recent notes" line with the status. |
| `DC_Tearsheet` **v16** | Prompt Builder, template id `0hfam000002SjvVAAS`, version id `3vNiw0000003C4fEAE` | **Active.** Built from v12. Adds the flow as a data provider and the section below. |

Data providers on the template are now `flow://DC_Consolidated_Oppty`, `flow://DC_Tearsheet_Memory_Updates` and the
data graph `Account_DataGraph`.

## What v16 adds

- Under DATA CONTEXT, after the Consolidated Opportunities line: `Latest Customer Updates (from Agent Memory):` plus the
  `Flow.DC_Tearsheet_Memory_Updates` chip.
- A `# 🆕 LATEST UPDATES` section **right after the Customer Profile block**, before FINANCIAL HEALTH OVERVIEW. Its
  instruction: up to 3 bullets, newest first, each starting with its date, one short sentence, said to come from the
  customer's own conversations with the bank's assistant; one line saying so when there are no notes; never invent
  updates, dates or details.

Nothing else in the template changed. v12 (the version this was built from) is kept, inactive.

## Verification

Generated through the Prompt Template Generations API against the active version, for Amanda B Hernandez
(`001am00002AYPnPAAX`):

```bash
sf api request rest "/services/data/v67.0/einstein/prompt-templates/DC_Tearsheet/generations" -o jdo-gj9q5q -X POST -b @gen.json
# gen.json: {"isPreview":false,"inputParams":{"valueMap":{"Input:Account":{"value":{"id":"001am00002AYPnPAAX"}}}},
#            "additionalConfig":{"applicationName":"PromptBuilderPreview"}}
```

Use `Input:Account`; `Input:objectToSummarize` fails with "Invalid input value: null for item Input.Account".

Result: **pass.** LATEST UPDATES came right after the profile and read "Saved notes from December 28 report a new job in
Denver, a planned move there in March, and work travel about twice monthly, primarily to Chicago and Austin." The
Growth Opportunities and RM Talking Points sections also used the Denver move and the trips. A Prompt Builder preview on
Nigel E Morris showed his Denver job note and two December 18 investment notes. This proves a prompt flow can call an
Apex action and resolve `$Input.objectToSummarize.Id`.

Not seen yet: the `EMPTY` and `UNAVAILABLE` branches inside the template, and the section on the Account page itself.

Known limits:

- The model dated Amanda's single bullet "Dec 29, 2026" although the notes were saved December 28. The instruction asks
  for the note's date; check this on a customer with several dated notes.
- The Customer Profile block still shows `**Tenure` and `*** Details` markdown artifacts. They were already in v12.
- The Prompt Builder preview's Record Name search didn't return Amanda (typed "Amanda", "Amanda B Hernandez" and
  "Hernandez"). Use the generations API above to test her.

## Prompt Builder quirks (changing the template)

The template can't be edited from source. Metadata retrieve of it fails, `GenAiPromptTemplate*` isn't queryable by
SOQL or the Tooling API, and the REST read (`GET /services/data/v67.0/einstein/prompt-templates/DC_Tearsheet`) shows
content but has no list-versions or create-version call. Published versions are immutable, so every change is a new
version made in the Prompt Builder editor
(`/lightning/setup/EinsteinPromptStudio/0hfam000002SjvVAAS/edit?c__versionId=<version id>`).

- **Save as a New Version is slow and gives no feedback.** After Save As → Save as a New Version the page stayed on the
  old version with no dialog for 15 s or more. Versions then appeared in the version list over about five minutes
  (v13 8:44 PM to v16 8:49 PM, after two clicks and opening the version menu), and the page jumped between them. v13–v15
  were duplicates and were deleted. After one click, wait, then open the version dropdown and look before clicking again.
  Don't switch versions while it is saving.
- **A dead merge field blocks saving.** v9 had an `Input.Account.MISSINGFIELD__` chip (an Occupation line) and Save as a
  New Version failed with "These field(s) haven't been defined or don't exist for Input.Account (Account)". The error
  dialog appears late and blocks clicks until closed. Fix the chip in the source version first (v12 has it fixed).
- **Deleting a merge-field chip corrupts the editor.** Backspace over a chip turns it into raw text such as
  `{!$Input:Account.MISSINGFIELD__}` and merges lines. Reload the page to discard unsaved edits.
- **Safe edits:** click to the right of a line, press End, Enter, and type plain text; `# ` at the start makes a
  heading, and `---` stays plain text (it renders as a rule). To add a data provider, Insert Resource → Flows → pick the
  flow, which drops a chip at the cursor. Check for a doubled chip after an interrupted run.
- **Delete Version** asks for confirmation and removes only the open version. Check the header (`Version N`) first. The
  active version has no Delete button.
- **Activating** is a separate step (Activate in the top bar). Saving a new version doesn't activate it.

## Related

- [architecture.md](architecture.md): Memory module and the Beacon read plane.
- Root [CHANGELOG.md](../../CHANGELOG.md).
