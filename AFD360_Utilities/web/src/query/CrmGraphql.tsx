import { useState } from "react";
import { api, QueryCallError } from "../api";
import { WirePanel } from "../chat/WirePanel";
import { crmAccountId, crmQueries, type AccountContext, type CrmPreset } from "../../../shared/crmGraphql";
import type { OrgSummary, WireEntry } from "../../../shared/types";

const button = "rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-semibold hover:bg-tint disabled:opacity-50";

export function CrmQuestion({ org, accountId, addWire }: {
  org: OrgSummary; accountId?: string; addWire: (wire: WireEntry[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [account, setAccount] = useState<AccountContext>();
  const [stages, setStages] = useState<{ stage: string; count: number }[]>([]);
  const [cursor, setCursor] = useState<string>();
  async function run(after?: string) {
    setBusy(true);
    setMessage("");
    if (!after) { setStages([]); setAccount(undefined); setCursor(undefined); }
    try {
      const { result, wire } = await api.crmGraphql(org.id, accountId ? "account" : "stages", accountId, after);
      addWire(wire);
      const messages = result.errors?.map(e => e.message) ?? [];
      if (accountId) {
        const rows = result.data?.uiapi?.query?.Account?.edges;
        if (rows?.length) setAccount(rows[0].node);
        else if (!messages.length) messages.push("No account visible with this ID.");
      } else {
        const page = result.data?.uiapi?.aggregate?.Opportunity;
        if (page) {
          const rows = page.edges.map(({node}) => ({stage: node.aggregate.StageName?.value ?? "(No stage)", count: node.aggregate.Id.count.value}));
          setStages(previous => after ? [...previous, ...rows] : rows);
          setCursor(page.pageInfo.hasNextPage ? page.pageInfo.endCursor : undefined);
          if (!rows.length && !after) messages.push("No opportunities returned.");
        }
      }
      setMessage(messages.join(" "));
    } catch (e) {
      if (e instanceof QueryCallError) addWire(e.wire);
      setMessage((e as Error).message);
    } finally { setBusy(false); }
  }
  return <section className="space-y-2 font-sans text-sm">
    <button className={button} disabled={busy || (accountId !== undefined && !crmAccountId(accountId))} onClick={() => run()}>
      {busy ? "Loading…" : accountId === undefined ? "Count opportunities by stage" : "Explore CRM account"}
    </button>
    {message && <p role="status" className="break-words text-ink-2">{message}</p>}
    {account && <div className="space-y-2 rounded-lg border border-line p-3">
      <a className="font-semibold underline" href={org.myDomain + "/" + account.Id} target="_blank" rel="noreferrer">{account.Name?.value ?? account.Id}</a>
      {(["Contacts","Opportunities"] as const).map(label => {
        const related = account[label];
        return <div key={label}><h4 className="font-semibold">{label}{related?.pageInfo.hasNextPage ? " (first 10)" : ""}</h4>
          {related?.edges.length ? <ul>{related.edges.map(({node}) => <li key={node.Id}>
            <a className="underline" target="_blank" rel="noreferrer" href={org.myDomain + "/" + node.Id}>{node.Name?.value ?? node.Id}</a>
            {"StageName" in node && node.StageName?.value && " · " + node.StageName.value}
          </li>)}</ul> : <p className="text-ink-3">{related ? "None returned" : "Unavailable"}</p>}
        </div>;
      })}
    </div>}
    {stages.length > 0 && <table className="w-full text-left"><thead><tr><th>Stage</th><th className="text-right">Opportunities</th></tr></thead>
      <tbody>{stages.map(row => <tr className="border-t border-line" key={row.stage}><td>{row.stage}</td><td className="text-right tabular-nums">{row.count.toLocaleString()}</td></tr>)}</tbody></table>}
    {cursor && <button className={button} disabled={busy} onClick={() => run(cursor)}>Load more stages</button>}
  </section>;
}

export function CrmGraphql({ org }: { org?: OrgSummary }) {
  const [preset, setPreset] = useState<CrmPreset>("stages");
  const [id, setId] = useState("");
  const [wire, setWire] = useState<WireEntry[]>([]);
  return <div className="grid h-full min-w-0 grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
    <section className="min-w-0 space-y-4 overflow-auto p-5">
      <h1 className="text-xl font-semibold">CRM GraphQL</h1>
      <label className="block text-sm">Question<select value={preset} className="block w-full rounded-lg border border-line bg-surface p-2" onChange={e => setPreset(e.target.value as CrmPreset)}>
        <option value="stages">How many opportunities are in each stage?</option>
        <option value="account">Which contacts and opportunities belong to this account?</option>
      </select></label>
      {preset === "account" && <label className="block text-sm">Salesforce Account ID<input value={id} onChange={e => setId(e.target.value.trim())} className="block w-full rounded-lg border border-line bg-surface p-2" /></label>}
      {org ? <CrmQuestion key={preset + id} org={org} accountId={preset === "account" ? id : undefined} addWire={entries => setWire(old => [...old, ...entries])} /> : <p>Choose an org in Admin to run a query.</p>}
      <details><summary className="cursor-pointer text-sm">GraphQL query</summary><pre className="mt-2 whitespace-pre-wrap break-words text-xs">{crmQueries[preset]}</pre></details>
    </section>
    <WirePanel wire={wire} title="Wire" highlightTurn={null} />
  </div>;
}
