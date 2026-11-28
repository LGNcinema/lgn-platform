import { useRef, useState } from 'react';
import './MobileHeader.css';
import { LgnDialog } from '../components/LgnDialog';
import type { SiteView } from '../components/chrome/SiteHeader';
import { usePublishHeaderBottom } from '../components/chrome/headerBottom';

interface Props {
  currentView: SiteView;
  theme: 'light' | 'dark';
  onNavigate: (view: SiteView) => void;
}

const MENU: { view: SiteView; label: string }[] = [
  { view: 'about', label: 'About' },
  { view: 'invest', label: 'Invest' },
  { view: 'storyboard', label: 'Storyboard' },
];

/**
 * The phone header (Figma mobile, the top of every frame): the LGN icon at
 * the top left, back to the landing page, and "Menu" at the top right. Menu
 * opens the full-screen menu (Figma: the About / Invest / Storyboard frame):
 * the desktop header's three links, in the 32px size, under the icon, with
 * "[x]" to close. It is the shared pop-up (LgnDialog), with the icon in place
 * of its label, so focus, Escape and the backdrop behave like every popup.
 */
export function MobileHeader({ currentView, theme, onNavigate }: Props) {
  const headerRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  usePublishHeaderBottom(headerRef);

  const icon = theme === 'dark' ? '/images/lgn-icon-white.svg' : '/images/lgn-icon-black.svg';
  const go = (view: SiteView) => {
    setOpen(false);
    onNavigate(view);
  };

  return (
    <header ref={headerRef} className="m-header">
      <button type="button" className="m-header-logo" onClick={() => onNavigate('campfire')}>
        <img src={icon} alt="LGN home" />
      </button>
      <button type="button" className="lgn-link m-header-menu" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Menu
      </button>

      <LgnDialog
        open={open}
        onClose={() => setOpen(false)}
        className="m-menu"
        label={
          <button type="button" className="m-header-logo" onClick={() => go('campfire')}>
            <img src={icon} alt="LGN home" />
          </button>
        }
      >
        <nav className="m-menu-links" aria-label="Main">
          {MENU.map(({ view, label }) => (
            <button
              key={view}
              type="button"
              className={`m-menu-link${currentView === view ? ' active' : ''}`}
              aria-current={currentView === view ? 'page' : undefined}
              onClick={() => go(view)}
            >
              {label}
            </button>
          ))}
        </nav>
      </LgnDialog>
    </header>
  );
}
