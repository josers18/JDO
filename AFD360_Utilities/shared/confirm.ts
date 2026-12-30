import type { ConfirmItem, ConfirmStatus } from "./types.ts";

const toolIdOf = (value: unknown) => {
  const id = (value as { toolId?: unknown } | null)?.toolId;
  return typeof id === "string" ? id : undefined;
};

// The approval card ids each proposal the same way, so the ids it sends back match these.
export const confirmItemId = (item: ConfirmItem, index: number) => toolIdOf(item.value) ?? String(index);

// Agent Script actions with require_user_confirmation send only the model's inputs, without a toolId. They ignore a
// Reply (the turn ends empty) and run on a plain "yes", so they're answered by text.
export const answersByText = (items: ConfirmItem[]) => items.length > 0 && items.every((i) => !toolIdOf(i.value));

export interface ConfirmAnswer {
  request: Record<string, unknown>;
  status: ConfirmStatus;
  approvedToolIds?: string[];
  label: string;
}

const count = (n: number, of: number) => `${n} of ${of} proposed change${of === 1 ? "" : "s"}`;

export function confirmAnswer(
  pending: { confirmMessageId: string; items: ConfirmItem[] },
  decision: "approve" | "reject",
  toolIds?: string[],
): ConfirmAnswer {
  const { items, confirmMessageId } = pending;
  const ids = items.map(confirmItemId);
  const approved = decision === "approve" ? items.filter((_, n) => !toolIds || toolIds.includes(ids[n])) : [];
  // A text "yes" approves everything the agent asked about, so approving only part of it has to be a "no".
  const text = answersByText(items);
  if (!approved.length || (text && approved.length < items.length)) {
    return {
      request: text ? { type: "Text", text: "no" } : { type: "Cancel", inReplyToMessageId: confirmMessageId },
      status: "rejected",
      label: "✖ Rejected the proposed changes",
    };
  }
  return {
    request: text ? { type: "Text", text: "yes" } : { type: "Reply", inReplyToMessageId: confirmMessageId, reply: approved },
    status: approved.length === items.length ? "approved" : "partially-approved",
    approvedToolIds: items.flatMap((item, n) => (approved.includes(item) ? [ids[n]] : [])),
    label: `✅ Approved ${count(approved.length, items.length)}`,
  };
}

// "copilotActionInput/place_travel_notice_179iw0000006YDV" → "Place travel notice"; Coworker names stay as they are.
export function proposalName(type: string): string {
  const name = type.replace(/^copilotActionInput\//, "").replace(/^EmployeeCopilot__/, "");
  const script = name.match(/^([a-z][a-z0-9_]*?)_[0-9A-Za-z]{15,18}$/);
  if (!script) return name;
  const words = script[1].replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The inputs an Agent Script proposal carries, as label/value pairs for the approval card.
export function proposalInputs(value: unknown): { key: string; label: string; value: string }[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => (typeof v === "string" && v.trim() !== "") || typeof v === "number" || typeof v === "boolean")
    .map(([key, v]) => {
      const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
      return { key, label: words.charAt(0).toUpperCase() + words.slice(1), value: String(v) };
    });
}
