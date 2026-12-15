import { expect, it } from "vitest";
import { semanticResults } from "../shared/semanticResults";

it("matches row positions to metadata and identifies the grouped field from the request", () => {
  const body = { queryResults: { queryMetadata: { fields: { total: { placeInOrder: 1 }, category: { placeInOrder: 0 } } },
    queryData: { rows: [{ values: ["Closed", 0] }, { values: [null, 9] }] } } };
  const request = { structuredSemanticQuery: { fields: [{ alias: "category", expression: { tableField: { name: "Case_Status" } } }] } };
  expect(semanticResults(body, request)).toMatchObject({ columns: ["Case_Status", "total"], rows: [["Closed", 0], [null, 9]] });
  expect(semanticResults({ queryResults: { queryData: { rows: [] } } }, {})).toMatchObject({ rows: [] });
  expect(semanticResults({ errors: ["Unavailable"] }, {})).toBeUndefined();
});
