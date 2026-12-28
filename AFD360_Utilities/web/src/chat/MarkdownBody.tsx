import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Agents write a single newline to mean a line break, and some put <br> in table cells: render both as breaks.
// Any other raw HTML stays literal text; it is never parsed as HTML.
type MdNode = { type: string; value?: string; children?: MdNode[] };
const BR = /^<br\s*\/?>$/i;
function remarkLineBreaks() {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((c): MdNode[] => {
      if (c.type === "html" && BR.test(c.value!.trim())) return node.type === "root" ? [] : [{ type: "break" }];
      if (c.type === "text" && c.value!.includes("\n"))
        return c.value!.split("\n").flatMap((v, i) => [...(i ? [{ type: "break" }] : []), ...(v ? [{ type: "text", value: v }] : [])]);
      walk(c);
      return [c];
    });
  };
  return walk;
}
const REMARK = [remarkGfm, remarkLineBreaks];

// Kept in its own module and loaded lazily by MessageView, so an empty chat never downloads the markdown stack.
export function MarkdownBody({ children, components }: { children: string; components?: Components }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK} components={components}>
      {children}
    </ReactMarkdown>
  );
}
