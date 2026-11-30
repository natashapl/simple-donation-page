/**
 * The arrows and dots of the photo slider. The photos scroll without
 * this script too, and they never move unless the visitor moves them.
 */
const slider = document.querySelector<HTMLElement>('[data-slider]');
const track = slider?.querySelector<HTMLElement>('.slider__track');
const position = slider?.querySelector('[role="status"]');

if (slider && track && position) {
  const slides = [...track.querySelectorAll('figure')];
  const dots = slider.querySelectorAll('[data-photo]');
  const template = slider.dataset['position'] ?? '';
  const wrap = (index: number) => (index + slides.length) % slides.length;
  let current = 0;
  /** True while moving to the photo a button chose. */
  let heading = false;
  let settle = 0;

  const show = (index: number) => {
    current = index;
    const text = template.replace('{n}', String(index + 1));
    if (position.textContent !== text) position.textContent = text;
    dots.forEach((dot, at) => {
      if (at === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    // Fetches this photo and its neighbours, so no move shows an empty frame.
    for (const step of [0, -1, 1]) {
      const image = slides[wrap(index + step)]?.querySelector('img');
      if (image) image.loading = 'eager';
    }
  };

  const place = (behavior: ScrollBehavior) => {
    track.scrollTo({ left: current * track.clientWidth, behavior });
  };

  /** Runs once the photos have stopped moving. */
  const stopped = () => {
    const index = Math.round(track.scrollLeft / track.clientWidth);
    if (heading) {
      heading = false;
      // The button's choice stands: finish a move that was cut short.
      if (index !== current) place('instant');
    } else if (index !== current) {
      show(Math.min(Math.max(index, 0), slides.length - 1));
    }
  };

  // Replaces any pending check, so an earlier movement cannot undo a new press.
  // A pause on the way to a chosen photo is given longer.
  const check = () => {
    window.clearTimeout(settle);
    settle = window.setTimeout(stopped, heading ? 600 : 150);
  };

  /** Moves to the photo a button chose. */
  const go = (index: number) => {
    show(index);
    heading = true;
    check();
    place(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
  };

  for (const button of slider.querySelectorAll<HTMLElement>('[data-step]')) {
    button.addEventListener('click', () => {
      go(wrap(current + Number(button.dataset['step'])));
    });
  }
  dots.forEach((dot, index) => {
    dot.addEventListener('click', () => {
      go(index);
    });
  });

  // Swiping, scrolling and keys on the photos take over from the buttons.
  for (const type of ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const) {
    track.addEventListener(
      type,
      () => {
        heading = false;
      },
      { passive: true },
    );
  }
  track.addEventListener('scroll', check, { passive: true });

  // Keeps the same photo in the frame when the window changes size, which not
  // every browser does by itself.
  let width = track.clientWidth;
  new ResizeObserver(() => {
    if (track.clientWidth === width) return;
    width = track.clientWidth;
    place('instant');
  }).observe(track);
}

// Makes this file a module, so its names stay out of the global scope.
export {};
