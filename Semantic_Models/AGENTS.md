# AGENTS.md — Semantic_Models

Context for AI coding agents working on the **Data Cloud semantic data models** built via REST for org alias `jdo-gj9q5q`. Design: `docs/superpowers/specs/2026-12-15-semantic-models-design.md`. See [README.md](README.md) for the distinct-count findings and verified overrides.

# Tech stack

- Python 3.11+, stdlib only (`urllib`, `subprocess` for the `sf` CLI), pytest.
- No `force-app/`, no Apex/LWC; models are created through the SDM REST API (v67.0; `query-sql` v66.0).

# Commands

- Offline tests: `cd Semantic_Models && python -m pytest tests -q` (no network).
- Live tests (read-only): `SDM_LIVE=1 python -m pytest tests -q`.
- `python sdm.py build | apply <Model> | verify <Model> | delete <Model> | backup | baseline`. `apply <Base>_Enriched` builds the extension.

# Conventions

- All API access goes through `sdm_lib.py` (`api`, `apply_model`, builders); POST creates, PUT replaces, DELETE is a bodiless HTTP DELETE.
- Omit `sentiment` for neutral measures; `joinType` is `AUTO`; object `filters` need `filterLogic: "1"`.
- Synonyms and rules go in `businessPreferences` as `#` lines, merged into existing text, never replacing it.
- Probe models are named `ZZ_*` and must be deleted in a `finally`; `list_models()` must show none afterwards.
- Existing models are never written; extend them with `existing/<Base>.json` and `<Base>_Enriched`. Extensions replace `businessPreferences`, so copy the base text and append.
- Descriptions are capped at 255 characters (apostrophes count +4); a cloned model over the cap fails with `data value too large`. Wrap raw measures in `AVG`/`SUM` in `SEMANTIC_VIEW`; use `COUNTD` calcs for distinct counts.
- A direct relationship between two objects that already join through a third fails with `Cyclic relationship detected`. Reach the data through the existing path.
- `GET` returns calc expressions HTML-encoded; run `html.unescape` on each `expression` before POSTing a cloned model.
- `payloads/` is generated and git-ignored; `backups/` is committed.
- Never print access tokens.
