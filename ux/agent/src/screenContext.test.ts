// @vitest-environment node
import type { ContentDocument } from '@memorylab/core';
import { expect, test } from 'vitest';

import { readScreenContext } from './screenContext';

const note = (id: string, title: string, content: string): ContentDocument => ({
  id,
  userId: 'alice',
  contentType: 'note',
  title,
  content,
  createdAt: 1000,
  updatedAt: 2000,
  _deleted: false,
});

test('the open note is read with the notes linked from a table in it', async () => {
  const notes = [note('mito', 'Mitochondria', '| Stage |\n| --- |\n| [[krebs\\|the cycle]] |'), note('krebs', 'Krebs cycle', 'Burns pyruvate.')];

  const context = await readScreenContext(async (id) => notes.find((each) => each.id === id), { contentType: 'note', id: 'mito' });

  expect(context?.attachments.map(({ title }) => title)).toEqual(['Mitochondria', 'Krebs cycle']);
  expect(context?.linked).toBe(1);
});
