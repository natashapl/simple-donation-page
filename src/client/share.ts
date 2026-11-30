/** Native sharing where available, otherwise copying the link. No third parties. */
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

  button.addEventListener('click', async () => {
    status.textContent = '';
    if (typeof navigator.share === 'function') {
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
    } catch {
      manual.hidden = false;
      status.textContent = instruction;
      input.focus();
      input.select();
    }
  });
}

// Makes this file a module, so its names stay out of the global scope.
export {};
