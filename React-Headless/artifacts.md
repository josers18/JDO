# Atlas V2 and Lightning network artifacts

[Where to open Network](docs/ACCOUNT_RELATIONSHIP_NETWORK.md#where-to-open-it) · [Diagrams](docs/NETWORK_DIAGRAMS.md) · [Release procedure](docs/DEPLOYMENT_GUIDE.md#updating-the-relationship-network) · [Changelog](CHANGELOG.md)

## Source and generated files

Paths below are relative to [force-app/main/default](force-app/main/default/).

| Artifact | Purpose | Maintenance |
| --- | --- | --- |
| [Shared data](force-app/main/default/uiBundles/_shared/src/data/) | `accountNetwork.ts` loads records. `networkStructureQuery.ts` and `networkStructure.ts` query and normalize CRM links. `networkModel.ts` assembles the graph. [networkMetrics.ts](force-app/main/default/uiBundles/_shared/src/data/networkMetrics.ts) calculates visible counts and bands. | Edit these sources before regenerating Lightning and rebuilding V2. |
| [AccountNetwork.tsx](force-app/main/default/uiBundles/_shared/src/components/atlas/AccountNetwork.tsx) and [network](force-app/main/default/uiBundles/_shared/src/components/atlas/network/) | React controls, path details, canvas and styles | [AdvisorDesk.tsx](force-app/main/default/uiBundles/ReactWealth/src/atlas/AdvisorDesk.tsx) adds Wealth book selection. |
| [Wealth V2](force-app/main/default/uiBundles/ReactWealthV2/dist/), [Commercial V2](force-app/main/default/uiBundles/ReactCommercialV2/dist/), [Retail V2](force-app/main/default/uiBundles/ReactRetailV2/dist/) | Deployable V2 files | Run `npm run build:atlas` from each corresponding source bundle. Commit each index with its hashed assets and retire superseded files together. |
| [Account Relationship Network](force-app/main/default/lwc/accountRelationshipNetwork/) | Native Account page LWC and generated `networkEngine.js` | Run [sync-network.mjs](scripts/wealth_graph/sync-network.mjs) from the project root, then repeat with `--check`. The generator also emits the static structure query. |
| [AccountNetworkController](force-app/main/default/classes/AccountNetworkController.cls) and [Account Network Access](force-app/main/default/permissionsets/Account_Network_Access.permissionset-meta.xml) | Native Data 360 reader and Apex class permission | Verify the viewer’s data access, App Builder placement and assignments separately. React uses [DcBridgeRest](force-app/main/default/classes/DcBridgeRest.cls). |
| [Business Profile](../DC_BusinessProfileWidget/artifacts.md) | Separate Salesforce DX package for the Structure tab | Deploy and test its Apex and LWC from that project. Compare direct CRM records with Network. |
| [Snowflake cohort scripts](scripts/wealth_graph/README.md) | Demo relationship evidence and verification | Independent of the graph build. No seed run is required to refresh a KPI or UI. |

## Release verification

### December 23, 2026 — Lightning and demo permissions

JDO validation `0Afam00002WDHcHCAX` and deployment `0Afam00002WDHfVCAX` covered the native LWC. Deployment `0Afam00002WDHpBCAX` installed the [read-only permission set](../DemoUserProvisioning/RUNBOOK.md#relationship-network-access). Both network permission sets were added to Demo Standard Access. After recalculation, both active demo users had effective AccountAccountRelation read access.

The final Login As test checked the demo identity on each Person Account before and after expansion. The first graph grew from 2 to 4 visible connections and the second from 3 to 12. Neither showed a missing-source warning, Apex denial or GraphQL dialog. These counts describe the test records at verification time.

All 14 network Jest tests passed, including missing wire responses and incoming links. Vitest passed in Wealth (153), Retail (178) and Commercial (96). The V2 apps were not redeployed in this Lightning release.

### December 15 baseline

December 15, 2026, Eastern time. The table records the checks for this release. Current results depend on the viewer, permissions and available data.

| Check | Result |
| --- | --- |
| Persona Vitest suites | Wealth 153, Commercial 96, Retail 178 passed. Includes [CRM paths](force-app/main/default/uiBundles/ReactWealth/src/atlas/accountNetwork.test.ts), [metrics](force-app/main/default/uiBundles/ReactWealth/src/atlas/networkMetrics.test.ts) and [advisor desk](force-app/main/default/uiBundles/ReactWealth/src/atlas/AdvisorDesk.test.tsx). |
| Lightning | [12 network Jest tests](force-app/main/default/lwc/accountRelationshipNetwork/__tests__/accountRelationshipNetwork.test.js) and [4 Structure Jest tests](../DC_BusinessProfileWidget/force-app/main/default/lwc/businessProfileWidget/__tests__/structure.test.js) passed. The generated engine check and native network ESLint passed. |
| Salesforce | Network validation and deployment each succeeded with 162 components and zero component errors. The separate profile deployment succeeded. Independent Apex runs passed 7 [network](force-app/main/default/classes/AccountNetworkControllerTest.cls) and 27 [profile](../DC_BusinessProfileWidget/force-app/main/default/classes/BusinessProfileWidgetControllerTest.cls) tests. |
| Browser | Verified book and record views in Wealth, Retail and Commercial V2, plus the native Account graph. Direct, expanded and collapsed coverage is summarized below. |

| Test view | Direct | Expanded | Collapsed |
| --- | --- | --- | --- |
| Same business Account in Retail, Commercial and Lightning | 7 of 13 valued | 13 of 47 valued | 7 of 13 valued |
| Wealth record | 7 of 7 valued | 14 of 25 valued, then 16 of 32 after further exploration | 7 of 7 valued |

To repeat, use the same viewer and Account across surfaces. Begin with **All paths**, note the contributing owners, total connections and range, then expand and collapse. Check that coverage returns to its starting value. The range may stay the same after expansion if the combined amount remains in the same band.

For rollback, restore a known-good revision of the affected source and generated files together, validate using the [scoped runbook](docs/DEPLOYMENT_GUIDE.md#updating-the-relationship-network) and redeploy the affected package. Repeat the browser comparison. The separate widget and Snowflake cohorts have independent lifecycles.
