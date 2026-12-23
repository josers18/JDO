# Account relationship network

Start from a book to choose a client, or open an individual record to inspect its connections. The native Salesforce component works independently of the React apps.

## Where to open it

| Surface | Book | Individual record |
| --- | --- | --- |
| Wealth V2 | [Advisor desk → WealthGraph](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactWealthV2/practice?desk=WealthGraph) | Relationships → household or client → Network |
| Commercial V2 | [Network](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactCommercialV2/network) | Companies → company → Network |
| Retail V2 | [Network](https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__ReactRetailV2/network) | Relationships → customer → Network |
| Salesforce Lightning | Record only | Account page with **Account Relationship Network** placed by an admin |

**View as** selects the book in React. The same banker can have the same book across apps. WealthGraph also supports a selection from the advisor desk. An individual record follows Salesforce access for the signed-in user, including visible accounts belonging to another banker.

## Explore the graph

1. In a large book, each dot represents one account. Initials group names for navigation. Select a dot, choose an initial, or search by name, city or account ID. Accounts grouped under the same initial have no implied relationship.
2. The chosen account opens with direct connections. Each icon and role describes a link from its parent. A numbered plus shows known additional paths. A plain plus loads further connections when selected.
3. Select a node to open its branch and read the supporting path. Branches grow outward while the view fits the larger graph. Shared accounts appear once. Choose a different path in the details panel when multiple routes exist.
4. **Expand all** opens the first two levels of the current filter. Keep selecting nodes to explore further. **Collapse all** returns to direct connections. In React, the selected branch can also be collapsed individually.
5. Drag nodes to reposition them, drag the background to pan, and use **Fit graph** to bring the graph back into view. **Auto arrange** clears manual positions while keeping branches open. React also supports arrow keys on a focused node.
6. Select a relationship type to inspect paths containing that type at either of the first two steps. Return to **All paths** to restore the full direct view. In React, **Back to book** restores the search. In Lightning, **Open record** opens the selected Account or Contact. In React, an ordinary Contact opens its Salesforce record in a new tab.

## Compare Network with the profile widget

Use **Company structure** for company relationships and **CRM contacts** for people. **All paths** also includes scenario relationships from Snowflake. The profile widget’s Structure view and Network each show one entry per CRM record ID. Repeated rows and reciprocal Subsidiary and Holding Company roles describe one link. Separate paths to the same record remain available in the details panel.

In one December 15, 2026 check, Structure showed four related companies and seven people. Network showed the same eleven CRM records plus two simulated advisors. Of the seven people, six were ordinary Contacts and one matched a Person Account. Compare IDs and source labels before treating a count difference as missing data.

A Contact shows its job title when available. The details include the role recorded on the relationship. Only a matching Person Contact ID links a person to an Account. Ordinary Contacts stay neutral and open directly, with no further expansion. A plain plus on a company can load additional connections beyond the initial count. Actual results depend on current data and viewer access.

## Read the evidence

Green identifies a Salesforce household by its `IndustriesHousehold` record type, including in the book picker. Household membership alone does not establish customer status. For other connected accounts, color requires at least one visible **Open** or **Active** financial account held as primary owner. The Salesforce client category determines the customer color. The icon describes the relationship separately.

| Color | Record or customer type |
| --- | --- |
| Green | Household |
| Teal | Retail |
| Purple | Wealth Management |
| Blue | Commercial Banking |
| Orange | Small Business |
| Pink | Qualifying product with another or unavailable category |
| Neutral | Unconfirmed status. The entity may hold products under another account or outside the viewer’s access. |

The center is solid green for households and uses the app accent otherwise. A merchant or supplier role alone never establishes bank customer status. Shared employers, merchants and service providers do not connect all their employees or clients to one another. Verify consent, legal authority and contact details before outreach.

## Read relationship influence and balance ranges

The cards above the graph count distinct visible records, excluding the center. Expand, collapse or filter to change the scope. A shared record reached by several paths counts once. An ordinary Salesforce Contact has its own bucket. A Contact matched to a Person Account uses the Account instead.

**Relationship influence** estimates the dollar value of the visible network. It combines qualifying balances across customer types and then displays one rounded USD range. Only the visible connections with usable balances contribute. The coverage line gives the number of distinct owners included out of all visible connections. The center record, hidden nodes and household rollups are excluded. Each member's balance contributes once, even across multiple households and paths. The figure describes the reach of recorded relationships. It cannot establish control over another customer's funds or likelihood of a referral.

For example, the same test account showed **$20M–$30M** from 7 of 13 direct connections. After **Expand all**, it showed **$100M–$200M** from 13 of 47 connections. These values depend on the viewer’s access and the current data.

- **Group total** shows a rounded range for the combined balance of all valued customers in that category. Each customer contributes the sum of visible open and active USD accounts they hold as primary owner. The graph adds the underlying `FinServ__Balance__c` amounts before choosing a range.
- **Node labels** show the range for each individual connection at the bottom of its circle and in its details. Two customers holding $1,140,000 and $1,280,000 each show $1M–$2M on their nodes. Their combined $2,420,000 appears as $2M–$3M on the card.
- **Member total** combines balances for distinct visible members across all visible households, counting a shared member once. Each household node includes its own visible members. Only active CRM membership links with a member, primary member, household member, spouse, dependent or client role qualify. Expand a household to include more members. The center record is excluded. A member may also appear in a customer group, so avoid adding the cards together.
- **Subtotal** indicates partial coverage and shows how many records have usable amounts. A missing balance, unknown currency or non-USD currency on a qualifying product excludes its owner’s entire balance. When no amount is available, the card shows a dash and the node has no balance label. A truncated Lightning product query suppresses amounts and displays a warning.
- **Ranges** use whole USD endpoints with a minimum interval of $100. A positive balance below $100 displays as **Under $100**. Zero appears as **$0**. Negative balances reduce the total and use signed ranges. At an exact boundary the absolute amount starts the next interval.

## Add the component to a Lightning page

The component, controller and permission set are deployed in `jdo-oe0sdd`. The metadata release leaves page assignments and user access unchanged. For a page where the component is already installed, refresh the record and open **Network**.

1. Grant **Account Network Access** to intended viewers who need controller access. The permission set grants access to the Apex controller only. Viewers also need access to the underlying records and Data 360 queries.
2. In Lightning App Builder, edit the relevant **Account** record page. Person Accounts, households and businesses all use Account records.
3. Drag **Account Relationship Network** from **Custom** to a wide region or a tab labeled **Network**. Set the card title and height. The default is 560 pixels, adjustable from 340 to 960.
4. Save, preview with a representative user, and activate for the intended app, record types and profiles. Check the phone layout if used. The component supports both large and small form factors.

## Data and troubleshooting

- If Lightning reports missing access to `AccountNetworkController`, check **Account Network Access**. If the graph shows “Some Salesforce relationships may be missing,” verify **Account Network Relationship Read**, the viewer's field access and query pagination. See [demo group setup](../../DemoUserProvisioning/RUNBOOK.md#relationship-network-access).
- Salesforce error `1085017285` reported a cast from `GraphQLList` to `GraphQLNamedType`. The structure query now requests incoming and outgoing links separately for both standard and Financial Services Cloud relationships. Keep both directions when modifying the query. If the structure wire never responds, Lightning stops waiting after 15 seconds per active request and displays available Apex paths with a warning.

- Data 360 combines `BT_Synth_Relationship_Graph__dlm`, `ssot__AccountContact__dlm` and `ssot__Account__dlm`. [Synthetic cohorts](../scripts/wealth_graph/README.md) supply scenario links. The details panel identifies simulated evidence. CRM contact roles are checked against active Account Contact Relations and matching Person Contacts.
- React reads Salesforce through UI API GraphQL and Data 360 through `DcBridgeRest`. Lightning uses `AccountNetworkController` with sharing and user-mode checks for candidate paths. The component uses Lightning GraphQL for financial products and the same CRM structure query as React.
- The CRM query includes the parent and children from `Account.ParentId`, both directions of active `AccountAccountRelation` and `FinServ__AccountAccountRelation__c` links, and active `AccountContactRelation` records. It uses direct Contacts only when there are no relation rows and the focus is a business or household. A missing source or a page with more results triggers a warning. Each CRM collection requests up to 1,000 rows. The graph keeps available Data 360 paths if this additional query fails.
- An empty graph can result from a filter, inaccessible endpoints or inactive links. Clear the filter and verify the viewer’s record access. An unavailable graph can indicate a Data 360 query failure or a result reaching the 2,000-row safety limit. The apps reject capped relationship reads.
- Lightning checks up to 1,000 visible qualifying products per read. It warns if the result has more pages or fields are unavailable. Unverified entities other than household records stay neutral. The count in the React details panel refers to qualifying products owned by the selected entity.
- A direct record URL uses `/client/<accountId>?tab=network` in Retail and Commercial, or `/relationships?client=<accountId>&tab=network` in Wealth. Keep the Salesforce App Domain prefix.

Data 360 can return each row as an object or as an array. The Lightning controller maps array cells using each column’s `placeInOrder` value. If an older controller shows “Connections unavailable” on a record that works in React, check the deployed controller version and the response format before changing access. Validate on the actual Lightning page as well as in Apex tests.

See the [source and calculation diagrams](NETWORK_DIAGRAMS.md), [Business Profile comparison](../../DC_BusinessProfileWidget/docs/HOW_TO.md#compare-structure-with-network) and [release checks](../artifacts.md#release-verification).

## Maintenance

Use the [release procedure](DEPLOYMENT_GUIDE.md#updating-the-relationship-network) for builds, tests and deployment. Shared source lives in `uiBundles/_shared/src/components/atlas/network` and `uiBundles/_shared/src/data`. Regenerate `lwc/accountRelationshipNetwork/networkEngine.js` with `node scripts/wealth_graph/sync-network.mjs` after editing `networkMetrics.ts`, `networkModel.ts`, `networkRoles.ts`, `networkStructure.ts`, `networkStructureQuery.ts` or `networkLayout.ts`. The generator uses the root Prettier install and the Wealth bundle's esbuild. Keep the Apex and React queries aligned when introducing a new relationship type.
