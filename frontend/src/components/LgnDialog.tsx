import { useEffect, useRef, type ReactNode } from 'react';
import './LgnDialog.css';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The small caps label in the top-left corner ("HOW THESE GUIDES ARE MADE"). */
  label: ReactNode;
  /** Extra class for the panel, to set its width and spacing. */
  className?: string;
  /** False where a stray click beside the panel would lose what's typed in it. */
  backdropCloses?: boolean;
  /** "inline": the same panel laid over its container (which must be positioned) instead of over the blurred
   *  page, and the page stays usable. For news that shouldn't stop anyone, like a guide being built. */
  variant?: 'modal' | 'inline';
  children: ReactNode;
}

/**
 * The V3 pop-up: an #EDEDED panel over the blurred page, with a small caps
 * label top-left and "[x]" top-right. Figma: "how these guides are made",
 * the pre-watch card and the Storyboard form.
 *
 * A native <dialog> opened with showModal(), so the browser handles focus,
 * Escape and keeping the rest of the page inert. A click on the backdrop
 * closes it too, unless `backdropCloses` is false. The inline variant opens
 * with show(): no backdrop, nothing made inert.
 */
export function LgnDialog({ open, onClose, label, className, backdropCloses = true, variant = 'modal', children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (variant === 'inline') {
        // show() moves focus into the panel; an inline one is news, so whatever the visitor was on keeps it.
        const was = document.activeElement as HTMLElement | null;
        dialog.show();
        if (was && was !== document.body) was.focus({ preventScroll: true });
        else (document.activeElement as HTMLElement | null)?.blur();
      } else dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, variant]);

  return (
    <dialog
      ref={ref}
      className={`lgn-dialog${variant === 'inline' ? ' lgn-dialog--inline' : ''}${className ? ` ${className}` : ''}`}
      // Escape (and anything else that closes the dialog) reports back.
      onClose={onClose}
      onClick={(e) => {
        // The dialog element itself is the backdrop area; its content is inside.
        if (backdropCloses && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lgn-dialog-inner">
        <div className="lgn-dialog-bar">
          <p className="lgn-label lgn-dialog-label">{label}</p>
          <button type="button" className="lgn-dialog-close lgn-label" aria-label="Close" onClick={onClose}>
            [x]
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
