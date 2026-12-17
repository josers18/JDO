# Pack template and wording patterns

## Template

```markdown
# Pack_Name

## Purpose
One or two sentences: who the agent is, whom it serves (say "customer" or "client", or "employee"; our packs end with "The audience is customers: clients and prospects, not employees.") and what the pack lets it answer.

## Parameters
- account_id: the CRM Account record id of the client (18 characters, starts with 001)

## Data Needs
### needName
From <DMO>, the <rows> for the account whose <key column> equals :account_id, with <col>, <col> and <col>, most recent <date col> first. Return no records when none exist.

Limit: 10
```

Rules the matcher is strict about:

- Section order is fixed: `# Name`, `## Purpose`, `## Parameters`, `## Data Needs`.
- Each parameter is `- name: description`. Do **not** add a `{profile}` annotation to an account-keyed parameter. It fails with `INVALID_PARAM_BINDING`.
- At most 20 needs per pack. `Limit` defaults to 20.
- The Purpose sets the audience. "customer", "member" or "client" gives customers; "employee" gives employees. An internal role such as "advisor" alone does not reliably set employees, and unclear defaults to customers.
- Each need is a `### camelCaseName`, then **one prose paragraph**, then a blank line, then `Limit: N`.
- Use the exact physical column names, including `__c`. Put the DMO API name first (`From ssot__Case__dlm, …`).
- End the paragraph with `Return no records when none exist.`

## Wording patterns that compiled

| Situation | Wording |
|---|---|
| Plain filter | `the engagements whose account_id__c equals :account_id` |
| Latest snapshot only | `taking only the rows in its most recent profile_month__c` |
| Newest first | `most recent engagement_at__c first` |
| Largest first | `largest balance_usd__c first` |
| Value filter | `whose engagement_type__c is Bounced or Unsubscribed` |
| Stage name filter | `whose ssot__OpportunityStageId__c (the stage name) contains Closed` |
| Join | `From A joined to B on A.col equals B.col, the rows where A.key equals :account_id, with A.x and B.y` |
| Join through a parent row | `matched through ssot__CaseId__c`, or `equals the ssot__Id__c of the X row whose Y equals :account_id` |
| Search (not lookup) | `the brochure passages that best match :query … This is searched text, not a record lookup.` |

For joins, **qualify every column with its table name** and state the join on both sides. A join need that left the columns unqualified failed the wizard with "couldn't find data" even though the join was sound.

## Choosing a limit

| Data shape | Limit |
|---|---|
| One current row per account (snapshots, profiles) | 1 |
| Small list the agent can read whole (contacts, held-away assets) | 5 to 10 |
| Large history (trades, transactions) | 20, newest first |
| Time series of scores | 12 |

## Parameters other than `account_id`

`Lead_Context` takes `lead_id` (a `00Q…` Lead id). `Product_Knowledge` takes `query` and does a relevance search over brochure chunks. A pack can declare any parameters its needs reference.
