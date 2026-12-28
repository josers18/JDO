# Snowflake task review, December 28, 2026

**Both affected tasks recovered.** The account-wide review of `SFDC_DC_TECH_ARCH` found six failed executions across two tasks in `DATA_JEDAIS.FINS__PUBLIC`. No additional failures appeared in the recent task history check.

## Scope and counts

The 30-day snapshot covers scheduled times from November 28 at 09:59:03.689 ET through December 28 at 09:59:03.689 ET, excluding the end point. It includes manual task executions.

| Account Usage snapshot | Count |
| --- | ---: |
| Recorded executions | 44,632 |
| Succeeded | 44,626 |
| Failed | 6 |
| Success rate | 99.987% |

Account Usage had not yet recorded the graph recovery when queried. Information Schema showed that run succeeded. All 371 executions returned by the overlapping six-hour check succeeded. Adding those runs to the snapshot would double-count executions. The procedure log recorded 15 failed graph attempts and five exhausted retries across the same five weekly failures.

## Weekly relationship graph

`TASK_WEEKLY_SYNTH_RELATIONSHIP_GRAPH` failed November 30 and December 7, 14, 21 and 28. Each run exhausted three attempts. The last successful scheduled run was November 23.

The owner of `SP_GENERATE_SYNTH_RELATIONSHIP_GRAPH(DATE)` was `SYSADMIN`. This owner-rights procedure uses `write_pandas` to recreate staging. The role lacked CREATE TABLE on the schema, causing error 003001 (42501).

On December 28, the operator restored ownership of this procedure alone to the documented `ACCOUNTADMIN` role with COPY CURRENT GRANTS. No schema grants, procedure code or schedules changed. One manual execution of the existing task ran through its retry wrapper and succeeded at 09:52 ET. The generator replays elapsed weeks, so one current run covered the missed weeks. The next scheduled execution was January 4, 2027 at 03:05 ET.

| Recovery check | Result |
| --- | ---: |
| Distinct source accounts covered | 36,780 of 36,780 |
| Relationships before / after | 105,566 / 106,423 |
| Net new relationships | 857 |
| Rows processed by MERGE, including updates | 38,723 |
| Missing prior keys / missing staged keys | 0 / 0 |
| Duplicate relationship keys | 0 |

The comparison used Snowflake Time Travel at 09:51 ET before recovery, with keys on ORG_ID, SRC_ACCOUNT_ID, DST_ACCOUNT_ID and EDGE_TYPE. The account check compared distinct source IDs against eligible Salesforce IDs in V_ACCOUNT_ANCHORS.

**Before redeployment**, compare the live procedure definition with the [generator source](../../Snowflake_Synth_RelationshipGraph/procedures/sp_generate_synth_relationship_graph.py). The live version retains manually added relationships. The main-branch version reviewed on December 28 deletes links absent from staging. Reconcile that difference before replacing the procedure. Confirm the intended owner after deployment and verify the next scheduled run.

## Daily book holds

A manual execution of `TASK_DAILY_UC16_BOOK_HOLDS` failed December 7 at 15:43 ET because SYSADMIN lacked UPDATE on FINANCIAL_TRANSACTIONS. The replacement task uses a transactional insert and delete for the demo deposits. A manual run succeeded at 15:46 ET, followed by 21 successful daily runs through December 28. No additional permission change or replay was needed.

See the [monitoring runbook](PROCESSES.md#monitoring) for repeatable checks.
