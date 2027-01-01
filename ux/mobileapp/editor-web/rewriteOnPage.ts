import { BridgeExtension } from '@10play/tentap-editor';
import { aroundPart, askable, askedText, leavesOut, leftOut, rewritten, type Asked } from '@memorylab/core/rewrite';
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Node } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { AskedAbout, RewriteEditorState, RewriteMessage } from '../src/editor/noteBridges';

/** The text last asked about, and where it is now. */
let asked: Asked | null = null;
/** The note as a rewrite left it. */
let rewrittenDoc: Node | null = null;

function follow({ transaction: { docChanged, mapping } }: { transaction: Transaction }) {
  if (!asked || !docChanged) return;
  const from = mapping.map(asked.from, 1);
  asked = { ...asked, from, to: Math.max(from, mapping.map(asked.to, -1)) };
}

function ask(editor: Editor): AskedAbout | null {
  asked = askable(editor.state);
  editor.off('transaction', follow);
  editor.on('transaction', follow);
  return asked && { text: asked.text, around: aroundPart(editor.state.doc, asked) };
}

/** The selected words, with a line for each paragraph, without the brackets of links. */
function selectedText({ state: { doc, selection } }: Editor): string {
  const { from, to } = selection;
  let text = '';
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isBlock || node.type.name === 'hardBreak') text += '\n';
    if (node.isText && !node.marks.some(({ type }) => type.name === 'noteLinkBracket')) text += node.text!.slice(Math.max(0, from - pos), to - pos);
  });
  return text.replace(/\n+/g, '\n').trim();
}

/** Puts the rewrite in as one step for Undo, unless the text asked about has changed. */
function use(editor: Editor, { answer, placement, shape }: Extract<RewriteMessage, { type: 'use-rewrite' }>['payload']): boolean {
  if (!asked || askedText(editor.state.doc, asked) !== asked.text) return false;
  const { tr } = rewritten(editor.state, asked, answer, placement, shape);
  asked = null;
  editor.view.dispatch(closeHistory(tr));
  // Typing straight after is a step of its own too.
  editor.view.dispatch(closeHistory(editor.state.tr));
  rewrittenDoc = editor.state.doc;
  return true;
}

/** The page's side of the app's `RewriteBridge`. */
export const rewriteOnPage = new BridgeExtension<RewriteEditorState, object, RewriteMessage>({
  forceName: 'rewriteOnPage',
  onBridgeMessage: (editor: Editor, message, sendMessageBack) => {
    const answerWith = (content: unknown) =>
      sendMessageBack({ type: 'rewrite-answer', payload: { content, messageId: message.payload!.messageId } } as never);
    switch (message.type) {
      case 'ask-about-selection':
        answerWith(ask(editor));
        return true;
      case 'selected-text':
        answerWith(selectedText(editor));
        return true;
      case 'rewrite-leaves-out': {
        const { answer, shape } = message.payload;
        answerWith(asked ? (leavesOut(leftOut(editor.state, asked, answer, shape)) ?? '') : '');
        return true;
      }
      case 'use-rewrite':
        answerWith(use(editor, message.payload));
        return true;
      case 'undo-rewrite':
        if (editor.state.doc === rewrittenDoc) editor.commands.undo();
        return true;
      default:
        return false;
    }
  },
  extendEditorState: (editor: Editor) => ({
    askable: askable(editor.state) !== null,
    rewriteUndoable: editor.state.doc === rewrittenDoc,
  }),
});
