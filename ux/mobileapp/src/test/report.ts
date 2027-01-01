import { fireEvent, screen, within } from './router';

const title = { name: /^Report (this|these) / };

export const reportOpen = () => screen.queryByRole('header', title) !== null;

/** The report dialog, over the screen it was opened from, which stays in the tree. */
export function reportDialog() {
  let node = screen.getByRole('header', title);
  while (node.type !== 'Modal') node = node.parent!;
  return within(node);
}

export async function openReport(name: string, at = 0) {
  await fireEvent.press(screen.getAllByRole('button', { name })[at]);
  await screen.findByRole('header', title);
}

export const writeInReport = (words: string) => fireEvent.changeText(reportDialog().getByLabelText('What’s wrong with it?'), words);

export const pressInReport = (name: string) => fireEvent.press(reportDialog().getByRole('button', { name }));

export async function sendReport() {
  await pressInReport('Send report');
  await screen.findByText('Report sent');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
}
