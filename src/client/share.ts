/**
 * The share menu of a phone or tablet, otherwise copying the link. No third
 * parties. On a computer the share window belongs to the browser or system, and
 * the page cannot make it work from the keyboard, so the link is copied there.
 */
const share = document.querySelector<HTMLElement>('[data-share]');
const button = share?.querySelector('button');
const status = share?.querySelector('[role="status"]');
const manual = share?.querySelector<HTMLElement>('.share__manual');
const input = manual?.querySelector('input');

if (share && button && status && manual && input) {
  const { title = '', copied = '', manual: instruction = '' } = share.dataset;
  // Until the owner sets an address, share the one the visitor is using.
  const url = share.dataset['url'] || location.origin + location.pathname;
  input.value = url;
  let clear = 0;

  button.addEventListener('click', async () => {
    window.clearTimeout(clear);
    status.textContent = '';
    // "Coarse" means the main way of pointing is a finger.
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        // The visitor closed the share sheet.
        if ((error as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      manual.hidden = true;
      status.textContent = copied;
      // The confirmation goes after a few seconds and takes no room of its own.
      // Instructions for copying by hand are left in place.
      status.setAttribute('data-used', '');
      clear = window.setTimeout(() => {
        status.textContent = '';
      }, 4000);
    } catch {
      manual.hidden = false;
      status.removeAttribute('data-used');
      status.textContent = instruction;
      input.focus();
      input.select();
    }
  });
}

// Makes this file a module, so its names stay out of the global scope.
export {};
