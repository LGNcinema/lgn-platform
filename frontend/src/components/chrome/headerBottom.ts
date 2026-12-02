import { useLayoutEffect, type RefObject } from 'react';

/**
 * Publish where the header ends, as --header-bottom, for the pages that have
 * to clear it. offsetTop + offsetHeight rather than a viewport rect: the
 * header is absolutely positioned, and a rect would change with scroll.
 * Shared with the mobile header (MobileHeader.tsx).
 */
export function usePublishHeaderBottom(headerRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty('--header-bottom', `${Math.ceil(el.offsetTop + el.offsetHeight)}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--header-bottom');
    };
  }, [headerRef]);
}
