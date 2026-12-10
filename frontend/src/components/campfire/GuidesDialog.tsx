import './GuidesDialog.css';
import { LgnDialog } from '../LgnDialog';
import type { GuideVersion } from '../../types';
import { RichBlocks, RichInline } from '../RichText';
import { useGuideTexts } from './guide';

interface Props {
  open: boolean;
  onClose: () => void;
  /** "For filmmakers >": opens that page. */
  onOpenFilmmakers?: () => void;
}

/** The four guide versions, from least to most curated (Figma popup 2). The
 *  dots before each are its place (1-4); each one's line in the popup is
 *  admin text (`popup_guides_<key>`, Site pages > Popups). */
export const GUIDE_TIERS: { key: GuideVersion; label: string }[] = [
  { key: 'universal', label: 'Universal' },
  { key: 'ai', label: 'AI-started' },
  { key: 'lgn', label: 'LGN' },
  { key: 'filmmaker', label: 'Filmmaker' },
];

/** A version's place, 1 (Universal) to 4 (Filmmaker). */
export const tierRank = (version: GuideVersion) => GUIDE_TIERS.findIndex((t) => t.key === version) + 1;

/** "●●●●" for a version or its place (1-4). */
export const tierDots = (tier: number | GuideVersion) => '●'.repeat(typeof tier === 'number' ? tier : tierRank(tier));

/**
 * "How these guides are made". Figma popup 2 -- opened from a film page's
 * label of the same name and the landing page's "How guides work." Its text
 * is admin Site pages > Popups; the versions' names and dots, "Made a film?"
 * and the button are fixed.
 */
export function GuidesDialog({ open, onClose, onOpenFilmmakers }: Props) {
  const texts = useGuideTexts();
  return (
    <LgnDialog open={open} onClose={onClose} className="guides-dialog" label="How these guides are made">
      <div className="guides-dialog-body">
        <RichBlocks text={texts?.popup_guides_intro} />
        <ul className="guides-dialog-tiers">
          {GUIDE_TIERS.map((tier, i) => (
            <li key={tier.label}>
              <span className="guides-dialog-dots" aria-hidden="true">
                {tierDots(i + 1)}
              </span>
              <span>
                <strong>{tier.label}.</strong> <RichInline text={texts?.[`popup_guides_${tier.key}`]} />
              </span>
            </li>
          ))}
        </ul>
        <RichBlocks text={texts?.popup_guides_outro} />
        {onOpenFilmmakers && (
          <div className="guides-dialog-cta">
            <p>Made a film?</p>
            <button
              type="button"
              className="lgn-btn"
              onClick={() => {
                onClose();
                onOpenFilmmakers();
              }}
            >
              For filmmakers
            </button>
          </div>
        )}
      </div>
    </LgnDialog>
  );
}
