import type { ConnectInput } from "../../../shared/connect";
import type { WireEntry } from "../../../shared/types";

export async function callConnect(input: ConnectInput, orgId: string, approved: boolean) {
  const response = await fetch("/api/connect/call", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, orgId, approved }),
  });
  let reply: { wire?: WireEntry[]; error?: string };
  try {
    reply = await response.json();
    if (!reply || (!Array.isArray(reply.wire) && typeof reply.error !== "string")) throw Error();
  } catch {
    throw Error(`AFD360 returned an incomplete API response (HTTP ${response.status}). Check the local API server before sending again.`);
  }
  return { wire: reply.wire ?? [], error: response.ok ? undefined : (reply.error ?? `HTTP ${response.status}`) };
}
