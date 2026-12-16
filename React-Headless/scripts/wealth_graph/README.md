# Relationship data for Wealth, Commercial, Retail and Lightning

The JDO demo uses a tagged initial set of synthetic relationships between existing Salesforce account IDs. No CRM record is edited. The graph stores each link in one direction. The V2 and Lightning networks read both directions and identify simulated roles in the path details.

| Snowflake edge | Source → destination | Count |
| --- | --- | ---: |
| PARENT_OF | Wealth client → adult retail client | 48 |
| TRUSTEE_OF | Person or professional firm → family trust | 3 |
| BENEFICIARY_OF | Adult child → family trust | 3 |
| CPA_FOR | Professional firm → wealth client | 48 |
| ATTORNEY_FOR | Professional firm → wealth client | 24 |
| ESTATE_PLANNER_FOR | Professional firm → client or trust | 28 |
| BUSINESS_PARTNER | Existing company owner → peer | 24 |
| EXECUTIVE_AT | Partner → same commercial company | 24 |

The family cohort uses matching surnames and a 23–38 year age gap. The children are at least 25 on December 14, 2026. Matching names, ages and industries provide plausibility for the simulation only. They cannot establish kinship, a credential, a client engagement or legal authority. The existing Blake trust trustees remain sourced from Salesforce. Seed confidence uses the table floor of 30 as a placeholder. WealthGraph omits that score for demo roles.

## Initial 202-link batch

Use the authorized Cumulus Snowflake connection to run `verify.sql` against `DATA_JEDAIS.FINS__PUBLIC`. The batch identifier is `wealth_v2_demo_01` in the JSON metadata. Only run `seed.sql` for a missing batch, after checking the audience. It uses a single guarded INSERT. A preexisting tag, conflicting natural key or record ID, unexpected count or self-link blocks the insert. The account view is live and the candidate cohort can change. Keep the existing rows when repeating the demo.

The deployed Snowflake generator inspected on December 14, 2026 preserves pinned rows. The sibling generator in source control still contains a delete for links absent from its weekly staging table. Reconcile that difference before redeploying the procedure. Verify the tagged rows after a refresh. No change to the weekly procedure or its schedule is required for the current deployment.

Snowflake federation feeds `BT_Synth_Relationship_Graph__dlm`. Advisor desk → WealthGraph rechecks endpoint visibility in CRM. A filter can match either step of a path and returns only networks reachable from the selected book or group.

## All-account extension

On December 15, 2026 the JDO roster contained 36,251 Salesforce accounts. The additional `jdo_network_demo_02` batch inserted 66,823 links. Together the two batches contain 67,025 unique relationships. Each account has at least two distinct neighbors. Existing referrals, ownership signals, and CRM contact roles are separate from these counts.

| Scenario | New links | Count |
| --- | --- | ---: |
| Household and advisory | Tax, legal and estate planning firms | 17,330 |
| Family | Parent to adult child | 957 |
| Retail | Current or former employer | 21,461 |
| Retail | Customer to merchant | 21,461 |
| Commercial | Supplier to customer | 2,504 |
| Commercial | Logistics provider to shipping client | 1,577 |
| Commercial | Business service provider to client | 1,533 |

The seed uses deterministic assignments within industry and age pools. Employment, purchases and commercial roles are fictional. The simulation creates no transactions, income records, legal appointments or actual customer relationships.

Run `verify_all.sql` to check existing coverage. `all_accounts.sql` builds temporary tables and previews the assignments. `insert_all.sql` is the guarded write step and requires the same session as the preview. It checks the approved cohort fingerprints, two-neighbor minimum, endpoint validity, existing batch tags, record IDs and natural keys. A changed roster requires a fresh review. The deployed generator preserves these rows under the same conditions as the first batch.

## Checking the UI

Open **Network** in Commercial or Retail V2, or **Advisor desk → WealthGraph** in Wealth V2. Select an account and compare the path with its record-level **Network** tab. The same rules apply to **Account Relationship Network** on an assigned Lightning page. Review the [operator guide](../../docs/ACCOUNT_RELATIONSHIP_NETWORK.md) for filtering and visibility rules.

The two-neighbor minimum applies to the seed roster. CRM visibility, active role checks and the selected filter can reduce the number shown. Customer colors come from open or active financial accounts. No seed flag or confidence score establishes customer status.

The local `sync-network.mjs` script generates the shared Lightning graph logic. It makes no Snowflake calls or writes.

## What the seed changes

Seed rows supply scenario paths only. To verify a cohort, inspect the source in **All paths**. Compare **Company structure** and **CRM contacts** with Salesforce separately. Reseeding cannot grant CRM access, change household record types, confirm a customer or supply financial balances.

The graph computes [relationship influence](../../docs/NETWORK_DIAGRAMS.md#relationship-influence) from eligible Salesforce products at display time. The December 15 KPI update required no additional Snowflake writes. See the [artifact inventory](../../artifacts.md) for the generated Lightning module and V2 outputs.
