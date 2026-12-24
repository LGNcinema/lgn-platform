/**
 * InvestPagePanel -- Site pages > Invest: the page's text (Karson, 2026-12).
 * The row titles (Build / Share / Give), their buttons and the Givebutter
 * giving form are fixed; the gift itself is taken on Givebutter.
 */
import { PanelHead } from './Fields';
import { FORMAT_HELP, SiteTextsForm } from './SiteTextsForm';

const LIST_HELP = `${FORMAT_HELP} A paragraph of "- " lines is a bulleted list.`;

export function InvestPagePanel() {
  return (
    <div className="apnl">
      <PanelHead
        title="Invest"
        description={
          <>
            The Invest page&rsquo;s text. Saving updates the site straight away. &ldquo;Continue&rdquo; on
            the giving form opens your Givebutter campaign.{' '}
            <a href="/?view=invest" target="_blank" rel="noreferrer">
              View the live page
            </a>
          </>
        }
      />
      <SiteTextsForm
        title="Text"
        fields={[
          {
            key: 'invest_intro',
            label: 'Intro (above Build, Share, Give)',
            rows: 4,
            help: `${FORMAT_HELP} Its paragraphs run together on desktop; phones put a blank line between them.`,
          },
          { key: 'invest_build', label: 'Build', rows: 6, help: LIST_HELP },
          { key: 'invest_share', label: 'Share', rows: 6, help: LIST_HELP },
          { key: 'invest_give', label: 'Give (above the giving form, here and in the footer’s popup)', rows: 4, help: LIST_HELP },
          { key: 'invest_side', label: 'Giving details (beside the giving form; under it on phones)', rows: 5, help: FORMAT_HELP },
          { key: 'invest_small', label: 'Small print', rows: 5, help: FORMAT_HELP },
          {
            key: 'give_url',
            label: 'Givebutter campaign link',
            rows: 1,
            help: 'A Form campaign’s own page, e.g. https://givebutter.com/your-campaign. The form opens it with the amount and frequency filled in. The campaign must offer one-time and monthly giving. While this is empty, the form says online giving is on its way.',
          },
        ]}
      />
    </div>
  );
}
