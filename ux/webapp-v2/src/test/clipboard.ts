/** What the clipboard holds after copying part of a web page, or an image alone. */
export function clipboard({ html = '', text = '', files = [] as File[] }) {
  const types = [...(html ? ['text/html'] : []), ...(text ? ['text/plain'] : []), ...(files.length ? ['Files'] : [])];
  const items = files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file }));
  return { types, files, items, getData: (type: string) => (type === 'text/html' ? html : type === 'text/plain' ? text : '') } as unknown as DataTransfer;
}
