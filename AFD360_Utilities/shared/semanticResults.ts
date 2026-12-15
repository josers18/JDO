type Dict = Record<string, unknown>;
const object = (v: unknown): Dict => v && typeof v === "object" && !Array.isArray(v) ? v as Dict : {};

export function semanticResults(body: unknown, request: unknown) {
  const result = object(object(body).queryResults);
  const data = object(result.queryData);
  if (!Array.isArray(data.rows)) return;
  const rows: unknown[][] = [];
  for (const row of data.rows) {
    const values = object(row).values;
    if (!Array.isArray(values)) return;
    rows.push(values);
  }
  const submitted = object(object(request).structuredSemanticQuery).fields;
  const labels = new Map<string, string>();
  if (Array.isArray(submitted)) {
    for (const item of submitted) {
      const f = object(item);
      const source = object(object(f.expression).tableField).name;
      if (typeof source !== "string" || typeof f.alias !== "string") continue;
      const method = String(f.semanticAggregationMethod ?? "").replace(/^SEMANTIC_AGGREGATION_METHOD_/, "");
      if (f.alias === "category" || f.alias === "answer")
        labels.set(f.alias, method ? method.toLowerCase().replaceAll("_", " ") + " · " + source : source);
    }
  }
  const columns = new Map<number, string>();
  for (const [alias, spec] of Object.entries(object(object(result.queryMetadata).fields))) {
    const index = object(spec).placeInOrder;
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || columns.has(index)) return;
    columns.set(index, labels.get(alias) ?? alias);
  }
  const width = rows.reduce((max, row) => Math.max(max, row.length), columns.size);
  if ([...columns.keys()].some(i => i >= width)) return;
  return { rows, columns: Array.from({ length: width }, (_, i) => columns.get(i) ?? `Column ${i + 1}`), metadata: result.queryMetadata };
}
