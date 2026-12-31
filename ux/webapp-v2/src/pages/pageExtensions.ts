import CodeBlock from '@tiptap/extension-code-block';
import StarterKit from '@tiptap/starter-kit';

import { PastedText } from '../editor/pastedText';
import { pastedTable, tablesStayBlocks } from '../editor/sourceText';
import { TypedMarkdown } from '../editor/typedMarkdown';

const TABLE = { language: 'markdown' };

// v1's schema has no table, so a pasted one is code, in the markdown a note keeps it in.
const CodeBlockOrTable = CodeBlock.extend({
  parseHTML() {
    return [...(this.parent?.() ?? []), pastedTable(TABLE)];
  },
  addProseMirrorPlugins() {
    const tablesApart = tablesStayBlocks((node) => node.type.name === 'codeBlock' && node.attrs.language === TABLE.language);
    return [...(this.parent?.() ?? []), tablesApart];
  },
});

// v1's page editor reads and writes this schema, so whatever is written here opens there.
export const pageExtensions = [StarterKit.configure({ codeBlock: false }), CodeBlockOrTable, PastedText, TypedMarkdown];
