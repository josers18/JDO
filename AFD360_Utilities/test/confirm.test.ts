import { describe, expect, it } from "vitest";
import { answersByText, confirmAnswer, confirmItemId, proposalInputs, proposalName } from "../shared/confirm.ts";
import type { ConfirmItem } from "../shared/types.ts";

// What Customer_Context_Agent v12 sends for an Agent Script action with require_user_confirmation (finsdc3, 2026-12-30).
const scriptItem: ConfirmItem = {
  type: "copilotActionInput/customer_request_179iw0000006YDV",
  value: { details: "Customer wants account alerts sent by text message." },
  property: "",
};
const coworkerItem: ConfirmItem = {
  type: "copilotActionInput/UpdateRecordFields",
  value: { toolId: "t-1", recordDetailInput: { id: "001", data: {} } },
};

describe("confirm items", () => {
  it("ids an item by its toolId, or by its position when it has none", () => {
    expect(confirmItemId(coworkerItem, 3)).toBe("t-1");
    expect(confirmItemId(scriptItem, 0)).toBe("0");
  });

  it("answers Agent Script confirmations by text and Coworker proposals by Reply", () => {
    expect(answersByText([scriptItem])).toBe(true);
    expect(answersByText([coworkerItem])).toBe(false);
    expect(answersByText([])).toBe(false);
  });
});

describe("confirmAnswer", () => {
  const p = (items: ConfirmItem[]) => ({ confirmMessageId: "m-1", items });

  it("says yes for an approved Agent Script confirmation", () => {
    expect(confirmAnswer(p([scriptItem]), "approve", ["0"])).toEqual({
      request: { type: "Text", text: "yes" },
      status: "approved",
      approvedToolIds: ["0"],
      label: "✅ Approved 1 of 1 proposed change",
    });
  });

  it("says no for a rejected one, or when only part of several is approved", () => {
    expect(confirmAnswer(p([scriptItem]), "reject").request).toEqual({ type: "Text", text: "no" });
    const two = [scriptItem, { ...scriptItem, type: "copilotActionInput/other_1" }];
    const partial = confirmAnswer(p(two), "approve", ["1"]);
    expect(partial.request).toEqual({ type: "Text", text: "no" });
    expect(partial.status).toBe("rejected");
  });

  it("replies with the approved Coworker items and cancels on reject", () => {
    const other = { ...coworkerItem, value: { ...(coworkerItem.value as object), toolId: "t-2" } };
    const partial = confirmAnswer(p([coworkerItem, other]), "approve", ["t-2"]);
    expect(partial.request).toEqual({ type: "Reply", inReplyToMessageId: "m-1", reply: [other] });
    expect(partial.status).toBe("partially-approved");
    expect(partial.approvedToolIds).toEqual(["t-2"]);
    expect(confirmAnswer(p([coworkerItem]), "reject").request).toEqual({ type: "Cancel", inReplyToMessageId: "m-1" });
  });

  it("approves every item when no ids are given", () => {
    expect(confirmAnswer(p([coworkerItem]), "approve").status).toBe("approved");
  });
});

describe("proposal display", () => {
  it("names the action without its org-specific suffix", () => {
    expect(proposalName(scriptItem.type)).toBe("Customer request");
    expect(proposalName("copilotActionInput/UpdateRecordFields")).toBe("UpdateRecordFields");
  });

  it("lists the model's filled-in inputs, skipping blanks and nested values", () => {
    expect(proposalInputs({ caseNumber: "00001690", details: "Pay date is Jan 1.", extra: "", nested: { a: 1 } })).toEqual([
      { key: "caseNumber", label: "Case number", value: "00001690" },
      { key: "details", label: "Details", value: "Pay date is Jan 1." },
    ]);
    expect(proposalInputs(null)).toEqual([]);
  });
});
