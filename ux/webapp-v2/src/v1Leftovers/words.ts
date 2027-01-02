import type { ContentDocument } from '@memorylab/core';

/** Whether a document v1 left is of a kind the person is offered. */
export const isOffered = ({ contentType }: ContentDocument) => contentType === 'note' || contentType === 'page';

export const titled = (title: unknown, untitled: string) => (typeof title === 'string' && title.trim() ? title : untitled);

type Kind = { kind: 'note' | 'page' };

const count = (many: number, one: string) => `${many} ${many === 1 ? one : `${one}s`}`;

/** Such as "2 notes and 1 page". */
export function counted(left: Kind[]): string {
  const pages = left.filter(({ kind }) => kind === 'page').length;
  const notes = left.length - pages;
  return [notes || !pages ? count(notes, 'note') : '', pages ? count(pages, 'page') : ''].filter(Boolean).join(' and ');
}

/** What they are together: "notes", "pages" or "notes and pages". */
export function named(left: Kind[]): string {
  const pages = left.some(({ kind }) => kind === 'page');
  return !pages ? 'notes' : left.some(({ kind }) => kind === 'note') ? 'notes and pages' : 'pages';
}

export const capitalised = (words: string) => words[0]!.toUpperCase() + words.slice(1);
