# Tableau Semantics Layer API Reference

**Base URL:** `https://<your-instance>.my.salesforce.com/services/data/v65.0/...`

> Empirically v65.0. The Quick Start guide says `POST /semantic/models/` but the published reference uses `PUT /ssot/semantic/models/{newApiName}` for create+replace and `PATCH` for partial updates.

## Authoring Administration endpoints

| Method | Path | Operation | Body |
|---|---|---|---|
| GET | `/ssot/semantic/models` | List models | — |
| GET | `/ssot/semantic/models/{apiNameOrId}` | Get full model (all collections inlined) | — |
| GET | `/ssot/semantic/models/{apiNameOrId}/shallow` | Get model w/o inherited definitions | — |
| **PUT** | `/ssot/semantic/models/{apiNameOrId}` | Create or full replace | SemanticModelInputRepresentation |
| PATCH | `/ssot/semantic/models/{apiNameOrId}` | Partial update | SemanticModelInputRepresentation |
| DELETE | `/ssot/semantic/models/{apiNameOrId}` | Delete | — |
| POST | `/ssot/semantic/models/{apiNameOrId}/clone` | Clone | (parameters in body) |
| GET | `/ssot/semantic/models/{apiNameOrId}/validate` | Validate structure | — |

### Discovered sub-endpoints (not in public spec)

The full-model GET response exposes URL pointers like `semanticDataObjectsUrl`. Each sub-endpoint accepts its own GET:

| Method | Path |
|---|---|
| GET | `/ssot/semantic/models/{m}/data-objects` |
| GET | `/ssot/semantic/models/{m}/relationships` |
| GET | `/ssot/semantic/models/{m}/calculated-dimensions` |
| GET | `/ssot/semantic/models/{m}/calculated-measurements` |
| GET | `/ssot/semantic/models/{m}/groupings` |
| GET | `/ssot/semantic/models/{m}/parameters` |

## SemanticModelInputRepresentation (envelope)

```jsonc
{
  // BaseAnalyticsInput
  "apiName": "My_Model",
  "label": "My Model",
  "description": "...",
  "dataspace": "default",

  // Collections — each item shape captured below
  "semanticDataObjects":           [ /* DataObjects */ ],
  "semanticRelationships":         [ /* Relationships (joins) */ ],
  "semanticCalculatedDimensions":  [ /* row-level calculated cols */ ],
  "semanticCalculatedMeasurements":[ /* aggregate calculations */ ],
  "semanticMetrics":               [ /* metrics for Tableau Pulse */ ],
  "semanticGroupings":             [ /* groupings */ ],
  "semanticLogicalViews":          [ /* virtual data objects */ ],
  "semanticParameters":            [ /* parameters */ ],
  "fieldsOverrides":               [ /* field-level overrides */ ],
  "baseModels":                    [ /* models this extends */ ],
  "externalConnections":           [ /* federation */ ],

  // Metadata
  "agentEnabled": false,           // expose to Agentforce
  "categories": ["Sales"],         // Marketing | Commerce | Sales | Service | Other
  "queryUnrelatedDataObjects": "Union",  // Allow | Disallow | Union
  "currency": { "useOrgDefault": true }
}
```

## Collection item shapes (empirically captured)

### SemanticDataObject

```jsonc
{
  "apiName": "Account1",                     // unique within model
  "label": "Account",
  "dataObjectName": "ssot__Account__dlm",    // points to Data 360 DLO/DMO API name
  "dataObjectType": "Dmo",                   // Dmo | Dlo | ...
  "tableType": "...",
  "shouldIncludeAllFields": true,
  "filters": [],
  "semanticDimensions": [
    {
      "apiName": "Account_Id1",
      "label": "Account Id",
      "dataObjectFieldName": "ssot__Id__c",  // actual DLO/DMO field
      "dataType": "Text",                    // Text | Number | Date | Boolean | DateTime
      "displayCategory": "Discrete",         // Discrete | Continuous
      "semanticDataType": "None",
      "sortOrder": "Ascending",              // Ascending | Descending | None
      "isVisible": true
    }
  ],
  "semanticMeasurements": [
    {
      "apiName": "Amount_msr",
      "label": "Amount",
      "dataObjectFieldName": "ssot__Amount__c",
      "dataType": "Number",
      "displayCategory": "Continuous",
      "aggregationType": "Sum"               // Sum | Avg | Count | ...
    }
  ]
}
```

### SemanticRelationship

```jsonc
{
  "apiName": "Case_to_Account",
  "label": "Case → Account",
  "leftSemanticDefinitionApiName": "Case",
  "rightSemanticDefinitionApiName": "Account1",
  "cardinality": "ManyToMany",               // OneToOne | OneToMany | ManyToOne | ManyToMany
  "joinType": "Auto",                        // Auto | Inner | Left | Right | Full
  "isEnabled": true,
  "criteria": [
    {
      "joinOperator": "Equals",              // Equals | NotEquals | GreaterThan | ...
      "leftFieldType": "TableField",         // TableField | Constant | ...
      "leftSemanticFieldApiName": "Account",
      "rightFieldType": "TableField",
      "rightSemanticFieldApiName": "Account_Id1"
    }
  ]
}
```

### SemanticCalculatedMeasurement

```jsonc
{
  "apiName": "Total_Cases_clc",
  "label": "Total Cases",
  "expression": "COUNT([Case].[Case_Id])",   // HTML-encoded in stored payloads
  "aggregationType": "UserAgg",              // UserAgg = use formula's own aggregator
  "totalAggregationType": "Sum",
  "dataType": "Number",
  "decimalPlace": 2,
  "directionality": "Up",                    // Up | Down
  "displayCategory": "Continuous",
  "level": "AggregateFunction",              // AggregateFunction | Row
  "semanticDataType": "None",
  "sentiment": "SentimentTypeUpIsGood",      // SentimentTypeUpIsGood | SentimentTypeUpIsBad | SentimentNone
  "shouldTreatNullsAsZeros": false,
  "sortOrder": "None",
  "isVisible": true,
  "isOverrideBase": false,
  "filters": []
}
```

### SemanticCalculatedDimension

Same shape as CalculatedMeasurement minus aggregation, with `level: "Row"` typically:

```jsonc
{
  "apiName": "Low_Balance_clc",
  "label": "Low Balance",
  "expression": "[Deposits].[current_balance] < 5000",
  "dataType": "Boolean",                     // result type
  "displayCategory": "Discrete",
  "level": "Row"
}
```

### SemanticMetric

Used by Tableau Pulse for AI-driven insights:

```jsonc
{
  "apiName": "Total_Cases_mtc",
  "label": "Total Cases",
  "isCumulative": false,
  "isQueryable": "Queryable",
  "measurementReference": { "calculatedFieldApiName": "Total_Cases_clc" },
  "timeDimensionReference": {
    "tableFieldReference": { "fieldApiName": "Created_Date1", "tableApiName": "Case" }
  },
  "additionalDimensions": [
    { "tableFieldReference": { "fieldApiName": "Case_Status", "tableApiName": "Case" } }
  ],
  "timeGrains": [],
  "filters": [],
  "aggregationType": "UserAgg",
  "insightsSettings": {
    "singularNoun": "Case",
    "pluralNoun": "Cases",
    "sentiment": "SentimentTypeUpIsBad",
    "insightsDimensionsReferences": [
      { "tableFieldReference": { "fieldApiName": "Case_Status", "tableApiName": "Case" } }
    ],
    "insightTypes": [
      { "type": "TopContributors",                 "enabled": true },
      { "type": "BottomContributors",              "enabled": true },
      { "type": "ComparisonToExpectedRangeAlert",  "enabled": true },
      { "type": "TrendChangeAlert",                "enabled": true },
      { "type": "ConcentratedContributionAlert",   "enabled": true },
      { "type": "TopDrivers",                      "enabled": true },
      { "type": "TopDetractors",                   "enabled": true },
      { "type": "CurrentTrend",                    "enabled": true }
    ]
  }
}
```

### SemanticLogicalView

A virtual data object built from one or more underlying data objects:

```jsonc
{
  "apiName": "Campaign_Attribution_lv",
  "label": "Campaign Attribution",
  "isQueryable": "Queryable",
  "filters": [],
  "referenceIntegritySemanticDataObjects": [],
  "semanticDataObjects": [
    /* same shape as top-level SemanticDataObject, with logicalViewId set */
  ]
}
```

> Logical views appear inline on full-model GET only — no separate sub-endpoint.

## Semantic Query API

| Method | Path | Body |
|---|---|---|
| **POST** | `/services/data/v65.0/semantic-engine/gateway` | SemanticQueryRequest |

### SemanticQueryRequest

```jsonc
{
  "dataspace": "default",
  "source": "...",
  "semanticModel": { /* reference */ },
  "structuredSemanticQuery": {
    /* dimensions, measures, filters, sorts, limit */
  }
}
```

### SemanticQueryResponse

```jsonc
{
  "status": "Completed",
  "queryResults": {
    "queryMetadata": { "fields": { /* result column metadata */ } },
    "queryData":     { "rows":   [ /* result rows */ ] }
  }
}
```

Errors:

```jsonc
{ "errorCode": "...", "message": "..." }
```

## Build flow

```
1. PUT  /services/data/v65.0/ssot/semantic/models/{newApiName}
        body: SemanticModelInputRepresentation

2. GET  /services/data/v65.0/ssot/semantic/models/{newApiName}/validate

3. (After viz creation) Validate numbers via:
   POST /services/data/v65.0/semantic-engine/gateway
        body: SemanticQueryRequest
```

## Gotchas (empirical)

- **A second direct relationship between two objects that already join through a third fails.** Adding `Account → Fraud_Pattern_Flagged_Txns` on the model that already has `Account → Financial_Account_Transaction → Fraud_Pattern_Flagged_Txns` returns `Cyclic relationship detected between semantic data objects`. `POST /ssot/semantic/models/{m}/relationships` is the sub-endpoint that rejects it. Replacing the existing link was not tested and is a model-wide change, so check the other questions on the model before doing it.
- **`GET` returns calc expressions HTML-encoded** (`&amp;`, `&quot;`, `&#39;`, `&gt;`). A model you clone from a GET payload fails on POST with `Formula validation failure: Syntax Error ... at: '&#39;'`. Run `html.unescape` on every `expression` before the POST.
- **Descriptions over 255 characters fail on create.** A cloned model with a long description on one of its objects fails with `Description: data value too large`. The error names the objects in the batch, not the one at fault. Count apostrophes as 5 characters each, since they are stored as `&#39;`. The failure was seen on object descriptions; field and calc descriptions were not tested.
- **Field descriptions alone may not change how the agent maps a business term to a field.** In `Web_Engagements` the agent kept saying there was no browser, OS or device field after the field descriptions were added. A `businessPreferences` line that names the term and the field fixed it:
  `# Browser or browser name questions use Browser Name (cdp_sys_BrowserName). Operating system or OS questions use OS Family (cdp_sys_OSFamily). Device or device type questions use Device Type (cdp_sys_DeviceType).`
  Add that line to the extension's `bp_lines`, then re-apply and re-run the questions.
