import fs from 'node:fs';
import path from 'node:path';
import { createRef } from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { NoteEditor, type NoteEditorHandle } from './NoteEditor';

const { openPages }: typeof import('../../__mocks__/react-native-webview') = require('react-native-webview');

// What the web's note editor saves, recorded by ux/shared's noteContent test.
const fixtures = path.join(__dirname, '../../../shared/components/deck/extensions/__fixtures__/note-markdown');
const read = (file: string) => fs.readFileSync(path.join(fixtures, file), 'utf8');

const notes = fs
  .readdirSync(fixtures)
  .filter((file) => file.endsWith('.md') && !file.endsWith('.reloaded.md'))
  .map((file) => {
    const name = file.slice(0, -'.md'.length);
    const reloaded = `${name}.reloaded.md`;
    return {
      name,
      markdown: read(file),
      webReloads: fs.existsSync(path.join(fixtures, reloaded)) ? read(reloaded) : read(file),
    };
  });

test.each(notes)('saves $name exactly as the web saves it after reading it', async ({ markdown, webReloads }) => {
  const editor = createRef<NoteEditorHandle>();
  await render(<NoteEditor ref={editor} markdown={markdown} />);

  expect(await editor.current!.getMarkdown()).toBe(webReloads);
});

test('shows a backslash-escaped character without its backslash', async () => {
  const editor = createRef<NoteEditorHandle>();
  await render(<NoteEditor ref={editor} markdown={'2 \\* 3 in C:\\\\Users'} />);
  await editor.current!.getMarkdown();

  const [page] = openPages;
  expect(page.document.querySelector('.ProseMirror p')!.textContent).toBe('2 * 3 in C:\\Users');
});

test('reports the markdown of a note the user edits', async () => {
  const editor = createRef<NoteEditorHandle>();
  const onChange = jest.fn();
  await render(<NoteEditor ref={editor} markdown={'# Verbs\n\n**ser** and estar'} onChange={onChange} />);
  await editor.current!.getMarkdown();

  const [page] = openPages;
  const text = page.document.querySelector('.ProseMirror p')!.lastChild as Text;
  text.data += ' and haber';

  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('# Verbs\n\n**ser** and estar and haber'), {
    timeout: 5000,
  });
});
