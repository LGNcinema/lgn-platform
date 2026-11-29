/**
 * FilmmakersPagePanel -- Site pages > For filmmakers: the page's text. The
 * form itself (film, role, contact) is fixed; its requests arrive in Feedback
 * and requests > Filmmaker requests.
 */
import { PanelHead } from './Fields';
import { FORMAT_HELP, SiteTextsForm } from './SiteTextsForm';

export function FilmmakersPagePanel() {
  return (
    <div className="apnl">
      <PanelHead
        title="For filmmakers"
        description={
          <>
            The For filmmakers page&rsquo;s text. Saving updates the site straight away.{' '}
            <a href="/?view=for-filmmakers" target="_blank" rel="noreferrer">
              View the live page
            </a>
          </>
        }
      />
      <SiteTextsForm
        title="Text"
        fields={[
          {
            key: 'filmmakers_side',
            label: 'Left column (under "For filmmakers")',
            rows: 6,
            help: FORMAT_HELP,
          },
          {
            key: 'filmmakers_intro',
            label: 'Intro (above the form)',
            rows: 4,
            help: FORMAT_HELP,
          },
        ]}
      />
    </div>
  );
}
