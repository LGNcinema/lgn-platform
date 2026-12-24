import './GiveDialog.css';
import { GiveWidget } from '../GiveWidget';
import { LgnDialog } from '../LgnDialog';

/** The footer's "Give to LGN": Invest's giving form in a popup. */
export function GiveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <LgnDialog open={open} onClose={onClose} className="give-dialog" label="Give to LGN Cinema">
      <div className="give-dialog-body">{open && <GiveWidget />}</div>
    </LgnDialog>
  );
}
