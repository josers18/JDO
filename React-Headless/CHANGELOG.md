# Changelog

All notable changes to **React-Headless** — the Salesforce DX project that ships the three-persona React banking cockpit suite (Retail / Wealth / Commercial) on the Salesforce Multi-Framework UI Bundle feature, plus the `_shared` design + data library and the Apex REST bridges (`DcBridgeRest`, `DcPromptRest`, `AiGenerateRest`, `CrmWriteRest`, `CommandCenterConfigRest`).

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions are grouped by date since the project is delivered as rolling demo metadata rather than a released library. Newest entries appear first.

<div align="center">

[![Salesforce DX](https://img.shields.io/badge/Salesforce-DX-00A1E0?style=for-the-badge&logo=salesforce&logoColor=white)](https://developer.salesforce.com/developer-centers/salesforce-dx)
[![API v67.0](https://img.shields.io/badge/API-v67.0-1589F0?style=for-the-badge)](sfdx-project.json)
[![Updated](https://img.shields.io/badge/Updated-Dec_15_2026-2EA44F?style=for-the-badge)](https://github.com/josers18/JDO/commits/main)
[![Monorepo CHANGELOG](https://img.shields.io/badge/Monorepo-CHANGELOG-181717?style=for-the-badge&logo=github&logoColor=white)](../CHANGELOG.md)

</div>

---

## [December 2026]

### 2026-12-15 — Relationship influence and CRM alignment

- Added **Relationship influence**, coverage, customer group totals and per-node USD bands across the three V2 apps and the native Account graph. Green household nodes show member rollups. Shared members count once toward influence.
- Aligned direct CRM company and people paths with the [Business Profile widget](../DC_BusinessProfileWidget/README.md). The two views consolidate reciprocal links, retain relationship roles and distinguish ordinary Contacts from Person Accounts.
- Published the updated graph and verified expansion and collapse in all four surfaces. See [release evidence](artifacts.md#release-verification) and [calculation diagrams](docs/NETWORK_DIAGRAMS.md).

### 2026-12-15 — Account relationship networks

- Added **Network** to Retail and Commercial V2 and expanded **Advisor desk → WealthGraph**. Large books group accounts by initial and support search. All three record-level Network tabs open on the selected account.
- Added draggable nodes, outward expansion, automatic layout, path details, relationship icons, customer colors and expand/collapse controls. Users can follow deeper paths without losing the original account.
- Added the native [Account Relationship Network](docs/ACCOUNT_RELATIONSHIP_NETWORK.md) Lightning component, its Apex controller and the **Account Network Access** permission set. Admins choose page placement and assignments.
- Documented [Snowflake relationship coverage](scripts/wealth_graph/README.md), source verification and the distinction between a simulated role and a confirmed bank customer.
- Published the three V2 bundles and Lightning metadata to `jdo-oe0sdd` in deployment `0Afam00002WCJHxCAP`. The original app bundles are unchanged.
- Verified the book and record views in each live V2 application. All 412 React tests and 8 Lightning Jest tests passed. Salesforce test run `707am000044D9pZ` passed all 7 Apex tests with 84% coverage of `AccountNetworkController`.
- Fixed Lightning graph loading when Data 360 returns positional rows. Deployment `0Afam00002WCJZhCAP` maps response columns by `placeInOrder`. The component also measures the Lightning region and scopes focal-node styling to avoid conflicts with the surrounding record page.

## [November 2026]

### 2026-11-11 — Data freshness meter counts every source again; its timestamps use the banker's day

- **Fixed:** the S8 data-freshness meter showed only CRM ("100% · 1 sources") in all three apps. The SQL cast each source's latest date to VARCHAR without naming the column, so the bridge returned it as `_col1` and every Data Cloud source was dropped. It's now `AS as_of`. Live it reads 92% · 12 sources on ReactWealth and ReactRetail and 94% · 16 on ReactCommercial, with ServiceNow (Oct 24) flagged stale. The alias had been missing since #133.
- **Fixed:** the three timestamp sources (transactions, marketing, ServiceNow) now use `localDay`, so they read on the banker's day. Transactions' latest `06:59:59+00` on Nov 11 is Nov 10 in Los Angeles.
- `localDay` now parses the other shapes a timestamp CAST to VARCHAR comes back in: `+00` offsets, microseconds (`14:57:48.693364+00`) and a spaced `Z` (`00:00:00.000 Z`). `Date` rejects all three as-is. A value at exactly midnight UTC is a date stored as a timestamp (trades' `trade_date__c`), so it keeps its calendar date.
- The other `slice(0, 10)` sites in `_shared/src/data` were checked against live rows: trading pulse, job-change, funding, intent, market, plan, property, relationship-graph, whitespace and KPI-trend fields are all date-only and don't change.
- **Tests:** new ReactWealth `dataFreshness.test.ts` uses the real rows for Wealth's 11 sources. Its mocked bridge names the column `_col1` unless the SQL aliases it, like the real bridge. It pins `TZ` to Los Angeles and Tokyo and covers the new `localDay` shapes. All 5 tests fail without the fix. ReactWealth is now 56 tests in 11 files.
- All three bundles rebuilt and deployed (Succeeded, 0 errors).

### 2026-11-11 — Bonus / refund and last-clicked dates use the banker's day

- **Fixed:** two dates showed the UTC day. Data Cloud returns transaction and engagement timestamps in UTC (`2026-11-07 06:27:05.000 UTC`), and the fetchers kept the first ten characters. So a bonus that posted on the evening of Nov 6 in Los Angeles read "on 2026-11-07", and a campaign clicked at 5:58pm PT on Oct 23 read "last 2026-10-24".
  - New `localDay(v)` in `_shared/src/data/localDate.ts` (exported from `@shared`) converts a DC timestamp to the banker's local day. Date-only values pass through unchanged, and anything it can't parse falls back to the first ten characters.
  - `transactionSignals.ts` `isoDate` now uses it, so the S5 bonus / tax-refund date is fixed. The Commercial ACH receipt date and the C9 last-fee date come from the same `ssot__TransactionDate__c` timestamp, so they're fixed too. The Gong, World-Check and weekly-trend fields are date-only and don't change.
  - `campaignTouches.ts` uses it for the S6 `lastTouch` date, in all three apps.
- **Tests:** ReactWealth `transactionSignals.test.ts` and `campaignTouches.test.ts` now pin `TZ` and check the date in Los Angeles (moves back a day) and Tokyo (stays put). They also cover `localDay`'s pass-through and fallback. The new date tests fail without the fix. ReactWealth is now 51 tests.
- All three bundles rebuilt and deployed (Succeeded, 0 errors). In the live ReactWealth app (browser on New York time), Hernandez's Retirement Readiness click now reads "last 2026-10-23".

### 2026-11-11 — Tests for the rest of ReactWealth's queue cards

- **ReactWealth now tests every queue feed.** New files in `ReactWealth/src/home`:
  - `wealthWhoToCall.test.ts` — the W9 blended Who-to-Call list. It covers `fetchWealthWhoToCall` (with the platform SDK stubbed to return the real rows): book scoping, the summary counts, decimal parsing, drivers strongest first, no outflow driver when money flows in, and the eighth slot going to the book's most concentrated client (Julie E Morris, MSFT 31%). It also covers `wealthWhoToCallItems` (save call, plan review, diversification review, held-away watch and outflow tiers) and the `homeDataReal` wiring: covered Gong clients drop out of the Gong feed, and `inheritDue` moves a row's due date up only when it beats the row's SLA.
  - `transactionSignals.test.ts` — S5 bonus / tax-refund credits through `fetchLargeInflows` (Tax refund vs Bonus, book → org fallback) and the "Invest new cash — portfolio top-up" items.
  - `callSentiment.test.ts`, `amlChanges.test.ts`, `campaignTouches.test.ts` — S1 Gong, S2 World-Check and S6 Personal campaign touches with the Wealth segment.
- Fixtures are real Data Cloud rows pulled on 2026-11-11, mostly from Jose Sifontes' book (Graham, Garcia, Gill, Robles and Reese households, Marcus G Rodriguez, David H Chen, Anika A Patel). The suite is now 46 tests in 10 files.
- Tests only. No bugs found, so `dist/` is unchanged and nothing was deployed.

### 2026-11-11 — Tests for the rest of ReactCommercial's queue cards; three more UTC due dates fixed

- **ReactCommercial now tests every queue feed.** New files cover S5 ACH receipts and C9 fee spikes (`transactionSignals.test.ts`), S1 Gong call sentiment including the call-prep flag (`callSentiment.test.ts`), S2 World-Check AML escalations (`amlChanges.test.ts`), S6 campaign touches (`campaignTouches.test.ts`), and the C10 blended Who-to-Call list (`commercialWhoToCall.test.ts`). Fixtures are real Data Cloud rows pulled on 2026-11-11, mostly from Allen Carter's book (Oneill-Henry Industries, Cox-Davis Holdings, Cameron-Olson Construction, Terry Builders, Sloan Contractors, Burgess Supply). The suite is now 39 tests in 8 files.
- **Fixed: dates #197 missed.** All three now use `localIsoDate`:
  - `campaignTouchQueueItems` read "today" from `toISOString()`, so after 4–5pm in US time zones a due-today campaign follow-up was dated tomorrow.
  - `priorityQueue.ts` `addDays` sets the default SLA date for items that arrive without one, such as Who-to-Call. East of UTC it came out a day early.
  - `whitespace.ts` `isoDaysAgo` starts the 30-day stats window.
  - Each of the first two has a time-zone test that fails without the fix.
- All three bundles rebuilt and deployed (Succeeded, 0 errors). ReactCommercial loads live with no page errors.

### 2026-11-11 — Vitest sweep after the ReactHeadless deletion; docs sync

- **All three suites pass with no drift:** ReactRetail 12 files / 96 tests, ReactWealth 5 / 23, ReactCommercial 3 / 16. Nothing needed fixing.
- Docs: the older `jdo-1lrnov` / `jdo-0pz8au` aliases still resolve to `jdo-oe0sdd`'s org, so README, AGENTS.md and `docs/DEPLOYMENT_GUIDE.md` no longer say otherwise. `docs/DEPENDENCY_MANAGEMENT.md` says the overrides apply to three bundles, not four. AGENTS.md lists the per-app test counts.

### 2026-11-10 — ReactHeadless bundle deleted (PR #201)

- **The ReactHeadless review harness is gone.** The project is now the three cockpits (Retail, Wealth, Commercial), each with its record pages, plus `_shared`.
  - The `ReactHeadless` UIBundle is deleted from `jdo-oe0sdd` with a destructive deploy; Tooling `UIBundle` shows ReactRetail, ReactWealth and ReactCommercial (plus the sibling `reactRecipes`).
  - `uiBundles/ReactHeadless/` is removed from the repo.
  - README, AGENTS.md and `docs/DEPENDENCY_MANAGEMENT.md` list only the three cockpits.
- Unchanged: the `"package": "ReactHeadless"` label in `sfdx-project.json` names the SFDX project (`React-Headless/`), not a bundle. Dated plans and specs under `docs/superpowers/` and earlier changelog entries still mention ReactHeadless as history.

### 2026-11-10 — Liquidity-event tests; ReactHeadless stays local-only (PRs #199, #200)

- **ReactWealth:** `liquidityEvents.test.ts` covers `liquidityQueueItems` on real UserGems liquidity events (Charlotte Y Moyer leaving Howard-Lee Practice for Ironbridge Ridge Foods Inc; Brett A Watson leaving Watson LLC Outlet). The suite is now 23 tests.
- **ReactHeadless is not an org app.** The org has exactly three cockpit apps (Retail, Wealth, Commercial), each with its record pages. #199 briefly made ReactHeadless a fourth Lightning app; #200 reverts that. The app, tab, launcher page and `ReactHeadless_Access` permission set are deleted from `jdo-oe0sdd`, and the bundle meta is back to having no `CustomApplication` target. `/app/c__ReactHeadless` redirecting to Lightning home is therefore expected: ReactHeadless is the local preview harness (`npm run dev`, built-in sample data).

### 2026-11-10 — Queue-card tests for ReactWealth and ReactCommercial (PR #198)

Test-only; nothing to deploy. Each test file uses real Data Cloud rows pulled on 2026-11-10.

- **ReactWealth:** `tradingPulse.test.ts` covers net sellers (Crawford PLC Holdings, Maddox-Palmer Contractors). `planSignals.test.ts` covers at-risk plans and reviews (Nigel Morris, Larsen Group, Soto Holdings). `wealthUpgrades.test.ts` covers Claritas $5M+ upgrades (Brewer LLC Supply, Ellis Contractors). The suite is now 18 tests.
- **ReactCommercial:** `intentSignals.test.ts` covers Demandbase competitor research and surges (Montgomery Holdings researching Live Oak Bank; Wagner Group Holdings). `jobChangeSignals.test.ts` covers UserGems champion departures (Sandoval-Jordan Industries, Moore Outlet, Melendez LLC Medical). The suite is now 16 tests.
- **Why `/app/c__ReactHeadless` shows "Live Preview".** ReactHeadless has no `<target>CustomApplication</target>` and no CustomApplication, so the App Domain URL redirects to Lightning home. "Live Preview is on" is a Salesforce developer banner on that page; it isn't ReactHeadless content. This is expected: ReactHeadless is the local review harness (`npm run dev`).

### 2026-11-10 — Due dates use the banker's calendar day; first ReactWealth and ReactCommercial tests (PR #197)

The fix is `localIsoDate(now, days)` in the new `_shared/src/data/localDate.ts`. Queue due dates came from local midnight formatted with `toISOString()`, which converts to UTC first:

- In the 9 fixed-SLA helpers (web engagement, deposit attrition, financial stress, home equity, mortgage leads, trading pulse, wealth upgrades, holdings concentration, plan signals), the date was a day early east of UTC. Example: Tokyo, Nov 11 + 2 → `2026-11-12`.
- `dueFrom` in `transactionSignals.ts`, used by the transaction, intent, funding and job-change signals, formatted the current instant, so in US time zones after 4–5pm a "due today" item read tomorrow. Example: 5:30pm PT on Nov 10 → `2026-11-11`.

All ten now use `localIsoDate`, and `fundingSignals.ts`'s private `localIso` is gone.

Tests:

- `ReactRetail/src/data/__tests__/localDate.test.ts` runs the helper and `dueFrom` in Los Angeles, New York, UTC and Tokyo, plus a month end and the DST change. The ReactRetail suite is at 96 tests.
- First tests for the other apps: `ReactWealth/src/home/holdingsConcentration.test.ts` uses the W8 card's real Julie E Morris MSFT 31% row (5 tests). `ReactCommercial/src/home/fundingSignals.test.ts` uses the real Harmonic rows for Missoula & Sons Inc. and Tech Labs (7 tests).

Their `vitest.config.ts` lacked the `@shared` aliases, so it now matches ReactRetail's. All four bundles were rebuilt and deployed (Succeeded, 0 errors) and load live. ReactHeadless's `dist/` was slightly behind its source; the rebuild drops three unused Tailwind color tokens.

### 2026-11-10 — Vitest tests for R6 queue items; other bundles have no suites (PR #196)

`ReactRetail/src/home/webEngagement.test.ts` now tests `webEngagementQueueItems` with Kim Johnson's 2026-11-10 book (39 tests in the file, 86 in the suite). It checks that the top three `SURGE_VIEWS`+ households queue in card order, that households under 3 loads or last seen over 14 days ago are skipped, that items are due two days out (`2026-11-13`) and carry the given segment, and that the reason and action come from the most-viewed product. It also covers the account-id name fallback, the score and severity boost for a visit within 2 days (capped at 0.85), and the "· org-wide" source. ReactWealth, ReactCommercial and ReactHeadless have Vitest configured but have never had a test file, so nothing in them could drift. Known issue, not fixed here: `browsingFollowUpDue` and the same pattern in 8 other `_shared/src/data/*` due dates format local midnight with `toISOString()`, so east of UTC the date comes out a day early. US time zones are unaffected. Tests only; `dist/` unchanged, no deploy.

### 2026-11-10 — Vitest tests for R6 timing checks; ReactRetail suite back to green (PR #195)

`ReactRetail/src/home/webEngagement.test.ts` now tests the time limits too. `isBrowsingNow` is true through 2 days after the last view. `needsBrowsingFollowUp` needs `SURGE_VIEWS` (3) loads within 14 days. `isWebEngagementStale` stays fresh through 30 whole days, turns stale at 31, and is stale when the book has no recognized views (31 tests in the file). A full `vitest run` found 3 tests in ReactRetail that predated deliberate changes. `brandThemeClient.test.ts` lacked `displaySize` (added in `fd02f4de1`), and `brandThemes.test.ts` expected 5 `--wp-*` keys where `brandThemeToVars` now also writes `--wp-aurora` and the five `--wp-ai*` tokens. Both were updated to the current behavior, and the suite passes 78/78. Tests only; `dist/` unchanged, no deploy.

### 2026-11-10 — Vitest tests for the R6 follow-up text; negative product count fixed (PR #194)

`ReactRetail/src/home/webEngagement.test.ts` now covers `browsingReason` and `browsingAction` too: the most-viewed product with its views, one vs. several other products, the single-product form, and the fallbacks when no product is known (24 tests). The no-product test found that `browsingReason` printed "· -1 other product", because `others` was `products.length - 1`; it is now floored at 0. Every row is built from product views, so this was latent. Two stale doc comments in `webEngagement.ts` now give the site's product names. ReactRetail rebuilt and deployed (Succeeded, 0 errors). Verified live as Kim Johnson: "Viewed Personal Loan 4× on the website · 1 other product · last seen Nov 10".

### 2026-11-10 — Vitest test for R6 product names; ReactWealth and ReactCommercial redeployed (PR #193)

`productOf` in `_shared/src/data/webEngagement.ts` is now exported. `ReactRetail/src/home/webEngagement.test.ts` covers 16 site slugs (HELOAN, the N-Month CDs, 401(k)/403(b) Rollover, 5/1 ARM Mortgage, the "… Card" names), a query string or fragment after the slug, and the "a product page" fallback; 18 tests pass. ReactWealth and ReactCommercial were rebuilt: their `dist/` came out byte-identical, since neither imports `webEngagement`. Both were redeployed (Succeeded, 0 errors) and checked live.

### 2026-11-10 — R6 product names read the way the site writes them (PR #192)

`productOf` in `_shared/src/data/webEngagement.ts` built names by title-casing slug words, so `heloan` read "Heloan", `12mo-cd` read "12mo CD" and `401k-403b-rollover` read "401k 403b Rollover". It now keeps HELOAN in capitals, writes `Nmo` as "N-Month", lowercases "of", and uses fixed names for slugs that need punctuation or a dropped word: "401(k)/403(b) Rollover", "5/1 ARM Mortgage", "Revocable & Irrevocable Trusts", "High-Yield Savings", "Asset-Based Lending", "Point-of-Sale Systems", and "Secured Card", "Cash Rewards Card" and "Travel Points Card". Only ReactRetail renders R6, so only it was rebuilt and deployed. Verified live as Kim Johnson: "HELOAN ×3", "12-Month CD ×4", "401(k)/403(b) Rollover ×1", "Travel Points Card ×3", "Personal Line of Credit ×2".

### 2026-11-10 — Two more R6 households for Kim Johnson (PR #191)

No bundle change; the `webEngagement.ts` header changed in comments only. Duncan Macintosh and Gabe Hoskins were registered, linked and sent their first week. Verified live at 20:47Z: Kim's card reads "6 households viewed product pages 28 times", with Gabe Hoskins second and Duncan Macintosh fourth. Jose has no eligible client left. The "Heloan" label was fixed in PR #192.

### 2026-11-10 — R6 households for Kim Johnson and Allen Carter, and a third batch for Sarah and Justin (PR #190)

No bundle change; the `webEngagement.ts` header changed in comments only. 18 more clients were registered and linked, and their first week went out with `--only`. Verified live at 20:20Z, when Kim's and Allen's cards showed browsing for the first time:

- Kim: "4 households viewed product pages 19 times". Dustin Fox leads with Personal Loan ×4.
- Allen: "4 households viewed product pages 22 times". Christian Wolff leads with Brokerage Accounts ×4.
- Sarah: 21 households, 182 page loads.
- Justin: 20 households, 166 page loads.

### 2026-11-10 — Second batch of R6 households for Sarah Smith and Justin Chen (PR #189)

No bundle change; the `webEngagement.ts` header changed in comments only. Five more clients in each book were registered and linked, and their first week went out with `--only`. Verified live at 19:45Z: Sarah's card reads "16 households viewed product pages 157 times" and Justin's reads "15 households viewed product pages 142 times". The top five are still the older households, because today's earlier sends are in the window. The 2026-11-17 18:10Z weekly send moves the window past them, so the households registered today lead next week.

### 2026-11-10 — Ten more R6 households for Sarah Smith and Justin Chen (PR #188)

No bundle change; the `webEngagement.ts` header changed in comments only. `web_browsing.py --register` linked five clients' devices in each book by email, and `--only` sent their first week. Verified live on 2026-11-10 at 18:55Z. Sarah's card reads "11 households viewed product pages 132 times" and Justin's reads "10 households viewed product pages 117 times". Right Now leads with Amy Morris in both books.

### 2026-11-10 — Six more R6 households for Jose Sifontes (PR #187)

No bundle change; the `webEngagement.ts` header changed in comments only. `Marketing_Engagement/web_browsing.py --register` linked six of Jose's clients' devices by email through the Account identity-resolution ruleset, and they now browse weekly. Verified live as Jose on 2026-11-10 17:46Z: the card reads "7 households viewed product pages 46 times", with Julie E Morris, Priya S Venkatesh, Anika A Patel, Marcus G Rodriguez and Julia D Nakamura all NOW in the top five. Right Now still leads with Julie E Morris (Estate Planning).

### 2026-11-10 — R6 for Jose Sifontes's book (PR #186)

No bundle change; the `webEngagement.ts` header changed in comments only. `Marketing_Engagement/web_browsing.py` now sends weekly identified browsing for Julie E Morris (`001am00000qvjsAAAQ`), the only household in Jose's book with identity-linked devices. Verified live as Jose on 2026-11-10: the card reads "1 household viewed product pages 6 times", showing Julie E Morris NOW (Estate Planning ×4, Secured ×2), and Right Now reads "Reach out to Julie E Morris — browsing Estate Planning on the website now."

### 2026-11-10 — R6 counts page loads once, one row per household (PR #185)

The Retail "Browsing product pages" card counted each RTOM page load about four times and listed household members as separate clients. Built and deployed to `jdo-oe0sdd` (Succeeded, 0 errors; only ReactRetail's `dist/` changed).

#### Changed

- **Page-load dedupe** (`_shared/src/data/webEngagement.ts`).
  - The RTOM sitemap fires `Viewed Product Detail` twice per load (~20ms apart) plus two `Product Interest Captured`.
  - The query keeps only `Viewed Product Detail` and collapses device + URL repeats within 2s (`LAG` over `(dev, url)`).
  - `SURGE_VIEWS` is 3 page loads (was 5, which assumed the doubled events).
- **Household rows.** Rows group by identity-resolution `UnifiedRecordId__c` and open the household's lowest account id in the book. `BrowsingClientRow.householdAccounts` drives a "household · N accounts" hint (`ReactRetail/src/home/HomePage.tsx`), and the card says "households".
- Verified through `/apexrest/dc/query` and in the browser on 2026-11-10: Sarah Smith 6 households, 48 page loads; Justin Chen 5 households, 41; every row NOW.

#### Added

- **Weekly identified browsing** comes from `Marketing_Engagement/web_browsing.py`, a weekly `web_browsing` step in the hourly feed on Heroku `data-cloud` (v17). It sends real Web SDK beacons for six household devices in Sarah's and Justin's books.

### 2026-11-09 — Trading pulse buckets by calendar week (PR #166)

The ReactWealth trading activity pulse showed "as of Oct 4 · 20 trade weeks" while the latest trade was 2026-11-09. Built and deployed to `jdo-oe0sdd` (Succeeded, 0 errors; only ReactWealth's `dist/` changed).

#### Fixed

- **Trading pulse** (`_shared/src/data/tradingPulse.ts`).
  - It grouped by trade date over 56 days, oldest first, under a 20-row cap. Daily accounts trade most days, so the result stopped at 10-04.
  - It now groups by `DATE_TRUNC('week')` from the Monday of the latest trade's week minus 56 days: 9 rows.
  - "As of" comes from the new `TradeWeek.lastDate` (the latest trade date). Net sellers cover the same calendar week.
  - Verified live: as of Nov 9, 9 weeks. The 10-12 week (10,756 trades, buys $327.51M, sells $335.79M) matches Data Cloud, including the migration 010 backfill.

#### Data

- `Financial_Trades_Generation` migrations 009–011 (2026-11-09) deleted the 35,116 `TRD-` NULL-account trades and backfilled 2026-10-12, 06-29 and 07-01. See [`SNOWFLAKE_DATA_FIXES.md` §4](docs/SNOWFLAKE_DATA_FIXES.md).

### 2026-11-09 — Plaid November rally lifts the "score moved" trend (PR #163)

Snowflake-side change with a visible cockpit effect; no bundle rebuild. `Snowflake_Plaid_HeldAway` raised the Oct/Nov market returns to +2.8% / +6.5% (index ~6% above May), and Plaid plus `SP_GENERATE_OFFER_ELIGIBILITY` were re-run for October and November. The history DMO is zero copy, so the white-space grid picked it up at once.

#### Changed

- **Score-history movers** in the white-space grid, verified live:
  - Sarah Smith (Retail): 25 falling, 32 rising, now including 2 Investing (was 0).
  - Kim Johnson (Wealth): 27 falling, 42 rising, now including 9 Managed Account and 4 Rollover (was 1 and 1).
- **Docs:** `AGENTS.md` and the cross-sell plan describe the movers rule (score ≥ 2 pts or EV ≥ $250) and the re-score-after-Plaid-regen runbook.

### 2026-11-06 — 6-month offer score history and "score moved" trend (PR #162)

Ships step C of the cross-sell plan in all three cockpits. Built and deployed to `jdo-oe0sdd` (Succeeded, 0 errors).

#### Added

- **Score history** (`_shared/src/data/whitespace.ts`). Each shown cell reads its monthly series from `BT_Offer_Eligibility_History__dlm`, a new zero-copy DMO over Snowflake `OFFER_ELIGIBILITY_HISTORY` (2026-05 → 2026-11, about 440K rows a month). Data 360 computes the change with a `FIRST_VALUE` window.
- **Grid trend:** cells whose score moved ≥ 2 pts get ▲/▼. The detail table gets a **6-mo** column with the series in its tooltip.
- Verified live: Retail 7/7 and Wealth 7/7 rows show history with no ≥ 2-pt moves; Commercial 74/74 rows, 39 cells flagged.

#### Fixed

- The history query uses a scalar subquery: `ConnectApi.queryAnsiSqlV2` rejects a CROSS JOIN to a CTE that the Query API accepts.

### 2026-11-06 — CRM KPI history computed in Data 360 (PR #160)

Plan step 4: real sparklines and Pipeline Movement deltas in all three cockpits. Built and deployed to `jdo-oe0sdd` (0 errors).

#### Added

- **8-week KPI history** (`_shared/src/data/crmKpis.ts` `historySql()`). One Data 360 query over `ssot__Opportunity__dlm`, `ssot__Case__dlm` and `ssot__Lead__dlm` rebuilds "open as of" the end of each week. An opportunity counts as closed at `LEAST(CloseDate, LastModifiedDate)`, because the org has no stage-change history. The whole series comes from Data 360, so ingestion lag can't show up as a fake week-over-week jump.
- **Pipeline Movement** shows stage values and their week-over-week change.

#### Fixed

- **Tile values are true uiapi aggregates.** The Pipeline tile had summed only the top 200 rows (Sarah showed $20M against a real $259M), and Leads and Goals were capped at the first N rows.

#### Removed

- `Cockpit_KPI_Snapshot__c`, the `CockpitKpiSnapshot` Apex and its permission set. The nightly job was aborted and the metadata deleted from `jdo-oe0sdd`.
- The tracked `ReactCommercial/node_modules` symlink, which pointed at itself and broke `npm run build`.

#### Notes

- Goals stay live-only: `ssot__FinancialGoal__dlm` has no owner field. `scripts/kpi_history/` holds a backdated CRM activity generator and its runbook. All 20 CRM streams are on `RefreshFrequency=BATCH` (verified 2026-11-06).

### 2026-11-05 — Real cross-sell white-space grid (PR #159)

The cross-sell / upsell grid is fully real in all three cockpits. Built and deployed (0 errors); `CrmWriteRestTest` 48/48.

#### Added

- **Owned cells** are live FSC FinancialAccounts. **White-space cells** carry the model's `conversion_probability`, `expected_value_uplift`, a reason (Plaid held-away balance or next-best rank) and the better channel.
- **Clicking a white-space cell** creates a real Opportunity through the new `CrmWriteRest` action `opportunity` (`LeadSource = 'Cross-sell grid'`). The header shows opportunities, estimated value and wins in 30 days.
- The data comes from `BT_Offer_Eligibility__dlm`: `OFFER_ELIGIBILITY` now scores every book and skips products the client already holds (547,715 rows). The Databricks offer model is no longer read. The Wealth Insurance column was dropped rather than faked.

### 2026-11-05 — Real signed-in user, no invented confidence (PR #158)

Step 1 of the real-data-no-mocks plan, across all three cockpits. Built and deployed (0 errors); `CrmWriteRestTest` 45/45.

#### Changed

- **Identity:** the rail footer and email sign-off come from the signed-in user (`/crm/whoami` adds `orgName`; shared `useCurrentUser` hook). The hardcoded rail user and sign-off are gone, and the greeting omits the name rather than falling back to "Alex".
- **Customer 360 accounts** map `FinServ__OpenDate__c` and the real last four of `FinServ__FinancialAccountNumber__c` (previously the record Id). Status no longer defaults to "Active".

#### Removed

- **Invented confidence scores** (`87/24`, `89/26`, `86/25`) on Home and Customer 360. `DataFreshnessMeter` and the C360 confidence block hide when there's no data.
- **Prep-sheet defaults.** The recap names its real source (Agentforce or live data) and shows an unavailable state with Retry when neither returns one. A missing talk track is omitted.

### 2026-11-04 — Retail liquidity events

ReactRetail now surfaces UserGems liquidity events, the same feed Wealth got in PR #156. Built and deployed to `jdo-oe0sdd` (Succeeded, 0 errors).

#### Added

- **Retail liquidity events** (`ReactRetail/src/home/homeDataReal.ts`). These are person accounts that left an employer with a liquidity event in the last 180 days.
  - They become up to 3 Priority Queue rows ("Liquidity conversation — rollover / equity proceeds"), after the Who-to-Call dedupe.
  - They also get 2 opportunity alerts and an AI-brief count.
  - The feed is book-scoped on `person_account_id__c`, with the org-wide fallback.
- **Retail now uses the reserved queue slot.** It does so only through these items.

### 2026-11-04 — intent, funding and job-change signals in the Priority Queue

The three Plans 14–16 BT_ Data Cloud streams now reach the banker home (PR [#156](https://github.com/josers18/JDO/pull/156)). ReactCommercial and ReactWealth were built and deployed to `jdo-oe0sdd` (Succeeded, 0 errors). Retail was rebuilt for the shared queue change.

#### Added

- **Commercial queue items, alerts and an AI-brief sentence** for four signals. Each gets 2 queue rows:
  - **Intent surge** → "Get ahead of the evaluation"
  - **Competitor research** → "Defend the relationship"
  - **New funding** → "Excess-cash / treasury conversation"
  - **Champion or primary-contact departure** → "Re-establish the relationship"

  The data comes from `BT_Demandbase_Intent_Signals__dlm`, `BT_Harmonic_Company_Signals__dlm` and `BT_UserGems_Job_Changes__dlm`, read by the new `_shared/src/data/intentSignals.ts`, `fundingSignals.ts` and `jobChangeSignals.ts`.
- **Wealth liquidity events.** UserGems departures that carry a liquidity event and a person account become 3 queue rows ("Liquidity conversation — rollover / equity proceeds"), plus an alert and an AI-brief sentence.
- **Reserved queue slot.** `QueueSignalItem.reserveSlot`: when no flagged item ranks into the top 8 on score, `buildPriorityQueue` puts the strongest one in the last row. Only the new feeds set the flag, so Retail's queue is unchanged.

#### Details

- **Who-to-Call scoring is unchanged.** The new items sit beside it, and `dropCovered` drops any client Who-to-Call already carries.
- **Feeds are book-scoped**, with the usual org-wide fallback.
- **Due dates come from each signal** and are never earlier than today:
  - intent / competitor: signal date + 7 days
  - funding: funding date + 14 days
  - champion / liquidity: detected date + 7 days

#### Fixed

- **HTML-escaped names.** Data Cloud returns names like `O&#39;Connor`. The BoardEx decoder moved to the shared `decodeEntities`, which now runs on the new feeds' text fields too.
- **Counts.** The champion and liquidity counts in the AI brief now count distinct accounts.
- **Wealth liquidity reasons** name the client rather than the UserGems contact; in the synthetic data the two names don't match.
- **Copy.** "1 researcher" is now singular, and a champion with no job title no longer renders "()".
- **One new-signal alert per account.** An account gets at most one alert from these feeds, in priority order competitor, champion, funding, then intent surge. Before, one account could get both "New funding" and "Champion left".

## [October 2026]

### 2026-10-24 — home name lookup, per-client goals, renter property card, UTC dates

Fixes from the live browser check of Commercial C2/C4/C9 and the Retail/Wealth Full 360 (`679e4ace`, `dbabe1ca`, PR [#133](https://github.com/josers18/JDO/pull/133)). All four bundles built and deployed to `jdo-oe0sdd` (Succeeded, 0 errors).

#### Fixed

- **Raw account IDs on the home cards.** `accountNamesQuery` returns at most 50 rows, so cards with more accounts showed IDs for the rest. `homeDataReal.ts` (Retail, Wealth, Commercial) now looks names up in chunks of 50.
- **Every Full 360 showed the same goals.** The `FinancialGoal` query in `customerDataReal.ts` now filters on `FinancialPlan.AccountId`. `JourneyGoals` shows "No financial goals on file." when a client has none (also in ReactHeadless, whose 360 is mock data).
- **Renters got a property valuation.** The Full 360 property tab shows "—" for value, equity, mortgage and HELOC score when the client isn't an owner on the latest CoreLogic quarter, with "Not a homeowner on the latest CoreLogic quarter — no HELOC angle."
- **Dates a day early.** `shortDate` in `full360DataReal.ts` formats with `timeZone: 'UTC'`.

## [July 2026]

### 2026-07-29 — Apple SF Pro typography + dead-webfont cleanup

Reworked app typography to a sans-serif, apple.com-style system stack across all four bundles. Built + deployed to `jdo-0pz8au` (496 components, 0 errors).

#### Changed

- **Switched typography to the Apple SF Pro system stack** for both body and headings — `-apple-system, BlinkMacSystemFont, 'SF Pro Text'/'SF Pro Display', 'Helvetica Neue', Arial, sans-serif`. Set once via the `--font-sans` / `--font-display` tokens in each bundle's `global.css` `@theme` block, so Tailwind regenerates the `font-sans`/`font-display` utilities and every consumer flips without touching call sites. This replaces the previous Fraunces (display) + Hanken Grotesk (body) editorial pairing with one OS-native sans family — no serif, no webfont download, fully CSP-safe, and falls back cleanly to Helvetica Neue / Arial off-Apple. The ACC `headerBlockFontFamily` styleToken and the `AgentPicker` inline `fontFamily` in `AgentforceChat.tsx` were updated to the same stack.

#### Removed

- **Dropped now-dead webfont loads** — the three `@fontsource-variable` imports (Inter / Fraunces / Hanken Grotesk) from each non-headless `app.tsx`, and the CSP-blocked Google Fonts `@import` from `ReactHeadless/global.css`. Removes **39 woff2 files** (Inter ×21, Fraunces ×9, Hanken ×9) from the deployed bundles. `@fontsource/ibm-plex-mono` is retained for `--font-mono`.

### 2026-07-28 — accessibility, Customer-360 nav, and load-state polish

A11y contrast pass, Customer-360 navigation refactor, and load-state motion across the four bundles. Also a net-zero Agentforce fix (a wrong-headed change and its revert).

#### Changed

- **Collapsed the 11-tab Full Customer-360 nav into 5 grouped tabs + a secondary row** (`Full360Tabs.tsx`, `Customer360Page.tsx` across the three persona bundles) — reduces the top-level tab overload while preserving access to every section.
- **WCAG contrast + control-edge + tiny-type fixes across all four bundles** — darkened form-control borders and focus rings to meet 3:1 (`--input` / `--ring` in each `global.css`), promoted sub-legible decorative type, and tightened low-contrast token pairings flagged in the audit.

#### Added

- **Skeleton loaders for Customer-360 phase-2 content + staggered cockpit entry** — new shared `Skeleton` primitive (`_shared/src/components/Skeleton.tsx`, exported from the barrel) and a `wp-fade-up` staggered reveal on cockpit mount, so async panels shimmer in rather than popping.

#### Removed

- **Deleted the dead `Customer360Body` component** (design-audit #11) — 208 lines removed from each persona bundle; the live path renders through `Customer360Page` + `Full360Tabs`.

#### Fixed

- **Agentforce chat FAB re-embed (net-zero).** A change that stopped re-embedding the ACC client on async brand-accent change (`1d3d3ac2`) was reverted (`737abd07`) — the async re-embed is load-bearing: it both re-themes the bubble to the resolved brand color AND is what renders the FAB in the first place. The `agentColor` dep must stay in the embed effect's dependency array.

### 2026-07-28 — frontend-design critique fixes

Fixes from a `frontend-design` review of the live cockpit, applied across all three persona bundles (and the shared QuickView modal). Built + deployed to `jdo-oe0sdd` (437 components, 0 errors).

#### Changed

- **Neutralized the `$0 Wins · 30d` tile** — dropped the `warn` tone so a zero reads as a clean slate rather than an alert (`HomePage.tsx` ×3; `PulseStat`/`PulseCard` only tint `text-warn` when `tone === 'warn'`).
- **Thousands-separated the opportunity count** in the AI brief (`.toLocaleString('en-US')`) — `homeDataReal.ts` ×3.
- **Corrected the "Open 360" descriptor per persona** — Commercial and Wealth were falling back to the literal `'Retail'` segment default (`customerDataReal.ts`); the descriptor chain is `sel.tier ?? sel.subtitle`, `tier` derives from `mergeEnrichment(c360.segment)`, and `segment` defaulted to `'Retail'`. Fixed at the per-persona source; Retail was already correct.
- **Deduped "Your day" life-event signals** on a `client|type|date` key — `homeDataReal.ts` ×3.
- **Sectioned the QuickView AI summary** into labeled subheads and routed each parsed section to its matching tab (Overview / Opportunities / Cases / Activity) instead of a single wall of text on Overview and dead stubs elsewhere — `_shared/src/components/home/QuickViewModal.tsx` (`parseSummary` + `SUMMARY_MARKERS`/`TAB_MARKERS`).
- **Stat grid falls back to a Health tile** when CSAT is absent, so the QuickView tile grid never renders an empty CSAT slot — same shared modal.

#### Added

- **Fraunces Variable wired as the display face** (headings only, via `--font-display`; body stays Hanken Grotesk). Self-hosted `@fontsource-variable/fraunces` woff2 imported in each bundle's `app.tsx` and bundled into `dist/` (App-Domain CSP blocks the Google Fonts CDN). This makes the long-standing "Fraunces + Hanken Grotesk" claim in the README/AGENTS true — the code had been shipping Inter for headings.

### 2026-07-21 → 2026-07-27 — per-user brand theming, display size, and live data wiring

#### Added

- **Per-user brand theming system** — an in-app theming UI lets each user build, name, edit, and activate holistic **brand themes**: a multi-color logo palette (extracted from an uploaded/fetched logo via `paletteExtract`, with complementary-color suggestion), per-element/role color mapping (a role-mapping modal + hex/RGB `ColorInput`), an optional dedicated **AI accent** as a third brand color, agent-bubble and aurora-wash colors, plus always-available fixed **Light/Dark** baseline themes. Themes are org-shared definitions (`Theme_Library__c`); the active choice is **per user** (`Active_Themes__c`, a UserId→themeId map). Client lives in `_shared/src/theme/` (`brandThemes`, `activeBrand`, `applyActiveTheme`, `defaultThemes`, `paletteExtract`) + `_shared/src/data/brandThemeClient.ts`.
- **Per-user app-wide display size** — a font/UI scale preset, stored per user (`Display_Sizes__c`, a UserId→sizeId map) and applied app-wide (`_shared/src/theme/displaySize.ts`).
- **New `CommandCenterConfig__c` fields** backing the above — `Theme_Library__c` (org-shared theme defs), `Active_Themes__c` (per-user active-theme map), `Display_Sizes__c` (per-user display-size map). FLS granted via the `CommandCenterConfigAdmin` permission set.
- **New brand-theming endpoints on `CommandCenterConfigRest`** (same apexrest-bridge constraint as the rest of the app — the App-Domain session only reaches `/services/apexrest/*`): `GET/POST /config/themes`, `POST /config/active-theme`, `POST /config/display-size`, and `GET /config/brand-logo?url=` (server-side logo fetch → base64, since gstatic faviconV2 replaced the now-301'ing google s2 favicon endpoint).
- **Native-mirror Schedule detail modal** (`ScheduleDetailModal`) — Type/Comments/system fields with Mark Complete / Delete / Follow-Up actions (#25).

#### Changed

- **All three cockpits wired to live data end-to-end** and the profile modals (Open 360 / Prep) enriched with live Customer 360.
- **"Open full 360" button now always navigates.**
- **Dark-mode theming fixes** — re-emit structural tokens + `color-scheme` on dark; Agentforce FAB uses a transparent chat container and trims the white card behind the minimized launcher on dark surfaces.

### 2026-07-18 → 2026-07-20 — cockpit brief polish + sidebar-first de-duplication

#### Added

- **Personalized welcome greeting on the cockpit AI brief** — the command-center brief opens with a time-of-day greeting (`Good morning/afternoon/evening, {bankerName}`) ahead of the AI headline, matching the classic hero. (`bankerName` is still a data-layer value, not yet the running Salesforce user.)
- **Right Now card embedded in the brief** — the single most-urgent next action renders as a compact card *inside* the AI brief, side by side with the headline (a conditional `lg:grid-cols-[1fr_340px]` split), plus a "book at a glance" line; it dismisses in place.
- **Portfolio Pulse strip** fills the brief's open space — a slim full-width variant (label on top, narrative + inline metrics) docked at the bottom of the brief column. Its header is a button that opens the pipeline-movement explorer.
- **Leads & Referrals KPI vital** added to the cockpit vitals row; the four headline metrics now open drill-in `DataExplorerModal`s on click (new **leads**, **goals**, and **lifeEvents** explorers alongside opportunities / at-risk / agenda / activity / pipeline-movement).
- **Life events surfaced across the book** — a "Life events across your book" section in the `WorkspacePanel` default state, plus a browsable `lifeEvents` explorer reachable from the CommandRail's Life-events nav (life events are no longer only a per-client 360 signal).
- **`SectionNavRequest` nav bridge** (`WorkspaceSelection`) — removing the cockpit's on-page anchors would have made the CommandRail's schedule / pipeline / life-events / leads / alerts links dead. The rail now scrolls when an anchor exists (classic view) and otherwise raises a nav *intent* the page maps to the matching explorer modal (`NAV_TO_EXPLORER`). Mirrors the existing pinned-account request channel; keeps `HomePage.tsx` byte-identical across the three personas.

#### Changed

- **Pipeline + Open-opportunities KPIs consolidated** into a single Pipeline vital (value + open-opp count as a sub-note), freeing a slot for the Leads & Referrals vital.
- **Portfolio Pulse compacted** — label moved on top, summary and metrics laid out inline, so the strip fits the brief's residual height.
- **Cockpit de-duplicated, sidebar-first.** The four bottom detail boxes (Tasks & schedule / Pipeline / Life events + Alerts / Leads) that re-rendered content already shown in the right panel and supporting band were removed; the classic **Current** view keeps its full-page sections unchanged. The `WorkspacePanel`'s "AI daily brief" eyebrow was dropped (now "Your day"), its top-risk rows gained severity-tinted icon chips, bold client names, the reason each client is flagged, and a click that drives the 360 panel.
- **Classic-view AI brief hero compacted** (padding / font-size / measure) and the redundant "Today · Today" eyebrow removed.

### 2026-07-16 → 2026-07-17 — cockpit command-center redesign

#### Added

- **Two home views — Current list + Cockpit command center** — a top-bar `HomeViewToggle` (state in a `HomeViewProvider`, persisted per persona) flips the banker home between the original stacked list and a new **command-center cockpit** laid out to match the design mockup: a compact AI daily-brief strip, a four-KPI **vitals** row (sparkline tiles), **Priority Queue + Recommended Actions side by side**, a tabbed **customer-360 workspace panel**, and a full-width **supporting band**. Long lists paginate/`useReveal` rather than run off the page.
- **Master-detail workspace panel** (`WorkspacePanel` + `WorkspaceSelection` in `_shared`) — the cockpit's sticky right column. Selecting a client, task, opportunity, or meeting anywhere on the page drives a dynamic brief/detail panel; the rail carries a localStorage-persisted **pinned-accounts** list (`WorkspaceSelectionProvider`, per-persona `storageKey`).
- **Supporting band with drill-in explorers** — the band's five cells (recent activity, pipeline movement, at-risk clients, agenda, opportunities) each open a `DataExplorerModal` (search + filter + table); a row inside an explorer opens a stacked read-only `DetailModal`. Pipeline, life-event, and alert rows on the page open the same detail popup.
- **`buildPriorityQueue` blender** (`_shared/src/data/priorityQueue.ts`) — the Priority Queue is no longer a single-signal feed. The blender merges each persona's signature risk feed (CSAT / D&B credit / held-away balances) with **opportunity-derived** items (cross-sell / renewal / funding, due on `CloseDate`) and **overdue-task-derived** items (escalation / follow-up, due on `ActivityDate`), each carrying a signal-native `dueDate`. `CallItem` gained an optional `dueDate`.

#### Changed

- **Priority Queue card redesigned to match the mockup** (`PriorityQueueCard` in `_shared`) — count-labeled filter chips (All / High / Medium / Low), a Sort control (Priority / Due date), numbered severity-colored rank badges, avatar, "Name — Action" titles with reason subtitles, severity pills, signal-native due labels (Overdue N days / Due today / Due tomorrow / Due in N days), top-item emphasis, and a "View all tasks & alerts →" footer. The number badge, severity pill, and emphasis bar now all resolve from **one** severity→color family (high = risk, medium = warn, low = accent) so the number's color always matches its chip. Sorting by the real `dueDate` interleaves severities ("mixed") instead of clustering by tier.
- **Cockpit polish** — Inter title font on the command-center headings; supporting band lays out five-across via container queries (App-Domain content width is viewport minus the CommandRail) and defaults expanded; `line-strong` column separators + row hover states; the left CommandRail's sections realigned to the actual page-widget anchors.

### 2026-07-15 — in-app Configuration page + self-updating model catalog

#### Added

- **Command-center Configuration page** (`/config` route in each cockpit, `ConfigPage` in `_shared`). An admin picks, per generative AI action (queue rationale, pipeline summary, follow-ups, free-form), which Agentforce Models API model runs it, plus generation parameters. Backed by a new `CommandCenterConfigRest` Apex bridge (`@RestResource /config/*`, + `CommandCenterConfigRestTest`), the `configClient` shared client, and a `configCache` so the home page's next AI action uses the new settings without a reload. Settings are **org-level and shared** — one `CommandCenterConfig__c` singleton (DeveloperName `GLOBAL`), one JSON blob per center — with a `CommandCenterConfigAdmin` permission set granting the field FLS. Each center is independent; saving Retail never touches Wealth. A "Back to command center" button returns to the home route.
- **Self-updating model catalog.** The org exposes no API that *lists* foundation models, so the catalog is discovered by **probing**: `ModelCatalogProbe` (a `Queueable`, `Database.AllowsCallouts`) calls a forward-looking candidate superset (GPT-5.x, Claude 4.x, Gemini 2.x) — a live model returns `Code200`, a retired/unprovisioned one throws — and caches the survivors onto a new `Model_Catalog_Cache__c` field. Newly provisioned models therefore appear the day they go live with no code change. `GET /config/models` serves the cache instantly (stale-while-revalidate): fresh (< 24h) is served as-is; stale/missing serves the last-known list (or a curated fallback) **and** enqueues a background refresh; `?refresh=1` (the "Refresh models" button) forces a fresh probe. Debounced 10 min via `probeStartedAt` so concurrent page loads don't stack billable probe jobs. The `refreshing` flag is threaded Apex → client → a spinning "Checking for new models…" hint.

#### Changed

- **Model catalog refreshed to current models** (GPT-5 / 5-mini / 5-nano, GPT-4.1 / 4.1-mini, Claude 4.5 / 4 / 3.7 Sonnet, Gemini 2.5 / 2.0 Flash, plus GPT-4o / 4o-mini / 4, Claude 3.5 Sonnet / 3 Haiku), each empirically verified against the live org. Notably `…Gemini25Flash` throws but `…Gemini25Flash001` works — the suffix matters.

#### Notes

- **Generation parameters are stored & clamped but not yet applied.** This org's `aiplatform.ModelsAPI` Apex binding accepts only a model name per request — no temperature/max-tokens field — so those round-trip and validate but do not yet reach the model. Model selection per action IS applied.

### 2026-07-14 — banker home AI actions + CRM writes

#### Added

- **Einstein text generation** via a new `AiGenerateRest` Apex bridge (`@RestResource /ai/generate`, + test class) and the `aiGenerateClient` shared client. Generation is **composed-first**: the UI renders a locally-composed draft immediately and only enriches it if the model responds, so a model miss or timeout never blanks the surface. Surfaced through an `AiResultModal` with Regenerate.
- **CRM record writes** via a new `CrmWriteRest` Apex bridge (`@RestResource /crm/*`, + test class) and the `crmWriteClient` shared client. Backs a set of home action modals in `_shared/src/components/home/` — Task, Schedule, Email, Case, Prep, Why, QuickView, and a review-then-create **DraftFollowups** flow.
- **Refetch-after-write.** `useAsyncData` gained `refetch()` — it bumps the fetch generation WITHOUT flipping `loading`, so current data stays on screen during the background re-query. Write modals take an `onSaved` hook (fires only after a successful `crmWrite`, before close; Cancel bypasses it) wired to `refetch`, so a task or meeting created from the page appears without a manual reload.
- **Tasks & Schedule home section** — the banker's open tasks + meetings, book-wide, bucketed **Overdue / Today / Upcoming**, placed right after the AI brief. Created items surface immediately via the refetch loop above.
- **Email recipient auto-fill** — `accountLookup` pulls the recipient straight from the client's Account record (`PersonEmail`, falling back to the primary related Contact), so the banker never types it.
- **Speech** — a `useSpeech` hook over the browser SpeechSynthesis API for reading AI briefs aloud.

#### Fixed

- **Backlog-window starvation in the schedule query.** A single ascending `first: N` Task query over a large overdue backlog returned only the oldest rows, so a task dated today (sorting thousands deep) was never fetched and the Today/Upcoming buckets stayed empty even though the write succeeded. Split into two date-windowed aliased queries — overdue (`lt TODAY`, DESC) + today/future (`gte TODAY`, ASC) — merged and re-bucketed client-side.
- **`DraftFollowupsModal` reseed wiped edits** on parent re-render; **`approveRec` email routing** and the dismiss-after-write ordering corrected.

### 2026-07-09 — Agentforce agent switcher: correct switch mechanism

#### Fixed

- **Agent switching now genuinely re-initializes the conversation.** The in-panel agent picker switches between the org's four employee agents by **re-embedding** the Agentforce Conversation Client (teardown + re-mount, keyed on the active agent id), with one `requestAnimationFrame` between teardown and re-embed so Lightning Out's global component registry settles. Verified live: switching Cumulus Assistant → Data Cloud Agent flips both the panel header AND the greeting ("Hi, I'm Agentforce!…" → "Welcome to Data Cloud Agent!…"), and the choice persists across a refresh.
- **Reverted the in-place `configuration` prop-swap regression** (shipped intra-day): reassigning the mounted frame's `configuration` only relabels the chrome — ACC's inner LWC reads `configuration` once at mount, so the running conversation never switched. The "already registered to another App" console error during re-embed is non-fatal; the fresh session loads regardless.

#### Changed

- Agent-picker chip **docks to the chat panel's top-right edge** when the panel is open (no overlap with the conversation body) and collapses to a small accent dot by the FAB when closed.

### 2026-07-08 — Cumulus Aurora redesign + native chrome + real Agentforce chat

#### Added

- **Cumulus Aurora design language** across all four bundles — a light-mode `:root` token baseline (Fraunces display + Hanken Grotesk body typography), and a set of shared primitives: `ScoreRing`, `StatTile`, `Panel`, `Meter`, `EntityRow`, `HeroBand`, `Eyebrow`, `Pill`, plus a lucide `iconMap` + `Icon` helper. All three cockpits (Retail / Wealth / Commercial) recomposed on the new system.
- **Native Salesforce chrome baked into the React shell** — `AppLauncher` (33-icon waffle), `GlobalSearch` (multi-object), `UserMenu` (Setup / Data Cloud links), and `NotificationBell` (Cases / Opps) as `_shared` components, so each cockpit reads like a first-class in-org app.
- **Real Agentforce chat via the Agentforce Conversation Client (ACC)** on Retail / Wealth / Commercial / Headless — embedded through `@salesforce/agentforce-conversation-client` (Lightning Out 2.0), themed to the Aurora pink AI accent, with a roomier floating panel. Reuses the app's authenticated Salesforce session (no Connected App / OAuth dance).

#### Fixed

- **Waffle nav tiles opened the wrong app.** App Launcher tiles now link by `AppDefinition.DurableId` (the LEX router id), not `DeveloperName`, fixing the "invalid or inaccessible" redirect.
- **Readability on white surfaces** — made light the `:root` token baseline (nothing falls back to dark) and darkened the muted/faint text tokens for WCAG-adequate contrast.

### 2026-07-07 — App Launcher tiles + Dependabot cleanup

#### Added

- **App Launcher tiles for all three apps** (`pages/` + `tabs/`). A UIBundle `CustomApplication` tile can't open the app directly — it lands on `one:noNavItems` because the app renders only at the Salesforce App Domain, which can't be iframed (`frame-ancestors 'self'`) and blocks scripted top-nav out of the LEX tab. Each app now has a Visualforce "launch card" (`<App>Launcher.page`) exposed as a `CustomTab` (`<App>App`); its `target="_top"` button navigates the top window to the App Domain URL — the one browser-sanctioned launch path. Permsets gained matching `pageAccesses` + `tabSettings`.

#### Security

- **Cleared all 60 open Dependabot npm advisories (8 critical, 20 high, 24 medium, 8 low)** via `overrides` across 8 projects. All were transitive: `protobufjs → ^7.6.3` and `esbuild → ^0.28.1` in the four React bundles (protobufjs pulled by the `o11y` telemetry SDK; 2 critical + 5 high); `@babel/core → ^7.29.6` and a scoped `@istanbuljs/load-nyc-config` → `js-yaml ^3.15.0` in the four sibling LWC projects. Runtime `dist/` unaffected — telemetry/build/test deps only; bundles rebuild to identical output hashes.

### 2026-07-07 — live data across all three cockpits + Commercial Company Intel

#### Added

- **Full Customer-360 wired to real org data across all three apps** — the §3b content contract (`full360DataReal.ts`) now fetches accounts / transactions / trades / interactions / cases / CSAT-NPS / opportunities / campaigns / notes from GraphQL + the Data Cloud bridge. All three apps default `core` / `dataCloud` / `agentforce` to real, with per-domain mock fallback via `dataSource.ts`.
- **Live Einstein/Agentforce summaries** — per-section AI briefs via a prompt-flow bridge (`promptClient`), replacing static mock text.
- **CoreLogic Property + MoneyGuidePro plan** on the Commercial 360 (§2 gap closure) — property value / equity / HELOC propensity / risk, and a MoneyGuidePro financial-plan card.
- **Company Intel tab on the Commercial 360** — one tab fusing four corporate signals for business accounts: ZoomInfo firmographics, BoardEx board/governance intel, MSCI ESG profile, and SEC filings. Null-safe with a graceful empty state for non-business accounts. Wired to `CumulusZoomInfoFirmographics__dlm`, `CumulusBoardExExecIntel__dlm`, `CumulusMSCIESG__dlm`, and `SEC_Filings__dlm` via the DC bridge.
- **Book-level Delinquency Watch panel** on the Commercial home dashboard — a `Loan_Delinquencies__dlm` aggregate (delinquent balance + status breakdown). Book-level rather than per-client because the data is not customer-joinable in this org.
- **Design spec + implementation plan** under `docs/superpowers/` for the Commercial Company Intel + Delinquency Watch work.

#### Fixed

- **Stale deployed bundle.** The Company Intel feature commits changed `src/` only; since a UIBundle deploys `dist/` (not `src/`), the committed `ReactCommercial` bundle did not contain the feature. Rebuilt `dist/` so the deployed artifact actually renders Company Intel + Delinquency Watch.

#### Changed

- **`docs/customer-360-inventory-and-gaps.md`** corrected: MSCI ESG is a Commercial corporate-entity signal (not per-holding Wealth); loan delinquency is book-level (not customer-joinable). ZoomInfo / BoardEx / SEC / MSCI / delinquency gaps marked shipped.

### 2026-07-06 — three cockpits live in-org

#### Added

- **Three deployable UI bundles** — `ReactRetail`, `ReactWealth`, `ReactCommercial` — each a standalone Vite build with its own `CustomApplication`, access permission set, and Aurora Glass persona theme (Retail teal, Wealth gold, Commercial copper).
- **`_shared` source library** (non-deployed, inlined via the `@shared` alias): Aurora Glass light-mode theme tokens + `ThemeProvider`, the `executeGraphQL` GraphQL client and `queryDataCloud` Data Cloud client, `useAsyncData`, and the component/chart primitives.
- **`DcBridgeRest` Apex bridge** (`@RestResource /services/apexrest/dc/query`, + test class, 5/5 passing) — runs read-only ANSI SQL against Data Cloud via `ConnectApi.CdpQuery.queryAnsiSqlV2`, since `@AuraEnabled` is uncallable from React.
- **Real-data wiring for ReactRetail's banker home** (`homeDataReal.ts`): live pipeline / open opportunities / open cases (GraphQL), today's schedule (Task + Event), goals (`FinancialGoal`), leads, and a CSAT-ranked "who to call" list (`CSAT_Snowflake__dlm` via the DC bridge, joined to `Account.Name`).
- **`docs/DEPLOYMENT_GUIDE.md`** — runbook for the UIBundle → CustomApplication Lightning-app binding, the App Domain serving URL, and the beta delete-and-redeploy migration.
- **`AGENTS.md`** — project-context primer for AI agents.

#### Fixed

- **In-org rendering blocker.** Apps appeared in the App Launcher but opened blank and redirected to the org default. Root cause: a stale beta-era AppMenuItem plus a missing `<target>CustomApplication</target>` on the bundle metadata. Fix: add the target, keep the `c__` binding, and **delete + redeploy** (a plain redeploy does not clear the stale AppMenuItem). All three now render at `https://storm-16a17dc388fbe6--c.demo.my.salesforce.app/app/c__<Name>`.
- **Home page showing raw account IDs.** GraphQL returns `Id` as a plain string (not `{ value }`-wrapped like every other field); the name-lookup helper keyed on an empty string. Reading `.Id` directly restored real client names.

#### Changed

- Target org re-aliased `jdo-0pz8au` → `jdo-1lrnov` (same org, `storm-16a17dc388fbe6`).
- `README.md` and `CLAUDE.md` refreshed to the multi-bundle reality and the corrected deploy facts.
