/**
 * PopupsPanel -- Site pages > Popups: the wording of the site's explanatory
 * popups (Karson, 2026-12), each its own card. Their titles, buttons, form
 * labels and the guide versions' names and dots stay in the code.
 */
import { PanelHead } from './Fields';
import { FORMAT_HELP, SiteTextsForm } from './SiteTextsForm';

const LINE_HELP = '**Bold** and [text](https://...) work here; one line only.';
const LINES_HELP = 'One per line. **Bold** and [text](https://...) work in each.';
const DOTS_HELP = `${FORMAT_HELP} "●●●●" sets a guide version's dots, drawn small as in the popup.`;

export function PopupsPanel() {
  return (
    <div className="apnl">
      <PanelHead
        title="Popups"
        description="The text of the site's popups. Saving updates the site straight away; each popup's title and buttons stay as they are."
      />
      <SiteTextsForm
        title="Watch. Reflect. Practice. (home page)"
        fields={[
          { key: 'popup_wrp_lead', label: 'Opening line', rows: 3, help: LINE_HELP },
          {
            key: 'popup_wrp_steps',
            label: 'The steps',
            rows: 6,
            help: `${LINES_HELP} They're numbered in order; start each with its **bold** name.`,
          },
        ]}
      />
      <SiteTextsForm
        title="How “LGN Presents” works (home page)"
        fields={[
          { key: 'popup_presents_lead', label: 'Opening line', rows: 2, help: LINE_HELP },
          { key: 'popup_presents_body', label: 'Text', rows: 14, help: DOTS_HELP },
        ]}
      />
      <SiteTextsForm
        title="How these guides are made (home page and every story)"
        fields={[
          { key: 'popup_guides_intro', label: 'Above the versions', rows: 4, help: FORMAT_HELP },
          { key: 'popup_guides_universal', label: '●  Universal.', rows: 2, help: LINE_HELP },
          { key: 'popup_guides_ai', label: '●●  AI-started.', rows: 2, help: LINE_HELP },
          { key: 'popup_guides_lgn', label: '●●●  LGN.', rows: 2, help: LINE_HELP },
          { key: 'popup_guides_filmmaker', label: '●●●●  Filmmaker.', rows: 2, help: LINE_HELP },
          {
            key: 'popup_guides_outro',
            label: 'Below the versions (above "Made a film?")',
            rows: 6,
            help: FORMAT_HELP,
          },
        ]}
      />
      <SiteTextsForm
        title="Need support? (every story)"
        fields={[{ key: 'popup_support', label: 'Text', rows: 14, help: FORMAT_HELP }]}
      />
      <SiteTextsForm
        title="Share (every story)"
        fields={[{ key: 'popup_share', label: 'Line above the buttons', rows: 2, help: LINE_HELP }]}
      />
      <SiteTextsForm
        title="Go further (World practice)"
        fields={[{ key: 'popup_go_further_note', label: 'Note under the links', rows: 2, help: LINE_HELP }]}
      />
      <SiteTextsForm
        title="Storyboard terms (the Storyboard form)"
        fields={[{ key: 'popup_storyboard_terms', label: 'Terms', rows: 7, help: LINES_HELP }]}
      />
    </div>
  );
}
