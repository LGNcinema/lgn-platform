import { useEffect, useState, type ReactNode } from 'react';
import './FooterDialogs.css';
import { GiveWidget } from '../GiveWidget';
import { LgnDialog } from '../LgnDialog';

/** Givebutter's signup form (edited in Givebutter). */
const GIVEBUTTER_SIGNUP_ID = 'L4E1vw';

interface Props {
  open: boolean;
  onClose: () => void;
}

/** A Givebutter form in a popup. Mounted at the first open, so pages don't
 *  load it until someone asks for it, and kept so it isn't reloaded on every
 *  open. Givebutter's script (index.html) fills it in. */
function GivebutterDialog({ open, onClose, label, children }: Props & { label: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  return (
    <LgnDialog open={open} onClose={onClose} className="footer-dialog" label={label}>
      <div className="footer-dialog-widget">{mounted && children}</div>
    </LgnDialog>
  );
}

/**
 * "Newsletter": Givebutter's signup form. Signups go to Givebutter, which
 * feeds the donor records and sends the monthly email (Karson, 2026-12). (The
 * Storyboard form's monthly-email box signs up through the API instead:
 * backend app/givebutter.py.)
 */
export function NewsletterDialog(props: Props) {
  return (
    <GivebutterDialog label="Newsletter" {...props}>
      <givebutter-widget id={GIVEBUTTER_SIGNUP_ID}></givebutter-widget>
    </GivebutterDialog>
  );
}

/** "Give": the same giving form as the Invest page. */
export function GiveDialog(props: Props) {
  return (
    <GivebutterDialog label="Give" {...props}>
      <GiveWidget />
    </GivebutterDialog>
  );
}
