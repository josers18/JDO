import type { ConnectField, ConnectOperation } from "../shared/connect.ts";

const collection = "/ssot/semantic/models";
const model = collection + "/{modelApiName}";
const modelName = {
  name: "modelApiName", location: "path", type: "string", required: true,
  description: "API name of the semantic model.",
};
const page = [
  { name: "limit", location: "query", type: "integer", minimum: 1, description: "Maximum number of items to return." },
  { name: "offset", location: "query", type: "integer", minimum: 0, description: "Number of items to skip." },
  { name: "orderBy", location: "query", type: "string", description: "Sort expression, such as apiName ASC." },
];

// Tableau Semantics is documented separately from the generated Connect REST catalog.
function read(path: string, title: string, description: string, parameters: ConnectOperation["parameters"]): ConnectOperation {
  return { method: "GET", path, title, description, parameters, families: ["Semantic Models"], since: 67 };
}
const allowUnmapped = { name: "allowUnmapped", location: "query", type: "boolean", description: "Include unmapped definitions." };
const readOptions = [
  modelName, allowUnmapped,
  { name: "fieldName", location: "query", type: "string", description: "Filter fields by a substring of their label." },
  { name: "fineGrainSecurity", location: "query", type: "boolean", description: "Apply fine-grained security filtering." },
  { name: "includeModelContent", location: "query", type: "boolean", description: "Include the model definition." },
];
const definitionFields: ConnectField[] = [
  { name: "label", type: "string", description: "Model display label." },
  { name: "description", type: "string", description: "Model description." },
  ...["baseModels", "externalConnections", "fieldsOverrides", "semanticDataObjects", "semanticRelationships",
    "semanticCalculatedDimensions", "semanticCalculatedMeasurements", "semanticGroupings", "semanticLogicalViews",
    "semanticMetrics", "semanticParameters"].map(name => ({ name, type: "array", description: "JSON array of definitions." })),
];
function operation(method: string, path: string, title: string, description: string,
  parameters: ConnectOperation["parameters"], fields?: ConnectField[], examples: Record<string, unknown> = {}): ConnectOperation {
  return { method, path, title, description, parameters, families: ["Semantic Models"], since: 65,
    ...(fields && { body: { required: true, fields, examples } }) };
}
export const semanticModelOperations = [
  read(collection, "List semantic models", "Browse semantic models available to the active org user.", page),
  operation("GET", model, "Get semantic model", "Inspect the model and optionally include its content and table keys.",
    [...readOptions, { name: "includeTableKeys", type: "boolean", location: "query", description: "Include primary keys and key qualifiers." }]),
  ...[
    ["data-objects", "data objects"],
    ["relationships", "relationships"],
    ["calculated-dimensions", "calculated dimensions"],
    ["calculated-measurements", "calculated measurements"],
    ["parameters", "parameters"],
    ["groupings", "groupings"],
  ].map(([path, label]) => read(model + "/" + path, "List " + label, "Browse the model’s " + label + ".", [modelName, ...page])),
  operation("GET", model + "/shallow", "Get shallow model", "Inspect the model without inherited definitions.", readOptions),
  operation("GET", model + "/validate", "Validate model", "Check the model for configuration and structural errors.", [modelName]),
  operation("POST", model + "/clone", "Clone model", "Create an independent copy in the active org.", [modelName]),
  operation("PATCH", model, "Update model", "Update the supplied fields on the selected model.", [modelName, allowUnmapped], definitionFields),
  operation("PUT", model, "Replace model", "Replace the complete definition, including fields and relationships.", [modelName, allowUnmapped], definitionFields),
  operation("DELETE", model, "Delete model", "Permanently delete the selected semantic model.", [modelName]),
  operation("POST", collection, "Create model", "Create a semantic model in the selected data space.", [], [
    { name: "apiName", type: "string", required: true, description: "API name for the new model." },
    { name: "label", type: "string", required: true, description: "Model display label." },
    { name: "dataspace", type: "string", description: "Data space API name." },
    { name: "description", type: "string", description: "Model description." },
  ]),
  operation("POST", "/semantic-engine/gateway", "Run semantic query",
    "Select a saved model or supply its inline definition, then enter the fields, filters, and limits to query.", [], [
      { name: "structuredSemanticQuery", type: "object", required: true, description: "JSON query with fields and optional filters, grouping, and limit options." },
      { name: "semanticModelApiName", type: "string", conditional: true, description: "API name of a published model." },
      { name: "semanticModel", type: "object", description: "Inline model definition for this query." },
      { name: "dataspace", type: "string", description: "Data space API name." },
      { name: "source", type: "string", description: "Query source label." },
  ], {
    "Query one model field": {
      semanticModelApiName: "YourModel",
      structuredSemanticQuery: {
        fields: [{ alias: "sample", rowGrouping: true, expression: { tableField: { tableName: "YourDataObject", name: "YourDimension" } } }],
        options: { limitOptions: { limit: 10 } },
      },
    },
  }),
];
