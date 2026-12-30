export function setUpTabs(root: ParentNode) {
  const tabs = [...root.querySelectorAll<HTMLElement>('.js-connector-steps [role=tab]')];
  const panels = [...root.querySelectorAll<HTMLElement>('.js-connector-steps [role=tabpanel]')];

  const select = (index: number) => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    });
    panels.forEach((panel, i) => {
      panel.hidden = i !== index;
    });
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = (i + step + tabs.length) % tabs.length;
      select(next);
      tabs[next].focus();
    });
  });
}

export function setUpCopy(
  root: ParentNode,
  clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard,
) {
  const input = root.querySelector<HTMLInputElement>('.js-connector-address input');
  const button = root.querySelector<HTMLButtonElement>('.js-connector-address button');
  if (!input || !button) return;

  const label = button.textContent;
  let reset: ReturnType<typeof setTimeout>;

  button.addEventListener('click', async () => {
    try {
      // Browsers leave the clipboard out of pages not served over HTTPS.
      if (!clipboard) throw new Error('No clipboard');
      await clipboard.writeText(input.value);
    } catch {
      input.focus();
      input.select();
      return;
    }
    button.textContent = 'Copied';
    clearTimeout(reset);
    reset = setTimeout(() => {
      button.textContent = label;
    }, 2000);
  });
}
