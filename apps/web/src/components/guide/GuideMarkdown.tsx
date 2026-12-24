import React from 'react';

/** Renders inline `**bold**` and `` `code` `` without raw HTML (content is static repo data). */
function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-[#F5F6FA]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="rounded bg-white/10 px-1 py-px font-mono text-[11px] text-[#F5F6FA]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'ul' | 'ol'; items: { text: string; children: string[] }[] };

function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of source.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const ol = /^(\d+)\.\s+(.*)$/.exec(line);
    const ul = /^-\s+(.*)$/.exec(line);
    const nested = /^\s{2,}-\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (nested && last && last.kind !== 'p' && last.items.length > 0) {
      last.items[last.items.length - 1].children.push(nested[1]);
    } else if (ol || ul) {
      const kind = ol ? 'ol' : 'ul';
      const text = (ol ? ol[2] : ul![1]) ?? '';
      if (last && last.kind === kind) last.items.push({ text, children: [] });
      else blocks.push({ kind, items: [{ text, children: [] }] });
    } else {
      blocks.push({ kind: 'p', text: line.trim() });
    }
  }
  return blocks;
}

export const GuideMarkdown: React.FC<{ source: string }> = ({ source }) => (
  <div className="space-y-3 text-xs leading-relaxed text-[#D1D5DB]">
    {parseBlocks(source).map((b, i) => {
      if (b.kind === 'p') return <p key={i}>{renderInline(b.text)}</p>;
      const List = b.kind === 'ol' ? 'ol' : 'ul';
      return (
        <List key={i} className={`space-y-1.5 pl-5 ${b.kind === 'ol' ? 'list-decimal' : 'list-disc'}`}>
          {b.items.map((item, j) => (
            <li key={j}>
              {renderInline(item.text)}
              {item.children.length > 0 && (
                <ul className="mt-1 list-[circle] space-y-1 pl-5">
                  {item.children.map((c, k) => (
                    <li key={k}>{renderInline(c)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </List>
      );
    })}
  </div>
);
