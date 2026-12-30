import { useId, useState, type FormEvent } from 'react';
import './GiveWidget.css';
import { LgnDialog } from './LgnDialog';
import { RichText } from './RichText';
import { useGuideTexts } from './campfire/guide';

/** "Join the crew": a dollar for each part of the platform, plus 50c for card
 *  fees. The "Why" text below spells it out: change them together. */
const CREW_AMOUNT = '3.50';

/** What was typed, as an amount: digits and at most two decimals. */
const toAmount = (typed: string) => typed.replace(/[^\d.]/g, '').match(/^\d{0,6}(\.\d{0,2})?/)?.[0] ?? '';

/** The campaign's page with the gift filled in (Givebutter's "URL
 *  parameters": help.givebutter.com/en/articles/4868782). LGN's is a Form
 *  campaign, so the page is the checkout; adding /donate to a Form's link
 *  redirects and drops the gift. Null when the admin's link is missing or
 *  isn't a link. */
function checkoutUrl(campaign: string, amount: string, monthly: boolean): string | null {
  try {
    const url = new URL(campaign.trim());
    if (url.protocol !== 'https:') return null;
    url.searchParams.set('amount', amount);
    url.searchParams.set('frequency', monthly ? 'monthly' : 'once');
    return url.href;
  } catch {
    return null;
  }
}

/** The same checkout as a page made to sit inside another, the one
 *  Givebutter's own "Donate" button opens. Null when the link isn't a
 *  campaign's page on givebutter.com, which then opens in a new tab. */
function embedUrl(checkout: string): string | null {
  const url = new URL(checkout);
  const slug = url.pathname.match(/^\/(?:c\/)?([\w-]+)\/?$/)?.[1];
  if (!slug || !/^(www\.)?givebutter\.com$/.test(url.hostname)) return null;
  return `https://givebutter.com/embed/c/${slug}?${url.searchParams}&goalBar=false`;
}

/**
 * Giving, in its two places: under Invest's Give row and the footer's popup. LGN's
 * own form (UX, 2026-12) picks the gift; "Continue" opens Givebutter's
 * checkout in a popup over the page (Karson, 2026-12), which takes the
 * donor's details and the payment: none of it passes through us. The texts and
 * the campaign's link are the admin's (Site pages > Invest).
 */
export function GiveWidget() {
  const texts = useGuideTexts();
  const id = useId();
  const [monthly, setMonthly] = useState(true);
  const [crew, setCrew] = useState(true);
  const [own, setOwn] = useState('');
  const [why, setWhy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<string | null>(null);
  const embed = checkout && embedUrl(checkout);

  // The crew is monthly; a one-time gift is always the giver's own amount.
  const joining = monthly && crew;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const amount = joining ? CREW_AMOUNT : own;
    if (!(Number(amount) > 0)) {
      setHint('Enter an amount.');
      return;
    }
    const url = checkoutUrl(texts?.give_url ?? '', amount, monthly);
    if (!url) {
      setHint('Online giving is on its way. Until then, email us to give.');
      return;
    }
    setHint(null);
    if (embedUrl(url)) setCheckout(url);
    else window.open(url, '_blank', 'noopener');
  };

  return (
    <div className="give">
      <div className="give-panel">
        <form className="give-form" noValidate onSubmit={onSubmit}>
          <div className="give-frequency" role="radiogroup" aria-label="How often">
            {[false, true].map((value) => (
              <label key={String(value)} className={monthly === value ? 'is-on' : ''}>
                <input
                  type="radio"
                  name={`${id}-frequency`}
                  checked={monthly === value}
                  onChange={() => {
                    setMonthly(value);
                    setHint(null);
                  }}
                />
                {value ? 'Monthly' : 'One-time'}
              </label>
            ))}
          </div>

          {monthly && (
            <div className="give-crew">
              <p className="lgn-label give-label">Join the crew</p>
              <button
                type="button"
                className={`give-amount${joining ? ' is-on' : ''}`}
                aria-pressed={joining}
                onClick={() => {
                  setCrew(true);
                  setHint(null);
                }}
              >
                ${CREW_AMOUNT} a month
              </button>
              <div className="give-why">
                <button type="button" aria-expanded={why} aria-controls={`${id}-why`} onClick={() => setWhy(!why)}>
                  Why ${CREW_AMOUNT}?
                </button>
                <div id={`${id}-why`} hidden={!why}>
                  <p>A dollar for each part of the LGN Cinema platform, plus 50&cent; for card fees:</p>
                  <ol>
                    <li>The Library: guides for any film</li>
                    <li>LGN Presents: our monthly short</li>
                    <li>The Storyboard: where our stories shape a larger one</li>
                  </ol>
                  <p>That&rsquo;s $42 a year: Douglas Adams&rsquo; answer to life, the universe, and everything.</p>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="lgn-label give-label" htmlFor={`${id}-own`}>
              {monthly ? 'Or select your own amount' : 'Select your own amount'}
            </label>
            <div className={`give-amount${joining ? '' : ' is-on'}`}>
              <input
                id={`${id}-own`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="$Other"
                value={own && `$${own}`}
                onFocus={() => setCrew(false)}
                onChange={(e) => {
                  setOwn(toAmount(e.target.value));
                  setHint(null);
                }}
              />
              <span aria-hidden="true">USD</span>
            </div>
          </div>

          <div>
            <button type="submit" className="lgn-btn give-continue">
              Continue
            </button>
            <p className="give-note" role="status">
              {hint ?? <>Continue opens Givebutter&rsquo;s secure checkout.</>}
            </p>
          </div>
        </form>

        <div className="give-details">
          <RichText text={texts?.invest_side} className="give-side" />
          <RichText text={texts?.invest_small} className="give-small" />
        </div>
      </div>

      <LgnDialog
        open={!!embed}
        onClose={() => setCheckout(null)}
        className="give-checkout"
        label="Give to LGN Cinema"
        backdropCloses={false}
      >
        {checkout && embed && (
          <div className="give-checkout-body">
            {/* `payment` lets Apple Pay and Google Pay be offered inside it. */}
            <iframe src={embed} title="Givebutter's secure checkout" allow="payment" />
            <p className="give-note">
              Having trouble?{' '}
              <a href={checkout} target="_blank" rel="noopener noreferrer">
                Open the checkout in a new tab
              </a>
              .
            </p>
          </div>
        )}
      </LgnDialog>
    </div>
  );
}
