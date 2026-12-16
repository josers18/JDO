# Data 360 Semantic Enrichments

The [Lightning list](https://storm-16a17dc388fbe6.demo.lightning.force.com/lightning/n/standard-SemanticContext) in `jdo-gj9q5q` contains guidance for Data Q&A. The 54 entries in [entries.json](entries.json) target individual DMOs. They include 28 business rules, 17 search rules covering 24 index definitions, seven rules for 12 data graphs and two rules for calculated insights. Each entry has a tag and semicolon-separated lookup phrases. All are noncritical.

The automation uses the Lightning New form and reads back the list that Lightning requests. It depends on the current English beta UI and its response format. It creates missing statements only. It leaves other statements, models, indexes, retrievers and agent configurations unchanged. Mentioning a model or an index does not grant access or configure an agent to call it.

## Documentation and artifacts

- [Catalog of all 54 statements](CATALOG.md) with DMO scopes, tags and lookup phrases
- [Rollout record and Salesforce references](ROLLOUT.md) with inventory paths, model mappings and verification evidence
- [Operator guide](OPERATIONS.md) for setup, authoring, verification, recovery and withdrawal
- [Sync script](sync.cjs), [offline tests](sync.test.cjs) and [catalog generator](catalog.cjs)

## Running

From this directory, use Node.js with Playwright and its Chromium installed, plus Salesforce CLI authenticated to the alias above. Set `CHROME_PATH` to use an existing compatible Chromium executable. If using Playwright from another project, set `NODE_PATH` to that project's node_modules directory.

- `node --test sync.test.cjs` runs offline tests.
- `node sync.cjs --check` validates manifest structure offline.
- `node sync.cjs --verify` checks Salesforce without saving. Exit code 2 means entries are missing.
- `node sync.cjs --apply` creates missing entries and checks each response. Run verify again after a timeout.

The script treats whitespace and case variants as matches. Changed wording can create a second rule. Review existing rules for semantic overlap before adding or rewording anything. Run one writer at a time. The script stops on a partial list, duplicate match, wrong scope, warning, missing expected tag or lookup phrases, disabled entry or critical flag. Review any mismatch in Lightning before resuming. To withdraw an entry, locate it by statement and scope in Lightning and deactivate it.

## Check answer quality

Use the same data space, permissions and date window for Data Q&A and a reference query. Inspect the selected objects, filters and aggregation. Save verification alone does not measure answer accuracy.

| Ask Data Q&A | Look for |
| --- | --- |
| Compare actual survey CSAT with predicted satisfaction. | Separate observed scores and predictions. No estimated responses in the survey count. |
| Compare trade volume by currency on trade date and settlement date. | Separate date windows, currencies and sides. No repeated snapshots. |
| What was posted spending by currency last month? | Posting date, posted debits and separate currency totals. |
| Which customers had intent surges and what offers were accepted? | Distinguish intent and recommendations from evidence of acceptance. |
| Find evidence in the latest quarterly filing. | Confirm issuer, period and units. Avoid counting both PDF and text versions. |
