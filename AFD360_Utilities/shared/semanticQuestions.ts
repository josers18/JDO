export interface QuestionField {
  name: string;
  label: string;
  numeric: boolean;
  dimension: boolean;
}
export interface QuestionTable {
  name: string;
  label: string;
  fields: QuestionField[];
}

function namedItems(value: unknown): { apiName: string; [key: string]: unknown }[] {
  return Array.isArray(value) ? value.filter(item => typeof item?.apiName === "string" && item.apiName) : [];
}

export function questionTables(model: unknown): QuestionTable[] {
  if (!model || typeof model !== "object" || !("semanticDataObjects" in model)) return [];
  return namedItems(model.semanticDataObjects).map(table => {
    const fields = new Map<string, QuestionField>();
    for (const [role, definitions] of Object.entries({
      dimension: table.semanticDimensions, measurement: table.semanticMeasurements,
    })) {
      for (const item of namedItems(definitions)) {
        const previous = fields.get(item.apiName);
        fields.set(item.apiName, {
          name: item.apiName, label: String(item.label || item.apiName),
          dimension: role === "dimension" || Boolean(previous?.dimension),
          numeric: Boolean(previous?.numeric) || /^(number|decimal|currency|percent|double|integer|long)$/i.test(String(item.dataType)),
        });
      }
    }
    return { name: table.apiName, label: String(table.label || table.apiName), fields: [...fields.values()] };
  }).filter(table => table.fields.length);
}

export function fieldQuestions(field: QuestionField) {
  const questions = [];
  if (field.dimension) questions.push({ kind: "values", label: `Which ${field.label} values are present?` });
  questions.push({ kind: "UNIQUE_COUNT", label: `How many distinct ${field.label} values are there?` });
  if (field.numeric) questions.push(
    { kind: "SUM", label: `What is the total ${field.label}?` },
    { kind: "AVG", label: `What is the average ${field.label}?` },
  );
  return questions;
}

export function questionBody(model: string, table: QuestionTable, field: QuestionField, kind: string, group: string, limit: number) {
  if (!Number.isInteger(limit) || limit < 1) throw Error("Enter a positive whole-number row limit.");
  const expression = (name: string) => ({ tableField: { tableName: table.name, name } });
  const grouping = (name: string) => ({ alias: "category", rowGrouping: true, expression: expression(name) });
  const fields = kind === "values" ? [grouping(field.name)] : [
    ...(group ? [grouping(group)] : []),
    { alias: "answer", expression: expression(field.name), semanticAggregationMethod: "SEMANTIC_AGGREGATION_METHOD_" + kind },
  ];
  return { semanticModelApiName: model, structuredSemanticQuery: { fields, options: { limitOptions: { limit } } } };
}
