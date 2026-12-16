# Operator guide

[Rollout evidence](ROLLOUT.md) · [Statement catalog](CATALOG.md) · [Automation](sync.cjs)

## Prepare a clean checkout

Run from `Semantic_Enrichments/` with Node.js 22 or newer, npm, and the Salesforce CLI. The offline tests use Node built-ins. For live checks, use an existing authenticated `jdo-gj9q5q` session and a compatible Playwright browser. This example installs the rollout's Playwright version outside the checkout.

```sh
node --test sync.test.cjs
node sync.cjs --check
node catalog.cjs --check

tools_dir="$(mktemp -d)"
npm install --prefix "$tools_dir" playwright@1.61.0
export NODE_PATH="$tools_dir/node_modules"
"$tools_dir/node_modules/.bin/playwright" install chromium
sf data query --target-org jdo-gj9q5q --query 'SELECT Id FROM Organization'
node sync.cjs --verify
```

The expected org ID is `00Dam00000Uo32qEAB`. The script also checks the Salesforce hostname. Stop if the identity differs. To use an installed Chrome instead, set `CHROME_PATH` to the executable. CLI authentication stays with Salesforce CLI. Never print or commit the login URL, session tokens, browser state, raw list responses or customer data.

## Review and add a rule

1. Find related statements in [the catalog](CATALOG.md) and Lightning. Check overlapping wording even when scopes differ. The manifest covers only the managed additions.
2. Inspect the [source metadata](ROLLOUT.md#discovery-and-references). A read-only example is `sf api request rest '/services/data/v68.0/ssot/semantic/models/Trades_Enriched/data-objects' -o jdo-gj9q5q`. Check the field names, grain, date semantics, currency and source links. A model or search index still needs a selectable source DMO.
3. Append one JSON object to [entries.json](entries.json). Set `object` to the exact DMO API name ending in `__dlm`, `statement` to a plain-language rule up to 1,000 characters, `tag` to one short label, and `lookup` to semicolon-separated question phrases. This runner supports object scope only. Keep Critical unchecked.
4. Run `node catalog.cjs`, inspect the diff and repeat the offline checks. Run `node sync.cjs --verify`. This prints a count of missing rules. Confirm the expected gap in Lightning before writing.
5. For an approved change run `node sync.cjs --apply`. It attempts **every missing manifest entry**. For a pilot, include only the approved pilot alongside previously verified entries. Allow one writer at a time.
6. Repeat `node sync.cjs --verify` in a fresh session. Check the newly created entry in Lightning, then run the [answer checks](README.md#check-answer-quality). Record the observed source, expected result, actual result and any disagreement.

## Verification and recovery

| Result | Action |
| --- | --- |
| Exit 0 | The requested check passed. Offline checks cover structure and catalog consistency only. |
| Exit 2 from verify | One or more entries are missing. Check scope and wording before applying. |
| Exit 1 or a timeout | Stop writes. Verify independently before retrying. A previous save may have succeeded. |
| Login or network failure | Confirm the alias with the organization query above. Check both the Salesforce API and Lightning hosts. A working CLI query alone cannot confirm Lightning availability. |
| Browser launch failure | Check the Playwright installation, browser version and executable path. On macOS an alternative is `export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`. |
| Empty picker or partial list | Wait for DMOs to load. Never fall back to All Objects. If the returned length differs from the reported total, investigate pagination before writing. |
| Duplicate, warning or configuration mismatch | Review the exact statement and scope. A disabled statement remains a match. Resolve differences manually in Lightning. |

For a stricter comparison, set `BASELINE_FILE` to a private JSON file containing the original `semanticContext` array inside an object. Each original entry must retain all returned fields, including its ID. The script checks this snapshot on initial load. Rerun verification with the same file after applying. The original private snapshot is excluded from Git. Without it, verification checks managed entries only.

## Withdraw or revise

Pause any pending apply runs. Locate the statement by exact scope and text in Lightning. Deactivate it, check its status, and retest the affected question. Remove its manifest entry if it should stay retired, regenerate the catalog and review the diff. Removing a JSON entry alone leaves Salesforce unchanged. To revise wording, edit the existing Lightning record and align the manifest before resuming. Rewording the manifest alone can create another active entry. Reverting a Git commit does not undo Salesforce writes.
