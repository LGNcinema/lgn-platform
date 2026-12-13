import { useEffect, useState } from 'react';
import './JoinDialog.css';
import { LgnDialog } from '../LgnDialog';

/** Givebutter's signup form (edited in Givebutter). */
const GIVEBUTTER_SIGNUP_ID = 'L4E1vw';

/**
 * "Join us": Givebutter's signup form in a popup. Signups go to Givebutter,
 * which feeds the donor records and sends the monthly email (Karson,
 * 2026-12); its form keeps its own style, so it opens in a popup. (The
 * Storyboard form's monthly-email box signs up through the API instead:
 * backend app/givebutter.py.)
 */
export function JoinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Mounted at the first open, so pages don't load Givebutter's form until
  // someone asks for it, and kept so it isn't reloaded on every open.
  // Givebutter's script (index.html) fills it in.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  return (
    <LgnDialog open={open} onClose={onClose} className="join-dialog" label="Join us">
      <div className="join-widget">{mounted && <givebutter-widget id={GIVEBUTTER_SIGNUP_ID}></givebutter-widget>}</div>
    </LgnDialog>
  );
}
