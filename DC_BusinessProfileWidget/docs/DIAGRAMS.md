# Diagrams — Business Profile Widget

## Tabs (default visibility)

```mermaid
flowchart LR
    subgraph Tabs
        O[Overview]
        H[Pipeline]
        C[Credit]
        S[Structure]
        L[Location]
        I[Insight]
    end
```

Each tab can be hidden with the matching **Show … tab** property.

---

## Structure data

```mermaid
flowchart LR
    H["Account parent and children"] --> A["Distinct related Account IDs"]
    J["Active standard and FSC account links"] --> A
    A --> R["Company roles and count"]
    R --> Chart["Organization chart"]
    R --> Summary["Overview and Structure"]
    C["Active AccountContactRelation rows"] --> P["Distinct readable people"]
    F["Direct Contacts when no junction exists"] --> P
    P -->|Key contacts enabled| List["Key contacts"]
    P -->|Key contacts hidden| Featured["Featured person if available"]
    Featured --> Chart
```

- The chart merges duplicate company paths by ID. Multiple roles can describe a single company.
- A matching Person Contact opens its Person Account. An ordinary Contact opens its own record.
- [Network](../../React-Headless/docs/NETWORK_DIAGRAMS.md) also reads Data 360 paths. Only its direct CRM paths are comparable with Structure.

## Field source decision (conceptual)

```mermaid
flowchart TD
    M[Mapping string] --> F{Starts with flow:?}
    F -->|yes| FL[Read from assembly Flow output]
    F -->|no| V{Valid Account path?}
    V -->|yes| Q[SELECT in SOQL]
    V -->|no| L2[Legacy: treat as Flow variable name]
```

Exact behavior is implemented in **`BusinessProfileWidgetController`** (`buildFromSoql`, `mergeFlowIntoProfile`, `isFlowToken`).

---

[ARCHITECTURE.md](ARCHITECTURE.md)
