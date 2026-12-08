# Data Cloud Inventory

Generates a filterable inventory of every **Data Cloud data stream** in an org,
joined to its **DLO** (Data Lake Object) and mapped **DMO(s)**. Run it ad-hoc;
it writes two artifacts you can slice on the fly.

## Quick start

```bash
cd DataCloud_Inventory
pip install -r requirements.txt          # one-time (needs openpyxl)
python generate_inventory.py             # defaults to org alias jdo-oe0sdd
open output/data_stream_inventory.html   # or the .xlsx
```

Auth is borrowed from the Salesforce CLI — you must already be authenticated to
the target org (`sf org login web -o <alias>`). No tokens live in the script.

### Options

| Flag | Default | Purpose |
|------|---------|---------|
| `--org` | `jdo-oe0sdd` | sf org alias to inventory |
| `--out` | `output` | output directory |
| `--api-version` | `67.0` | Salesforce API version (org is v67) |
| `--workers` | `16` | parallel mapping queries |
| `--persona-rules` | `persona_rules.json` | persona + suppression rules |
| `--corrections` | `corrections/<org>.json` | collaborator corrections (see below) |
| `--from-snapshot` | — | rebuild from `output/raw_snapshot.json` without hitting the org (seconds, not minutes) |

## Outputs (`output/`)

- **`data_stream_inventory.xlsx`** — multi-sheet workbook. Every data sheet has a
  frozen header row and column **autofilter** dropdowns:
  - `Inventory` — the master Stream → DLO → DMO join (one row per stream)
  - `Customer-Facing DMOs` — one row per DMO fed by a customer-facing stream (the
    level React / headless / record pages query), with a `Ready` flag; ready DMOs
    sort first
  - `Unmapped Streams` — streams whose data flows to no DMO
  - `Suppressed Streams` — streams flagged as not customer-useful (see below)
  - `Personal Datasets` / `Business Datasets` — each persona's streams **plus**
    the shared `All` streams
  - `Needs Attention` — failed/warning last run, non-active status, or disabled
    (zero-copy streams are judged on status/enabled only — their run status is
    a stale leftover, since they query the source live)
  - `Orphaned DLOs` — DLOs in the org with no visible stream feeding them
  - `Summary by Persona` / `by Connector` / `by Category` / `by Source Object`
  - `Connectors` — per-connector rollup (stream count + source objects)
- **`data_stream_inventory.html`** — one self-contained page (no dependencies)
  with live all-column search, per-column filters, and click-to-sort headers.
  **Export CSV** / **Export Excel** download the rows currently shown (after
  search, filters, and sort). A **persona** dropdown shows one persona (incl.
  `All`) or a single tag. **Edit classifications** turns on the correction
  editor (below). Open in any browser; share as a single file.

## Personas, suppression, and collaborative corrections

Every stream is tagged with the persona(s) it serves (`Persona`, `;`-separated):

| Tag | Meaning |
|-----|---------|
| `Personal` | consumer banking **including wealth** (wealth data always applies to retail) |
| `Business` | commercial / small-business (firmographics, KYB, commercial selling) |
| `All` | generic customer / CRM / engagement data holding both — folded into both persona views |
| `Insurance`, `Platform`, `Other Industry`, `Unclassified` | outside the two banking personas |

Streams that aren't customer-useful (test, internal, initiative-specific) are
**flagged** via `Suppressed` + `Suppress Reason` — flag only, they stay listed
everywhere so you can filter on them.

Two columns sit right after the label so you can filter and edit without scrolling:

- **`Customer Facing`** — *curated*: OK to show a customer in a demo (enrichment
  datasets count). Default is Yes when the stream is not suppressed, not matched by
  `customer_facing_demote` in `persona_rules.json`, and tagged Personal / Business /
  `All`; so suppressing a stream or moving it to Platform / Insurance flips it to No
  unless you set the flag explicitly. Click the cell in edit mode to toggle (or use
  the single-row dialog / Bulk edit…). A correction is stored only when it differs
  from the default.
- **`Ready`** — *computed from the org*, not editable: mapped to a DMO, no
  attention flag (active, enabled, last run not failed — zero-copy judged on
  status only) and has records or is zero-copy. "Demo-able" and "healthy right
  now" are separate questions; filter on both for what you can put on a page today.

Classification is layered; the highest layer that speaks wins:

1. **`corrections/<org>.json`** — per-stream fixes from collaborators (persona,
   suppression and/or `customerFacing`, with `by`/`at`/`note`). **This is the shared, reviewed
   source of truth** — changes land via PR.
2. **`persona_rules.json`** — `overrides` (exact stream name), then ordered regex
   `rules` (first match on name / label / source object wins), then
   `suppress_rules` (pattern rules first, then persona rules such as
   `Platform → Internal`).

`Persona Basis` says which layer/rule fired; `Corrected By` and `Notes` carry
the correction's author and rationale.

### Correcting classifications

1. Open the HTML, click **Edit classifications**, then click any row.
2. Tick personas, toggle *Suppressed* + reason (e.g. *Initiative-specific: React
   cockpits*) and *Customer facing*, add a note, **Save**. *Revert to rules* drops a correction.
   Pending edits are highlighted and kept in your browser across reloads.
   **Mass edit like a spreadsheet:** in edit mode a checkbox column appears —
   tick rows (shift-click for a range, header box = every row currently shown,
   so filter first), then **Bulk edit…** to replace / add / remove personas,
   suppress (with reason) or unsuppress, set or clear a note, or revert all to
   rules; untouched sections are left as-is per row. Cells are editable in
   place too: click **Suppressed** to toggle, double-click **Suppress Reason**
   or **Notes** to type (Enter saves, Esc cancels; clearing the reason
   unsuppresses).
3. **Export corrections** downloads the full merged `<org>.json` (committed
   corrections + your edits). Replace `corrections/<org>.json` with it and open
   a PR. In Claude Code, the `applying-datacloud-inventory-corrections` skill
   ("new corrections" / "apply my corrections") does this for you: it picks the
   newest export from `~/Downloads`, validates it against the snapshot and
   rules, diffs it against the committed file, drops entries the rules already
   cover (stale browser edits), regenerates from the snapshot, and opens the PR.
4. After merge, regenerate (`--from-snapshot output/raw_snapshot.json` is
   enough) and click **Discard pending**.

Prefer a rule over many corrections when a whole family is wrong — edit
`persona_rules.json` and rebuild from the snapshot.

## Master column guide (`Inventory`)

`Data Stream Name`, `Data Stream Label`, `Customer Facing`, `Ready`, `Persona`,
`Persona Basis`, `Suppressed`, `Suppress Reason`, `Notes`, `Corrected By`, `Stream Status`, `Enabled`,
`Last Run Status`, `Last Refresh Date`, `Total Records`, `Last Added Records`,
`Connector Type`, `Connector Name`, `Data Source`, `Data Stream Type`, `Zero Copy`,
`Source Object`, `Refresh Mode`, `Frequency Type`, `DLO Name`, `DLO Category`,
`DLO Status`, `DLO Field Count`, `Data Space`, `Mapped DMO(s)` (`;`-separated),
`Mapping Count`, `DMO Field Count`, `Is Mapped`, `Needs Attention`, `Record ID`.

## How it works / caveats

Data comes from the Data Cloud metadata REST API (`/services/data/v67.0/ssot/*`):

1. **Streams** — paged from `/ssot/data-streams`. Each record embeds its DLO
   (`dataLakeObjectInfo`), connector, refresh config, status, and record counts,
   so the stream → DLO half of the join needs no extra calls.
2. **DMO mapping** is resolved from `/ssot/data-model-object-mappings` with a
   **forward pass** (`sourceObjectName`, CRM streams) **and a reverse pass**
   (`dmoDeveloperName`, every DMO). The reverse pass is required: non-CRM streams
   (Snowflake/Databricks/Heroku) return empty on the source-object query and
   would otherwise appear unmapped. Maps are deduped by `developerName` and
   attributed to a stream via the map name prefix (`{stream}_map_…`).
3. **DMOs** and **DLOs** are enumerated from `/ssot/metadata` for field counts
   and orphan detection. If the `DataLakeObject` entity type is unavailable,
   orphan detection is skipped (a warning is printed) and every other sheet is
   still produced.

Empty `200` responses (a valid "no mappings") and `400`s on a bad lookup key are
treated as "no results" rather than errors, so a few odd source objects/DMOs
never abort the run.

## Ad-hoc via Claude

The script is the source of truth, but you can also ask Claude to run it (it uses
the same `sf` auth) or to regenerate against a different org.
