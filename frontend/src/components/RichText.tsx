import { Fragment, type ReactNode } from 'react';

/**
 * Admin-written text: paragraphs separated by a blank line, single line breaks
 * kept, `**bold**` for a lead-in ("**The Library.** A growing...") and
 * `[text](https://...)` for a link -- or `[text](/?view=for-filmmakers)` for a
 * page on this site. A paragraph whose every line starts "- " is a list
 * (square bullets, as on Invest). A run of "●" (a guide version's dots) is set
 * small, as the popups draw them. Nothing else is interpreted, and no HTML is
 * ever injected: everything renders as React text.
 */
export function RichText({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!(text ?? '').trim()) return null;
  return (
    <div className={className}>
      <RichBlocks text={text} />
    </div>
  );
}

/** RichText's paragraphs and lists with no wrapper, for a container whose
 *  CSS styles its own children (the popups). */
export function RichBlocks({ text }: { text: string | null | undefined }) {
  const paragraphs = (text ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (
    <>
      {paragraphs.map((p, i) => {
        const lines = p.split('\n').map((l) => l.trim());
        return lines.every((l) => l.startsWith('- ')) ? (
          <ul key={i} className="rich-list">
            {lines.map((l, j) => (
              <li key={j}>{inline(l.slice(2))}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{inline(p)}</p>
        );
      })}
    </>
  );
}

/** One line of admin text: bold, links and dots, no paragraphs. */
export function RichInline({ text }: { text: string | null | undefined }) {
  return <>{inline((text ?? '').trim())}</>;
}

/** Admin text split into its lines (a list's items), blank lines and any
 *  leading "- " dropped. */
export const richLines = (text: string | null | undefined) =>
  (text ?? '')
    .split('\n')
    .map((l) => l.trim().replace(/^- /, ''))
    .filter(Boolean);

const TOKEN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|\/[^\s)]*)\)|(●+)|\n/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={key++}>{m[1]}</strong>);
    else if (m[2] !== undefined)
      out.push(
        <a
          key={key++}
          className="rich-link"
          href={m[3]}
          target={m[3].startsWith('http') ? '_blank' : undefined}
          rel={m[3].startsWith('http') ? 'noopener noreferrer' : undefined}
        >
          {m[2]}
        </a>,
      );
    else if (m[4] !== undefined)
      out.push(
        <span key={key++} className="rich-dots" aria-hidden="true">
          {m[4]}
        </span>,
      );
    else out.push(<br key={key++} />);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.map((node, i) => <Fragment key={i}>{node}</Fragment>);
}
