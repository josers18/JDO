# Creating a context pack

The routine used for all 19 packs. Do the steps in order. The verify step (2 to 3) is what keeps packs from failing the wizard, so don't skip it.

## 1. Pick a source

A pack needs a DMO that can be tied to one **Account id** (`001…`). Check [DATA_SOURCES_AND_GAPS.md](DATA_SOURCES_AND_GAPS.md) first. Many tables were already ruled out (synthetic ids, no account key, empty, federated source down).

Account keys seen in this org:

| Source family | Column that holds the CRM Account id |
|---|---|
| `BT_*` DMOs | `account_id__c` |
| `ssot__Account__dlm` | `ssot__Id__c` |
| `ssot__Opportunity__dlm` | `ssot__CustomerAccountId__c` |
| `ssot__Case__dlm` | `ssot__AccountId__c` |
| `Marketing_Engagements__dlm` | `account_id__c` |
| `ssot__AccountContact__dlm` | `ssot__AccountId__c` |
| `ssot__FinancialPlan__dlm` | `ssot__PartyId__c` |
| `InteractionSummary_Home__dlm` | `AccountId__c` |
| `ssot__ContactPoint*__dlm` | `ssot__PartyId__c`, matched to `ssot__Account__dlm.ssot__PartyId__c` |
| `ssot__FinancialAccount__dlm` | none directly; go through `ssot__FinancialAccountParty__dlm.ssot__AccountId__c` |
| `ssot__FinancialAccountTransaction__dlm` | `SFAccountID__c` |
| `Deposits__dlm` / `Loans__dlm` | `customerid__c` / `Customer_ID__c` |
| `CSAT_Snowflake__dlm` | `accountid__c` |
| `ssot__CampaignMember__dlm` | none; join through `ssot__AccountContact__dlm.ssot__IndividualId__c` |

## 2. Profile the columns

DMO field lists include columns that have no physical data, and empty strings count as filled. Profile before you write.

```bash
cd ACE_Context_Packs/tools
python3 -I prof.py ssot__FinancialAccount__dlm BT_Financial_Trades__dlm
```

`prof.py` prints the row count and a fill count per column. Treat these as red flags:

- A column whose fill count is 0 or tiny. Leave it out of the pack.
- A column filled on every row that returns `''` in samples. Check with `WHERE col <> ''`.
- Huge tables (millions of rows). Write the need as "most recent first" with a small `Limit`.

## 3. Check the join and the value domains

Run each of these with `tools/q.py` (import `sql`). Replace names as needed.

```sql
-- keys join to Account, and how many accounts are covered
SELECT COUNT(DISTINCT t.account_id__c)
FROM BT_Financial_Trades__dlm t JOIN ssot__Account__dlm a ON t.account_id__c = a.ssot__Id__c

-- rows per account (min, max)
SELECT MIN(n), MAX(n) FROM (SELECT account_id__c, COUNT(*) n FROM BT_Financial_Trades__dlm GROUP BY 1) x

-- real values of any column you will filter on
SELECT trade_status__c, COUNT(*) FROM BT_Financial_Trades__dlm GROUP BY 1

-- a sample row
SELECT * FROM BT_Financial_Trades__dlm LIMIT 3
```

Snapshot tables (one row per account per period) need "taking only the rows in its most recent `snapshot_date__c`". Confirm with a latest-snapshot rows-per-account query.

Rows come back as `{"data": [...], "metadata": [...]}` on success. An error is a list of `{errorCode, message}`.

## 4. Write the markdown

Copy [PACK_TEMPLATE.md](PACK_TEMPLATE.md). Use real physical column names with their `__c` suffix, filter on one parameter, and add `Limit: N`. Keep to 20 needs or fewer. Name the audience in the Purpose ("customer", "client" or "employee"), because an LLM reads it to decide whom the pack serves.

## 5. Create the Draft

`rawContent` is the markdown. `profileDmo` must be `ssot__Individual__dlm`.

```bash
python3 -I - <<'PY'
import json
name = "My_Context"
text = open("packs/My_Context.md").read()
json.dump(dict(name=name, label="My Context", dataspaceName="default",
               rawContentType="Markdown", rawContent=text,
               profileDmo="ssot__Individual__dlm"), open("/tmp/create.json", "w"))
PY
sf api request rest /services/data/v68.0/ssot/agentic/context-pack-definitions \
  --method POST --body "$(cat /tmp/create.json)" --target-org jdo-gj9q5q
```

The response shows `contextPackStatus: Draft`. The `name` and `profileDmo` can't be changed later. To rename, create a new pack and delete the old one.

## 6. Run the wizard (a person does this)

1. Data 360 Setup, **Context Packs**, open the Draft.
2. **Match Needs to Data**, then **Check for Matching Data**. Takes 1 to 3 minutes.
3. Every need should read **Ready**. For a warning, see [TESTING_AND_VALIDATION.md](TESTING_AND_VALIDATION.md).
4. When all needs are Ready, activate.
5. Associate the pack with a registered agent: UI (Agent Memory app, Agents, Context Packs tab) or `PUT /ssot/agentic/agent/{agent}/context-pack-definition-associations`. Without this no agent can read it. An `ssot__Individual__dlm` pack needs an **Enterprise Agent**, which can only be registered in the UI. See [AGENT_MEMORY_REFERENCE.md](AGENT_MEMORY_REFERENCE.md).

Never validate or activate a pack through the API unless the owner says so explicitly.

## 7. Fix and re-check

Update the text, then PUT the same body shape:

```bash
sf api request rest /services/data/v68.0/ssot/agentic/context-pack-definitions/My_Context \
  --method PUT --body "$(cat /tmp/put.json)" --target-org jdo-gj9q5q
```

**PUT on an Active pack** publishes a new version number (the pack stays Active) but only stores the new text as `draftRawContent`. `publishedRawContent` keeps the old needs. Re-run the wizard check on it and activate again. `Financial_Accounts_Context` went to version 2 this way.

## 8. Read results back

```bash
sf api request rest "/services/data/v68.0/ssot/agentic/context-pack-definitions/My_Context?dataspaceName=default" --target-org jdo-gj9q5q
```

- `GET` needs `?dataspaceName=default`.
- `draftDataNeeds` appears only after the wizard check. Each need has a status, `limits.maxItems`, `parameters` and `error`.
- The list endpoint pages. Fetch by name for packs missing from the list.

## 9. Delete a pack

`DELETE` returns 204. `sf api request rest` can't send a bodiless DELETE ("No 'mode' found in 'body' entry"), so use `curl`:

```bash
TOKEN=$(sf org auth show-access-token --target-org jdo-gj9q5q --no-prompt | grep -Eo '00D[A-Za-z0-9!._-]+')
curl -s -o /dev/null -w "%{http_code}\n" -X DELETE \
  -H "Authorization: Bearer $TOKEN" \
  "https://storm-16a17dc388fbe6.demo.my.salesforce.com/services/data/v68.0/ssot/agentic/context-pack-definitions/My_Context?dataspaceName=default"
```

List the pack ids first and confirm the name. Never print the token.

## 10. Update the docs

After a pack is Active and associated: re-export it into `packs/`, add a row to [PACK_CATALOG.md](PACK_CATALOG.md), note any new rejected source in [DATA_SOURCES_AND_GAPS.md](DATA_SOURCES_AND_GAPS.md), and add a [CHANGELOG](../../CHANGELOG.md) entry.

## Changing a DMO to support a pack

If a pack needs a field that doesn't exist on a DMO, the change is additive: new DMO field, then a field mapping from the DLO column, then (if needed) a relationship. Map the field **before** creating the relationship, or the relationship create fails with `FieldSourceTargetMap not found`. Show the plan to the owner before touching mappings, and keep every existing mapping unchanged. `Wealth_Client_Context` needed this for `ssot__PersonLifeEvent__dlm.Primary_Person_Id__c` (mapped from DLO column `PrimaryPersonId__c`, relationship to `ssot__Individual__dlm.ssot__Id__c`).
