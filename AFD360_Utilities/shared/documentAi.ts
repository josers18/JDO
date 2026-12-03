const isNode = (
  v: unknown,
): v is { type: string; value: unknown; confidence_score?: number } =>
  !!v && typeof v === "object" && "type" in v && "value" in v;

// Extract-data returns each file's fields as a JSON string of {type, value, confidence_score} nodes; unwrap them.
function unwrap(node: unknown): unknown {
  if (!isNode(node)) return node;
  const { value, confidence_score: score } = node;
  if (Array.isArray(value)) return value.map(unwrap);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, unwrap(v)]),
    );
  const text = value === null ? "—" : String(value);
  return typeof score === "number"
    ? `${text} · ${Math.round(score * 100)}%`
    : text;
}

// Salesforce HTML-escapes the quotes in this string (`{&quot;a&quot;: …}`).
const unescapeHtml = (t: string) =>
  t.replace(
    /&(quot|#34|#39|apos|lt|gt|amp);/g,
    (_, e: string) =>
      ({
        quot: '"',
        "#34": '"',
        "#39": "'",
        apos: "'",
        lt: "<",
        gt: ">",
        amp: "&",
      })[e]!,
  );

export function decodeExtraction(text: string): unknown | undefined {
  try {
    const parsed: unknown = JSON.parse(
      text.includes("&") ? unescapeHtml(text) : text,
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const entries = Object.values(parsed);
    return entries.length && entries.every(isNode)
      ? unwrap({ type: "object", value: parsed })
      : undefined;
  } catch {
    return;
  }
}
