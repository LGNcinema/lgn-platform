/**
 * HomePagePanel -- Site pages > Home page: the demo video behind the (i)
 * button at the bottom right of the home page. The page's other text is fixed.
 */
import { PanelHead } from './Fields';
import { SiteTextsForm } from './SiteTextsForm';

export function HomePagePanel() {
  return (
    <div className="apnl">
      <PanelHead
        title="Home page"
        description={
          <>
            The (i) button at the bottom right of the home page opens this video. Saving updates the site straight away.{' '}
            <a href="/" target="_blank" rel="noreferrer">
              View the live page
            </a>
          </>
        }
      />
      <SiteTextsForm
        title="Demo video"
        fields={[
          {
            key: 'demo_video_url',
            label: 'Video link',
            rows: 1,
            help: 'A Vimeo or YouTube link (a private Vimeo link keeps its hash). While this is empty, the popup says the video is on its way.',
          },
        ]}
      />
    </div>
  );
}
