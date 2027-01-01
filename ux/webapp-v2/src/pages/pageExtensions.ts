import { cellAt } from '@memorylab/core/rewrite';
import { Extension } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import { Fragment } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';

import { CaretOnFocus } from '../editor/caretOnFocus';
import { PastedText } from '../editor/pastedText';
import { pastedTable, tablesStayBlocks } from '../editor/sourceText';
import { Table } from '../editor/table';
import { TypedMarkdown } from '../editor/typedMarkdown';
import { isTableCode, noteTableMarkdown, TABLE_LANGUAGE } from './pageTables';
import { SlashTrigger } from './slashTrigger';

const StoredCodeBlock = CodeBlock.extend({
  parseHTML() {
    return [...(this.parent?.() ?? []), pastedTable({ language: TABLE_LANGUAGE })];
  },
});

// v1's page editor reads and writes this schema, so whatever is stored in it opens there.
export const storedPageExtensions = [StarterKit.configure({ codeBlock: false }), StoredCodeBlock];

// A table that can't be drawn, marked on the clipboard as a note marks one, so each takes the other's.
const CodeBlockOrTable = CodeBlock.extend({
  parseHTML() {
    return [
      {
        tag: 'p[data-markdown-source], pre[data-markdown-source]',
        priority: 60,
        preserveWhitespace: 'full' as const,
        getAttrs: (element) => (isTableCode(TABLE_LANGUAGE, element.textContent ?? '') ? { language: TABLE_LANGUAGE } : false),
      },
      {
        tag: 'table[data-note-links]',
        priority: 60,
        getAttrs: () => ({ language: TABLE_LANGUAGE }),
        getContent: (table, schema) => Fragment.from(schema.text(noteTableMarkdown(table as HTMLElement))),
      },
      ...(this.parent?.() ?? []),
    ];
  },
  renderHTML(props) {
    const { node } = props;
    const [tag, attributes, ...content] = this.parent!(props) as unknown as [string, Record<string, unknown>, ...unknown[]];
    const marked = isTableCode(node.attrs.language, node.textContent) ? { ...attributes, 'data-markdown-source': '' } : attributes;
    return [tag, marked, ...content] as never;
  },
  addProseMirrorPlugins() {
    // A page's own table takes such cells as text, as code has no place in a cell.
    const noteLinksAsCode = new Plugin({
      props: {
        transformPastedHTML: (html, view) => {
          if (!html.includes('note-link') || cellAt(view.state.selection.$from)) return html;
          const template = document.createElement('template');
          template.innerHTML = html;
          for (const table of template.content.querySelectorAll('.note-table > table')) table.toggleAttribute('data-note-links', table.querySelector('.note-link') !== null);
          return template.innerHTML;
        },
      },
    });
    return [...(this.parent?.() ?? []), noteLinksAsCode, tablesStayBlocks((node) => node.type.name === 'codeBlock' && node.attrs.language === TABLE_LANGUAGE)];
  },
});

// A note's table reads code between backticks as its text, so a cell here shows it so from the start.
const CodeInCellsAsText = Extension.create({
  name: 'codeInCellsAsText',
  priority: 1001,
  addKeyboardShortcuts() {
    return { 'Mod-e': () => cellAt(this.editor.state.selection.$from) !== null };
  },
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction(transactions, _before, { doc, tr, schema }) {
        if (!transactions.some((transaction) => transaction.docChanged)) return null;
        const { code } = schema.marks;
        doc.descendants((table, start) => {
          if (table.type.name !== 'table') return !table.isTextblock;
          table.descendants((node, at) => {
            if (!node.isText || !code!.isInSet(node.marks)) return;
            const from = tr.mapping.map(start + 1 + at);
            tr.replaceWith(from, from + node.nodeSize, schema.text(`\`${node.text}\``, code!.removeFromSet(node.marks)));
          });
          return false;
        });
        return tr.docChanged ? tr : null;
      },
    }),
  ],
});

/** What the page editor shows and edits. `withTablesAsCode` writes its document in the stored schema. */
export const pageExtensions = [StarterKit.configure({ codeBlock: false }), CodeBlockOrTable, Table, CodeInCellsAsText, PastedText, TypedMarkdown, SlashTrigger, CaretOnFocus];
