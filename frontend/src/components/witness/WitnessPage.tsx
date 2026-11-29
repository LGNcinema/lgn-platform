import { useEffect, useState } from 'react';
import { API_URL } from '../../api';
import type { WitnessEntry } from '../../types';
import { RichText } from '../RichText';
import { useGuideTexts } from '../campfire/guide';

/** The page's eight eras, oldest first (the admin files each quote under one). */
const ERAS = [
  'Before The Common Era',
  '1st-6th Centuries',
  'Medieval & Early Renaissance',
  '17th-18th Centuries (Early Modern)',
  '19th Century',
  'Early-Mid 20th Century',
  'Late 20th Century',
  '21st Century',
];

/** "c. 6th–3rd c. BCE" -> "[C. 6th-3rd C. BCE]"; nothing recorded -> "[-]". */
const formatRecorded = (recorded?: string | null) => {
  const period = recorded?.trim();
  if (!period || period === '—') return '[-]';
  const formatted = period
    .replace(/c\./gi, 'C.')
    .replace(/\bc\b/gi, 'C')
    .replace(/–/g, '-')
    .replace(/bce/gi, 'BCE')
    .replace(/ce/gi, 'CE');
  return `[${formatted}]`;
};

/** "Life > money" -> "Life > Money". */
const formatTag = (tag: string) => tag.replace(/>\s*([a-z])([a-zA-Z]*)/g, (_, p1, p2) => `> ${p1.toUpperCase()}${p2}`);

/**
 * "A witness through time" (`?view=timeline`): a chronological chorus of
 * quotes, era by era -- one era open at a time, the others as links above and
 * below it. The intro and the quotes are edited in the admin's Site pages > A
 * witness through time.
 */
export function WitnessPage() {
  const texts = useGuideTexts();
  const [entries, setEntries] = useState<WitnessEntry[]>([]);
  const [activeEra, setActiveEra] = useState(ERAS[0]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/witness`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<WitnessEntry[]>) : []))
      .then(setEntries)
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const activeEraIdx = ERAS.indexOf(activeEra);
  const erasBefore = ERAS.slice(0, activeEraIdx);
  const erasAfter = ERAS.slice(activeEraIdx + 1);
  const activeQuotes = entries.filter((q) => q.era === activeEra);

  return (
    <div className="timeline-view-wrapper">
      <div className="timeline-header-grid">
        <h1 className="timeline-title-col">A Witness Through Time</h1>
        <RichText text={texts?.witness_intro} className="timeline-desc-col" />
      </div>

      <div className="timeline-table-container">
        <table className="timeline-table">
          <thead>
            <tr>
              <th className="col-period">[Period]</th>
              <th className="col-source">[Source]</th>
              <th className="col-recorded">[Recorded]</th>
              <th className="col-witness">[Witness]</th>
              <th className="col-tag">[Tag]</th>
            </tr>
          </thead>
          <tbody>
            {erasBefore.map((era) => (
              <tr key={era} className="era-nav-row">
                <td className="col-period">
                  <button className="timeline-era-nav-btn" onClick={() => setActiveEra(era)}>
                    {era}
                  </button>
                </td>
                <td colSpan={4}></td>
              </tr>
            ))}

            {erasBefore.length > 0 && (
              <tr className="timeline-spacer-row">
                <td colSpan={5}></td>
              </tr>
            )}

            {activeQuotes.length > 0 ? (
              activeQuotes.map((q, idx) => (
                <tr key={q.id} className="quote-row">
                  {idx === 0 ? (
                    <td className="col-period active-era-cell">
                      <span className="active-era-name">{activeEra}</span>
                    </td>
                  ) : (
                    <td className="col-period"></td>
                  )}
                  <td className="col-source">{q.source}</td>
                  <td className="col-recorded">{formatRecorded(q.recorded)}</td>
                  <td className="col-witness">{q.quote}</td>
                  <td className="col-tag">{q.tag ? formatTag(q.tag) : ''}</td>
                </tr>
              ))
            ) : (
              <tr className="quote-row empty-era-row">
                <td className="col-period active-era-cell">
                  <span className="active-era-name">{activeEra}</span>
                </td>
                <td colSpan={4} className="col-empty-message">
                  No quotes recorded for this era yet.
                </td>
              </tr>
            )}

            {erasAfter.length > 0 && (
              <tr className="timeline-spacer-row">
                <td colSpan={5}></td>
              </tr>
            )}

            {erasAfter.map((era) => (
              <tr key={era} className="era-nav-row">
                <td className="col-period">
                  <button className="timeline-era-nav-btn" onClick={() => setActiveEra(era)}>
                    {era}
                  </button>
                </td>
                <td colSpan={4}></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
