/**
 * Shows the "Back to top" link once the contents have scrolled out of view
 * above the window. It is an ordinary link: hidden while it is not needed, so it
 * is never a hidden control to reach by keyboard.
 */
export function backToTop(contents: HTMLElement, link: HTMLElement): void {
  if (typeof IntersectionObserver === 'undefined') return;
  new IntersectionObserver(([entry]) => {
    if (!entry) return;
    link.hidden = entry.isIntersecting || entry.boundingClientRect.bottom >= 0;
  }).observe(contents);
}
