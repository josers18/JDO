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
6. Select a relationship type to inspect paths containing that type at either of the first two steps. Return to **All paths** to restore the full direct view. In React, **Back to book** restores the search. In Lightning, **Open record** opens the selected Account.

## Read the evidence

Color identifies a connected account that is the primary owner of at least one visible **Open** or **Active** financial account. The client's Salesforce category determines the color. The role icon describes the relationship separately.

| Color | Customer evidence |
| --- | --- |
| Teal | Retail |
| Purple | Wealth Management |
| Blue | Commercial Banking |
| Orange | Small Business |
| Pink | Qualifying product with another or unavailable category |
| Neutral | Unconfirmed status. The entity may hold products under another account or outside the viewer’s access. |

The central account uses the app accent. A merchant or supplier role alone never establishes bank customer status. Shared employers, merchants and service providers do not connect all their employees or clients to one another. Verify consent, legal authority and contact details before outreach.

## Add the component to a Lightning page

The component, controller and permission set are deployed in `jdo-oe0sdd`. The metadata release leaves page assignments and user access unchanged. For a page where the component is already installed, refresh the record and open **Network**.

1. Grant **Account Network Access** to intended viewers who need controller access. The permission set grants access to the Apex controller only. Viewers also need access to the underlying records and Data 360 queries.
2. In Lightning App Builder, edit the relevant **Account** record page. Person Accounts, households and businesses all use Account records.
3. Drag **Account Relationship Network** from **Custom** to a wide region or a tab labeled **Network**. Set the card title and height. The default is 560 pixels, adjustable from 340 to 960.
4. Save, preview with a representative user, and activate for the intended app, record types and profiles. Check the phone layout if used. The component supports both large and small form factors.

## Data and troubleshooting

- Data 360 combines `BT_Synth_Relationship_Graph__dlm`, `ssot__AccountContact__dlm` and `ssot__Account__dlm`. [Synthetic cohorts](../scripts/wealth_graph/README.md) supply scenario links. The details panel identifies simulated evidence. CRM contact roles are checked against active Account Contact Relations and matching Person Contacts.
- React reads Salesforce through UI API GraphQL and Data 360 through `DcBridgeRest`. Lightning uses `AccountNetworkController` with sharing and user-mode checks for candidate paths. The component uses Lightning GraphQL for financial products.
- An empty graph can result from a filter, inaccessible endpoints or inactive links. Clear the filter and verify the viewer’s record access. An unavailable graph can indicate a Data 360 query failure or a result reaching the 2,000-row safety limit. The apps reject capped relationship reads.
- Lightning checks up to 1,000 visible qualifying products per read. It warns if the result has more pages or fields are unavailable. Unverified entities stay neutral. The count in the React details panel refers to qualifying products owned by the selected entity.
- A direct record URL uses `/client/<accountId>?tab=network` in Retail and Commercial, or `/relationships?client=<accountId>&tab=network` in Wealth. Keep the Salesforce App Domain prefix.

Data 360 can return each row as an object or as an array. The Lightning controller maps array cells using each column’s `placeInOrder` value. If an older controller shows “Connections unavailable” on a record that works in React, check the deployed controller version and the response format before changing access. Validate on the actual Lightning page as well as in Apex tests.

## Maintenance

Use the [release procedure](DEPLOYMENT_GUIDE.md#updating-the-relationship-network) for builds, tests and deployment. Shared source lives in `uiBundles/_shared/src/components/atlas/network` and `uiBundles/_shared/src/data`. Regenerate `lwc/accountRelationshipNetwork/networkEngine.js` with `node scripts/wealth_graph/sync-network.mjs` after editing `networkModel.ts`, `networkRoles.ts` or `networkLayout.ts`. The generator uses the root Prettier install and the Wealth bundle's esbuild. Keep the Apex and React queries aligned when introducing a new relationship type.
