/**
 * HomePagePanel -- Site pages > Home page: the video behind the "Tutorial"
 * button at the bottom right of the home page, and whether the film cards'
 * loglines are in capitals. The page's other text is fixed.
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
            The tutorial video and the film cards. Saving updates the site straight away.{' '}
            <a href="/" target="_blank" rel="noreferrer">
              View the live page
            </a>
          </>
        }
      />
      <SiteTextsForm
        title="Tutorial video"
        fields={[
          {
            key: 'demo_video_url',
            label: 'Video link',
            rows: 1,
            help: 'Opens from the "Tutorial" button at the bottom right of the home page. A Vimeo or YouTube link (a private Vimeo link keeps its hash). While this is empty, the popup says the video is on its way.',
          },
        ]}
      />
      <SiteTextsForm
        title="Film cards"
        fields={[
          {
            key: 'logline_caps',
            kind: 'toggle',
            off: 'off',
            label: 'Show loglines in capitals',
            help: 'The grey line under each film’s title on the home page. Off: it reads as you typed it, with only the film’s and director’s names in capitals.',
          },
        ]}
      />
    </div>
  );
}
