# Wealth V2 Advisor desk

Open Advisor desk at the Atlas route `/practice`. Search the current advisor's book, select up to 50 households, or bring a comparison from Relationships. Confirm the imported selection with **Use … from Relationships**. **Entire book** clears the filter. Each group, selection, stage, scenario and checklist is stored in browser session storage under the signed-in actor and viewed advisor. Closing the tab can discard that work. Use the existing proposal dialog for an explicit Salesforce submission.

## Interpreting results

- Advisor insights uses active or stale MoneyGuidePro plans, the latest active Plaid brokerage and robo-advisor accounts, negative and declining Gong calls, UserGems departures with a liquidity flag within 180 days, CRM life events and holding concentration. Review due includes overdue plans and the next 30 days. The 20% equity screen excludes known broad equity funds by symbol. External inflows describe the outside accounts and do not prove a transfer from this bank.
- Open [WealthGraph](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactWealthV2/practice?desk=WealthGraph) to browse the current advisor’s book or selection. Choose an initial or search by name, city or ID. Select a dot to explore that account. **Back to book** restores the search.
- Each branch grows outward. Inspect a path to see its source, alternate routes and any qualifying financial accounts. Follow-up drafts stay attached to the focal account. Verify simulated roles and contact permissions before using a path for outreach.
- Read **Relationship influence** with its coverage. Expand a green household to reveal visible members. Each contributing owner counts once across paths. The selected household or client is excluded. [See the calculation](NETWORK_DIAGRAMS.md#relationship-influence).
- From a household or client, choose **Network** to start directly on that record. This view follows the signed-in user’s Salesforce access. See [network controls and customer colors](ACCOUNT_RELATIONSHIP_NETWORK.md) and the [synthetic relationship runbook](../scripts/wealth_graph/README.md).
- Rebalancing uses USD positions with a primary owner. Each position counts once. Aggregate target percentages apply to the selected holdings together. Household tasks apply the same scenario separately to each household. Positive dollar adjustments indicate a shortfall against the scenario. Holding dates can differ. Recorded changes are position fields, not daily market returns.
- Practice management separates account balances, position market values and outside assets. The figures can overlap. Revenue yield divides entered period revenue by entered managed assets. Contribution subtracts entered servicing costs. Neither calculation includes a billing ledger.
- CRM coverage uses advisor-owned account-linked tasks and meetings, plus open opportunities on accounts in the book. A scheduled event does not establish attendance.
- Onboarding prepares a task for missing items or operations review. Document checkboxes are advisor attestations. No documents are uploaded and no account is opened.
- Generate advisor brief sends evidence to the configured Wealth freeform model on request. Review model output before using it. Ask Agentforce opens the existing chat and copies a suggested question with scope IDs for review before sending.

## Integration gaps

| Need | Source contract to establish |
| --- | --- |
| Approved models | Account and mandate IDs, effective dates, asset class, target, permitted band, restrictions and approval status. The target allocation object had zero rows during inspection. |
| Historical valuation and tax lots | Financial account, security, valuation date, currency, quantity, cost basis, acquisition date and lot ID. |
| Quotes | Licensed security identifiers, timestamp, venue, currency, quote and previous close. |
| Practice reporting | Advisor and account IDs, period, billable managed assets, actual fees, allocated costs, credited share and targets. |
| Relationship expansion | Consent, trust and outside professional relationships, plus verification of synthetic ownership and referral signals. CRM roles are shown where available. |
| Operational onboarding | Application and document references, verification state, approver, assigned operations owner and submission endpoint. |
| Shared workflows | Durable group, insight outcome and application records with record-level access and audit history. |

No Snowflake schemas, Salesforce permissions, agents, ingestion mappings or external services are provisioned by the UI bundle.
