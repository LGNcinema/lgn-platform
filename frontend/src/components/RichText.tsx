import { Fragment, type ReactNode } from 'react';
import { GuideDots } from './GuideDots';

/**
 * Admin-written text: paragraphs separated by a blank line, single line breaks
 * kept, `**bold**` for a lead-in ("**The Library.** A growing...") and
 * `[text](https://...)` for a link -- or `[text](/?view=for-filmmakers)` for a
 * page on this site. A paragraph whose every line starts "- " is a list
 * (square bullets, as on Invest). A run of "●" (a guide version's dots) is
 * drawn as everywhere on the site (GuideDots), and a paragraph whose every line
 * starts with them is laid out as the versions are in How these guides are made.
 * Pasted arrows ("→") become ">", the site's only arrow (UX). Nothing else is
 * interpreted, and no HTML is ever injected: everything renders as React text.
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
        const tiers = lines.map((l) => /^(?:- )?(●+)\s*(.*)$/.exec(l));
        if (tiers.every((m) => m !== null)) {
          return (
            <ul key={i} className="guide-tiers">
              {tiers.map((m, j) => (
                <li key={j}>
                  <GuideDots count={m[1].length} />
                  <span>{inline(m[2])}</span>
                </li>
              ))}
            </ul>
          );
        }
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

function inline(raw: string): ReactNode[] {
  const text = raw.replace(/[→➔➜⟶]/g, '>').replace(/[←⟵]/g, '<');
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
        <GuideDots key={key++} count={m[4].length} />,
      );
    else out.push(<br key={key++} />);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.map((node, i) => <Fragment key={i}>{node}</Fragment>);
}
