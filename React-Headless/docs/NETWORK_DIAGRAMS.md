# How the relationship network works

[User guide](ACCOUNT_RELATIONSHIP_NETWORK.md) · [Release artifacts](../artifacts.md) · [Deployment](DEPLOYMENT_GUIDE.md#updating-the-relationship-network)

## Sources and surfaces

```mermaid
flowchart LR
    CRM["Salesforce Accounts, Contacts and active links"]
    Products["Financial accounts visible to the viewer"]
    D360["Data 360 CRM and synthetic paths"]
    CRM -->|UI API| G["GraphQL structure and product reads"]
    Products --> G
    D360 --> Bridge["DcBridgeRest"]
    Demo["Demo Standard Access"] --> Access["Account Network Access"]
    Access -->|Run Apex| Controller
    Demo --> Read["Account Network Relationship Read"]
    Read -->|Read visible account links| CRM
    D360 --> Controller["AccountNetworkController"]
    Bridge --> React["Wealth, Commercial and Retail V2"]
    Controller --> Native["Account Relationship Network LWC"]
    G --> React
    G --> Native
    Rules["Shared network source"] -->|Vite| React
    Rules -->|sync-network.mjs| Engine["Generated networkEngine.js"]
    Engine --> Native
    CRM -->|User mode| Widget["BusinessProfileWidgetController"]
    Widget --> Structure["Structure tab"]
```

- Compare the profile’s **Structure** tab with direct **Company structure** and **CRM contacts** paths on the same Account. [The profile](../../DC_BusinessProfileWidget/docs/DIAGRAMS.md) has its own Apex implementation.
- **All paths** can add simulated links. A source label explains the relationship. A customer color requires separate product evidence. A green household identifies the Salesforce record type.
- The graph checks access to endpoints. Changing the selected banker changes the book. The signed-in user’s permissions still govern record access.

## Exploring an account

```mermaid
sequenceDiagram
    autonumber
    actor Viewer
    participant UI as Graph
    participant Sources as CRM and Data 360
    participant Metrics as Shared metrics
    Viewer->>UI: Choose an account or open a record
    UI->>Sources: Request connections and product evidence
    Sources-->>UI: Visible records, roles and available balances
    UI->>Metrics: Direct nodes and paths
    Metrics-->>UI: Influence, category cards and node bands
    loop Explore the same account
        Viewer->>UI: Select a branch, expand all, filter or collapse
        opt Additional branch data needed
            UI->>Sources: Read the requested branch
            Sources-->>UI: Additional visible connections
        end
        UI->>UI: Merge by ID and lay out visible paths
        UI->>Metrics: Recalculate from the current graph
        Metrics-->>UI: Updated ranges and coverage
    end
```

- The book is a picker. Choosing an account establishes the center. Lightning starts with the current Account.
- **Expand all** opens two levels. Select another node to go deeper. **Collapse all** restores direct links in the current filter.
- Dragging, panning and fitting change positions only. A node outside the viewport still counts while it belongs to the expanded graph.

## Relationship influence

```mermaid
flowchart TD
    Map["Visible graph"] --> Unique["Distinct IDs excluding the center"]
    Unique --> Counts["Counts by record or customer type"]
    Unique --> Owners["Connected primary owners with usable USD balances"]
    Owners --> Sum["Sum each owner's USD balance once"]
    Sum --> Band["Round the total to cents and choose a USD band"]
    Band --> KPI["Relationship influence and coverage"]
    Owners --> Groups["Group totals and individual bands"]
    Unique --> Links["Visible CRM household memberships"]
    Links --> Rollup["Household member ranges"]
    Owners --> Rollup
```

- Example with two valued owners, a household and an ordinary Contact. The first owner appears twice through different paths. The graph counts four connections and reports coverage of two out of four.
- If the owners hold $1,140,000 and $1,280,000, their individual bands are each $1M–$2M. The combined $2,420,000 produces **$2M–$3M**. The household can display that same band without increasing influence.
- A missing amount produces a dash when no owner qualifies. A verified zero produces $0. See [eligibility and rounding](ACCOUNT_RELATIONSHIP_NETWORK.md#read-relationship-influence-and-balance-ranges) for partial data and negative balances.
