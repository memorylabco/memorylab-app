// jsdom has no layout, so nothing in it is hidden but by its attribute.
Element.prototype.checkVisibility = function () {
  return !this.closest('[hidden]');
};

Object.defineProperty(HTMLElement.prototype, 'innerText', {
  configurable: true,
  get(this: HTMLElement) {
    return this.textContent;
  },
});

/** Shows a page, and selects the text in it that `[ ]` is around. */
export function read(html: string) {
  const page = document.createElement('main');
  page.innerHTML = html.replace('[', '<i id="start"></i>').replace(']', '<i id="end"></i>');
  document.body.prepend(page);
  const range = document.createRange();
  range.setStartAfter(page.querySelector('#start')!);
  range.setEndBefore(page.querySelector('#end')!);
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(range);
  return String(getSelection());
}
