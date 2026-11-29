import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const inlineSuggestionKey = new PluginKey('inlineSuggestion');

/**
 * InlineSuggestion Extension
 * Tracks an AI-generated suggestion range via a decoration.
 * The suggestion text lives in the document as plain text; this extension
 * overlays a highlight to mark it as pending acceptance.
 *
 * Commands:
 *   setInlineSuggestion({ from, to })           — highlight the range
 *   clearInlineSuggestion()                     — accept: remove highlight, text stays
 *   rejectInlineSuggestion()                    — reject: delete range and clear highlight
 *   rejectAndRestoreInlineSuggestion(text)      — reject: delete range, insert restoreText, clear highlight (single transaction)
 */
export const InlineSuggestion = Extension.create({
  name: 'inlineSuggestion',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: inlineSuggestionKey,

        state: {
          init() {
            return { decorations: DecorationSet.empty, range: null };
          },

          apply(tr, prev) {
            const meta = tr.getMeta('inlineSuggestion');

            if (meta !== undefined) {
              // Explicit update: clear
              if (!meta || meta.from == null || meta.to == null) {
                return { decorations: DecorationSet.empty, range: null };
              }
              // Explicit update: set range
              const { from, to } = meta;
              if (from < 0 || to > tr.doc.content.size || from >= to) {
                return { decorations: DecorationSet.empty, range: null };
              }
              const decoration = Decoration.inline(from, to, { class: 'ai-suggestion' });
              return {
                decorations: DecorationSet.create(tr.doc, [decoration]),
                range: { from, to },
              };
            }

            // No meta — map existing state through doc changes
            if (!prev.range) return prev;
            const from = tr.mapping.map(prev.range.from);
            const to = tr.mapping.map(prev.range.to);
            // If the user deleted all content in the suggestion range, clear rather than track a zero-width range
            if (from >= to) return { decorations: DecorationSet.empty, range: null };
            return {
              decorations: prev.decorations.map(tr.mapping, tr.doc),
              range: { from, to },
            };
          },
        },

        props: {
          decorations(state) {
            return this.getState(state).decorations;
          },
        },
      }),
    ];
  },

  addCommands() {
    return {
      /**
       * Highlight a range as a pending AI suggestion.
       * @param {{ from: number, to: number }} range
       */
      setInlineSuggestion: (range) => ({ tr, dispatch }) => {
        if (dispatch) {
          tr.setMeta('inlineSuggestion', range);
          tr.setMeta('addToHistory', false);
          dispatch(tr);
        }
        return true;
      },

      /**
       * Accept the suggestion: remove the highlight, text stays as-is.
       */
      clearInlineSuggestion: () => ({ tr, dispatch }) => {
        if (dispatch) {
          tr.setMeta('inlineSuggestion', null);
          tr.setMeta('addToHistory', false);
          dispatch(tr);
        }
        return true;
      },

      /**
       * Reject the suggestion: delete the suggestion range and clear the highlight.
       * After this command, the cursor sits at the original `from` position.
       */
      rejectInlineSuggestion: () => ({ tr, state, dispatch }) => {
        const pluginState = inlineSuggestionKey.getState(state);
        if (!pluginState?.range) return false;
        const { from, to } = pluginState.range;
        if (dispatch) {
          tr.delete(from, to);
          tr.setMeta('inlineSuggestion', null);
          tr.setMeta('addToHistory', false);
          dispatch(tr);
        }
        return true;
      },

      /**
       * Reject the suggestion and restore original text in a single transaction.
       * Used by the bubble-menu flow to restore the selected text that was replaced.
       * @param {string} restoreText — plain text to re-insert at the suggestion's from position
       */
      rejectAndRestoreInlineSuggestion: (restoreText) => ({ tr, state, dispatch }) => {
        const pluginState = inlineSuggestionKey.getState(state);
        if (!pluginState?.range) return false;
        const { from, to } = pluginState.range;
        if (dispatch) {
          tr.delete(from, to);
          if (restoreText) {
            tr.insert(from, state.schema.text(restoreText));
          }
          tr.setMeta('inlineSuggestion', null);
          tr.setMeta('addToHistory', false);
          dispatch(tr);
        }
        return true;
      },
    };
  },
});
