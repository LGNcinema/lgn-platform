/** The Givebutter donation widget's id (edited in Givebutter). */
const GIVEBUTTER_WIDGET_ID = 'Lyl381';

/**
 * Giving, in its two places: the Invest page and the footer's "Give" popup.
 * Today it is Givebutter's own widget (its script, in index.html, fills it
 * in); LGN's own panel will take its place here.
 */
export function GiveWidget() {
  return <givebutter-widget id={GIVEBUTTER_WIDGET_ID}></givebutter-widget>;
}
