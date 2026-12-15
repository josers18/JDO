import { describe, expect, it } from "vitest";
import { fieldQuestions, questionBody, questionTables } from "../shared/semanticQuestions";

describe("semantic question builder", () => {
  const [table] = questionTables({ semanticDataObjects: [{
    apiName: "Accounts", semanticDimensions: [{ apiName: "Region", label: "Sales region" }],
    semanticMeasurements: [{ apiName: "Revenue", dataType: "Currency" }],
  }] });
  it("uses labels for questions and API names for grouped requests", () => {
    expect(fieldQuestions(table.fields[0]).map(q => q.kind)).toEqual(["values", "UNIQUE_COUNT"]);
    expect(fieldQuestions(table.fields[1]).map(q => q.kind)).toContain("AVG");
    const body = questionBody("Sales", table, table.fields[1], "AVG", "Region", 5);
    expect(body.structuredSemanticQuery.fields).toEqual([
      { alias: "category", rowGrouping: true, expression: { tableField: { tableName: "Accounts", name: "Region" } } },
      { alias: "answer", expression: { tableField: { tableName: "Accounts", name: "Revenue" } }, semanticAggregationMethod: "SEMANTIC_AGGREGATION_METHOD_AVG" },
    ]);
    expect(() => questionBody("Sales", table, table.fields[0], "values", "", 0)).toThrow();
  });
});
