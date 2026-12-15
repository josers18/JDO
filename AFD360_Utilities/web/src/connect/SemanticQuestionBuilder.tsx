import { useState } from "react";
import type { ConnectOperation } from "../../../shared/connect";
import type { WireEntry } from "../../../shared/types";
import { fieldQuestions, questionBody, questionTables, type QuestionTable } from "../../../shared/semanticQuestions";
import { ResourcePicker } from "./ResourcePicker";
import { callConnect } from "./resourceOptions";

const control = "block w-full min-w-0 rounded-lg border border-line bg-surface p-2 text-sm";
const modelField = { name: "semanticModelApiName", type: "string", description: "Saved semantic model." };

export function SemanticQuestionBuilder({ orgId, version, maxVersion, operations, append, apply }: {
  orgId: string; version: number; maxVersion: number; operations: ConnectOperation[];
  append: (wire: WireEntry[]) => void; apply: (body: ReturnType<typeof questionBody>) => void;
}) {
  const [model, setModel] = useState("");
  const [tables, setTables] = useState<QuestionTable[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [tableName, selectTable] = useState("");
  const [fieldName, selectField] = useState("");
  const [kind, selectKind] = useState("");
  const [group, selectGroup] = useState("");
  const [limit, setLimit] = useState("10");
  const table = tables.find(t => t.name === tableName) ?? tables[0];
  const field = table?.fields.find(f => f.name === fieldName) ?? table?.fields[0];
  const questions = field ? fieldQuestions(field) : [];
  const question = questions.find(q => q.kind === kind) ?? questions[0];
  const list = operations.find(o => o.method === "GET" && o.path === "/ssot/semantic/models" && o.since <= version);
  function changeModel(name: string) {
    setModel(name); setTables([]); selectTable(""); selectField(""); selectKind(""); selectGroup(""); setMessage("");
  }
  async function load() {
    setBusy(true); setMessage(""); setTables([]);
    try {
      const reply = await callConnect({ operation: "GET /ssot/semantic/models/{modelApiName}", version,
        values: { modelApiName: model.trim(), includeModelContent: "true" } }, orgId, false);
      append(reply.wire);
      if (reply.error) throw Error(reply.error);
      const items = questionTables(reply.wire.at(-1)?.responseBody);
      setTables(items);
      if (!items.length) setMessage("This model returned no data-object dimensions or measurements.");
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  }
  return <details open className="space-y-3 rounded-lg border border-line p-3">
    <summary className="cursor-pointer text-sm font-semibold">Build a question</summary>
    <fieldset disabled={busy} className="space-y-2">
      <label className="block text-xs">Question model<input className={control} value={model} placeholder="Model API name" onChange={e => changeModel(e.target.value)} /></label>
      {list && <ResourcePicker field={modelField} source={{operation: list, path: list.path, rows: "items", column: "apiName"}}
        params={{}} value={model} orgId={orgId} version={version} maxVersion={maxVersion} append={append} select={changeModel} />}
      <button className="rounded-lg border border-line px-3 py-1.5 text-sm disabled:opacity-50" disabled={!model.trim()} onClick={load}>{busy ? "Loading fields…" : "Load model fields"}</button>
    </fieldset>
    {table && field && question && <div className="grid gap-3 text-xs">
      <label>Data object<select aria-label="Data object" className={control} value={table.name} onChange={e => { selectTable(e.target.value); selectField(""); selectKind(""); selectGroup(""); }}>
        {tables.map(t => <option key={t.name} value={t.name}>{t.label}</option>)}</select></label>
      <label>Field<select aria-label="Field" className={control} value={field.name} onChange={e => { selectField(e.target.value); selectGroup(""); selectKind(""); }}>
        {table.fields.map(f => <option key={f.name} value={f.name}>{f.label}</option>)}</select></label>
      <label>Question<select aria-label="Question" className={control} value={question.kind} onChange={e => selectKind(e.target.value)}>
        {questions.map(q => <option key={q.kind} value={q.kind}>{q.label}</option>)}</select></label>
      {question.kind !== "values" && <label>Break down by<select aria-label="Break down by" className={control} value={group} onChange={e => selectGroup(e.target.value)}>
        <option value="">Overall</option>{table.fields.filter(f => f.dimension && f.name !== field.name).map(f => <option key={f.name} value={f.name}>{f.label}</option>)}</select></label>}
      <label>Maximum result rows<input type="number" min="1" className={control} value={limit} onChange={e => setLimit(e.target.value)} /></label>
      <button className="justify-self-start rounded-lg bg-action px-3 py-2 text-sm font-semibold text-action-ink" onClick={() => {
        try { apply(questionBody(model.trim(), table, field, question.kind, group, Number(limit))); setMessage("Request body filled. Review it below."); }
        catch (e) { setMessage((e as Error).message); }
      }}>Use question in request body</button>
    </div>}
    {message && <p role="status" className="text-xs text-ink-2">{message}</p>}
  </details>;
}
