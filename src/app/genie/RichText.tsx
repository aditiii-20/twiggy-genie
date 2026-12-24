import type { ReactNode } from "react";

/** Bold, lists and paragraphs, which is all Genie writes. Built from React nodes, so a reply can never add HTML. */
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*)/g).map((piece, i) => (/^\*\*[^*]+\*\*$/.test(piece) ? <strong key={i} className="font-semibold">{piece.slice(2, -2)}</strong> : piece));

export function RichText({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    const list = item !== null;
    const value = item?.[1] ?? line;
    const last = blocks.at(-1);
    if (value.trim() === "") blocks.push({ list: false, lines: [] });
    else if (last && last.list === list && last.lines.length > 0) last.lines.push(value);
    else blocks.push({ list, lines: [value] });
  }
  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.filter((b) => b.lines.length > 0).map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc space-y-1 pl-5 marker:text-chili">{b.lines.map((l, j) => <li key={j}>{inline(l)}</li>)}</ul>
        ) : (
          <p key={i}>{b.lines.flatMap((l, j) => (j === 0 ? inline(l) : [<br key={`br${j}`} />, ...inline(l)]))}</p>
        ),
      )}
    </div>
  );
}
