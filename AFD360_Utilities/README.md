# AFD360_Utilities

Local test bench for Agentforce and Data 360 APIs, built for SEs to demo live to customers.

- **Chat (Agent API).** Pick any agent and keep a live multi-turn session going. The chat shows:
  - Ask-page-style tool cards with the full step trail;
  - approval cards for proposed record updates and creates;
  - **HXL cards for any agent's action outputs**, with widget buttons that send your next message;
  - a **Wire** panel with every Salesforce call.
- **MCP.** An MCP Apps host for Salesforce-hosted MCP servers: list and call tools, and render their HXL widgets
  in a sandbox.
- **API (Data 360 Connect REST).** Explore the 36 families in the [Salesforce v68.0 reference](https://developer.salesforce.com/docs/data/connectapi/references/spec).
  Pick a family or search all 428 operations by name, verb, or path. Each operation has its own parameter and
  payload form. Use **Choose from org** for supported path, query, and request body inputs, including
  data spaces, model and lake objects, segments, and configured models. Load more choices when a lookup returns
  a continuation URL. You can also load a Salesforce example, edit fields or JSON, and inspect the response beside Wire. Switch between **Readable**
  and **Raw JSON** for the full response or an inspected record. List responses
  support record inspection and next-page requests when Salesforce returns a matching continuation URL.
  Required and conditional inputs appear first. Expand optional inputs for additional filters and body fields.
  **Reset form** clears the current inputs and response while keeping its call history in Wire.
  Review and approve POST, PATCH, PUT, and DELETE requests before they are sent to the displayed org.
  **Document AI:** operations that take `files` (extract, detect schema, generate schema) get an **Attach document**
  picker; the file is sent inline as base64 and shown shortened on Wire. Extraction output opens in **Readable** as
  a field list with confidence scores. Run Document AI process takes no file; it reads the configuration's source DMO.
- **Query (Data 360).** Browse a data space's objects and run them through the Query API:
  - a SQL editor with catalog autocomplete;
  - REST read forms for data graphs, insights, profiles and Universal ID;
  - a sortable, filterable result grid;
  - vector and hybrid searches joined to their chunk text;
  - **Content → Notes** lists current notes and their linked Account IDs. Run the query to read the first
    full CRM note above the results. Select another row to read its body. A note linked to two accounts has
    a row for each. Notes without a mapped account link have an empty Account ID.
  - **Content → Images, HTML, Documents** reads current files directly from the content version source and joins
    linked accounts when mapped. Files without an account link still appear. Open a result row to view the file
    in Salesforce. Data spaces without the source fields use the mapped document and version objects. See the [Salesforce Files data model](https://help.salesforce.com/s/articleView?id=005314319&type=1).
- **Notebook (Python).** Jupyter-style cells on a Python kernel per org, preloaded with the Data Cloud Python
  connector (`salesforce-cdp-connector`): connect, query a DMO into a pandas DataFrame, chart it. Tables and figures
  render under each cell with a one-line summary (time, rows, Data Cloud vs transfer time, size, HTTP calls). The
  connector's HTTP calls show in the Wire panel, masked, and the Stats tab next to it breaks a cell down by query
  (rows, columns, pages, `queryId`, trace ID, rate limit) with totals across cells.
- **Memory (Agent Memory).** Pick a customer, press **Start conversation**, and talk to the org's real
  `Customer_Context_Agent` as that customer; it greets them by name first. The tab has its own light Messenger look,
  under every app theme. **Live** puts what the customer sees on the left: bubbles, progress chips and approval cards.
  Beside it, **Steps** starts with an optional scenario card and checklist, then shows each turn's reads (which
  context pack), the approval, the record update, the note, and the note turning into a memory, timed. **All calls**
  (six KPI tiles and the masked Wire with Sent and Received) and **Memory** (the customer's memories with their IDs,
  new ones marked New) open as a side bar: a third column from 1400 px, a slide-over below. **New conversation**
  greets again in a fresh session; **Start over** clears everything back to a blank start. **Timeline** shows the same turns as swimlanes
  (Customer, Agent, Salesforce, Agent Memory, Wire) across the session's conversations. Each Wire cell opens that
  turn's calls. **Statements** opens 15 topics to insert, in the same side bar, which stays open as you insert.
  **Prompts** has a **Suggest scenarios** button that reads the customer's memories and the 9 context packs and
  has the org's `AFD360_Suggest_Scenarios` prompt template write up to 5 customer scenarios and 2–3 banker prompts
  built on what's there (about a minute). Each card shows its evidence, the Earlier and Today lines to insert, what
  to look for, and copy buttons for the matching Cumulus Assistant and Claude/ChatGPT prompts. The last set is saved
  per customer until you suggest again. The presenter flow and the Claude/ChatGPT instructions are in
  [docs/context-pack-scenarios.md](docs/context-pack-scenarios.md), generated by `npm run docs:scenarios`.
- **Admin → Orgs.** Org profiles (My Domain plus External Client App key and secret, an optional Data Cloud app
  for the Notebook, and an optional Agent Memory app): test them and switch.
- **17 themes.** Pick one with the picker at the bottom of the rail. HXL cards follow the theme.

```bash
npm install
npm run dev        # http://localhost:5173 (API :3001, widget sandbox :3002, loopback only)
npm test           # stream normalizer, HXL resolver, stats, query, grid and notebook masking tests
npm run notebook:setup   # once, for the Notebook: .venv with the connector, pandas and matplotlib
```

**First run:**
- The app generates `AFD360_MASTER_KEY` in `.env`, which encrypts org secrets in `data/orgs.json`.
- Add an org in **Admin → Orgs**: the My Domain URL plus the consumer key and secret of an External Client App with
  the client credentials flow (example: `../Agentforce_Agent_API`).
- The External Client App needs the scopes `api`, `chatbot_api`, `sfap_api` (Agent API) and `mcp_api` (MCP).
- **Notebook:** the Data Cloud connector can't use that app. The Agent API needs JWT-format tokens, and the
  connector's Data Cloud token exchange rejects them ("invalid subject token"). Add a second External Client App with
  client credentials, JWT tokens **off**, and the scopes `api`, `cdp_api`, `cdp_query_api`, `cdp_profile_api`, then
  enter its key and secret under **Data Cloud app (optional)** in Admin → Orgs. In finsdc3 it's
  `AFD360_Data_Cloud_Client`. Don't add more scopes to the Agent API app: with `cdp_profile_api` added, every token
  request failed with "too many scopes requested".

- **Memory:** it needs a third app, a JWT-bearer External Client App with a certificate. Enter its key, the user it
  logs in as, the agent's **API name** (not its record id) and the PEM private key under **Agent Memory app
  (optional)** in Admin → Orgs. The key is stored encrypted and never sent back to the browser. The app needs the
  scopes `api`, `cdp_api`, `cdp_query_api`, `cdp_profile_api`, `cdp_ingest_api` and `refresh_token`, pre-authorized
  for that user. Reads work with a client-credentials app, but writing a conversation needs `cdp_ingest_api`, and a
  JWT login fails without `refresh_token`. It can't reuse the Agent API app: the token exchange rejects that app's
  JWT-format tokens. The agent has to be an Enterprise Agent registered with Agent Memory, and a memory category
  only reads back if the agent is subscribed to it. The JDO setup is in `../ACE_Context_Packs`.

**HXL cards live:** chat with **Cumulus Assistant** in finsdc3 (v26) and ask "Show me Omega, Inc. and its top open
opportunity". The Search Agent (Coworker) only returns text, so it shows no cards.

**`salesforce/`** holds the HXL pieces deployed to finsdc3:
- four Apex actions (Lead, Account and Opportunity snapshots, Create Task);
- the `DC_Tearsheet_Memory_Updates` prompt flow, which puts a customer's Agent Memory notes in the Account page's AI Summary
  (`DC_Tearsheet` v16): [docs/dc-tearsheet-memory.md](docs/dc-tearsheet-memory.md);
- four widgets and their Lightning types;
- the `AFD360Demo` MCP server;
- the `AFD360_Data_Cloud_Client` External Client App for the Notebook (client credentials, JWT tokens off). The
  consumer key isn't in source, so Salesforce generates one on deploy. Set the client credentials run-as user
  (`clientCredentialsFlowUser`, `admin@finsdc3.demo`) for the target org first, then copy the key and secret into
  Admin → Orgs.

Details, the deploy order and how chat resolves widgets: [docs/hxl.md](docs/hxl.md).

**Docs:**
- [AGENTS.md](AGENTS.md): primer for coding agents (structure, commands, conventions, gotchas).
- [docs/architecture.md](docs/architecture.md): architecture, stream normalization, routes and known issues.
- [docs/hxl.md](docs/hxl.md): HXL in chat and MCP, theming, buttons, org artifacts.
- [docs/dc-tearsheet-memory.md](docs/dc-tearsheet-memory.md): the DC_Tearsheet Latest Updates section, its flow, the
  verification and the Prompt Builder quirks.
- [DESIGN.md](DESIGN.md): visual system (themes, components).
- [PRODUCT.md](PRODUCT.md): who it's for and the design principles.
- [docs/bug-coworker-create-record-agent-api.md](docs/bug-coworker-create-record-agent-api.md): Coworker
  create-record bug report.

`data/` (orgs, conversations, wire logs, HXL caches) and `.env` are gitignored.
