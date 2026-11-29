import { Extension } from '@tiptap/core';
import { Suggestion } from '@tiptap/suggestion';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { wrapWithBrackets } from './NoteLink';

const WikiLinkPluginKey = new PluginKey('wikiLink');

/**
 * Custom match function for [[...]] syntax.
 *
 * Activates when [[ appears before the cursor with no ]] between them,
 * and deactivates as soon as the cursor moves past ]].
 * This makes the suggestion behave like a bounded region rather than
 * an open-ended @ mention.
 */
const findWikiLinkMatch = ({ $position }) => {
  const nodeBefore = $position.nodeBefore;
  if (!nodeBefore?.isText) return null;

  const textBefore = nodeBefore.text;
  const lastOpenIdx = textBefore.lastIndexOf('[[');
  if (lastOpenIdx === -1) return null;
  if (lastOpenIdx > 0 && textBefore[lastOpenIdx - 1] === '[') return null;

  const queryText = textBefore.slice(lastOpenIdx + 2);
  // Any ] in the query means the cursor has entered or passed the closing ]]
  if (queryText.includes(']')) return null;

  const from = $position.pos - textBefore.length + lastOpenIdx;
  return {
    range: { from, to: $position.pos },
    query: queryText,
    text: textBefore.slice(lastOpenIdx),
  };
};

/**
 * WikiLink — TipTap extension for [[wiki-style]] note linking.
 *
 * Uses @tiptap/suggestion so cursor re-entry, query tracking, and
 * exit detection are handled by the plugin on every transaction.
 *
 * Typing [[ auto-closes to [[|]] and activates the suggestion.
 * The suggestion deactivates when the cursor moves past ]].
 *
 * Options (set once via configure(); use ref-wrapped callbacks to stay fresh):
 *   onStart({ anchorEl, command })  — suggestion became active
 *   onUpdate({ query })             — query text changed
 *   onExit()                        — suggestion deactivated
 *   onKeyDown({ event }) → boolean  — key pressed while active; return true to consume
 */
export const WikiLink = Extension.create({
  name: 'wikiLink',

  addOptions() {
    return {
      onStart: null,
      onUpdate: null,
      onExit: null,
      onKeyDown: null,
    };
  },

  addKeyboardShortcuts() {
    return {
      // Intercept the second [ to auto-close: existing [ + new [ → [[|]]
      '[': () => {
        const { $from } = this.editor.state.selection;
        const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);
        if (!textBefore.endsWith('[')) return false;
        const firstBracketPos = $from.pos - 1;
        this.editor
          .chain()
          .deleteRange({ from: firstBracketPos, to: $from.pos })
          .insertContentAt(firstBracketPos, '[[]]')
          .setTextSelection(firstBracketPos + 2) // cursor inside [[|]]
          .run();
        return true;
      },
    };
  },

  addCommands() {
    return {
      /**
       * Insert [[initialText]] at the cursor (replacing any selection),
       * position cursor after [[, and let the suggestion plugin activate.
       * Used by the toolbar link button.
       */
      insertWikiLink:
        (initialText = '') =>
        ({ editor, tr }) => {
          // Prevent TipTap v3 from dispatching the outer tr after we chain below.
          tr.setMeta('preventDispatch', true);
          const { from, to, empty } = editor.state.selection;
          const text = `[[${initialText}]]`;
          const cursorPos = from + 2 + initialText.length; // inside [[...|]]
          if (empty) {
            editor.chain().focus().insertContentAt(from, text).setTextSelection(cursorPos).run();
          } else {
            editor
              .chain()
              .focus()
              .deleteRange({ from, to })
              .insertContentAt(from, text)
              .setTextSelection(cursorPos)
              .run();
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const extension = this;

    return [
      // Styles the [[ and ]] brackets being actively typed (before a link is
      // resolved) with a muted class of their own — deliberately NOT
      // note-link-bracket, since that class now means "real, always-present
      // text collapsed to zero size by default" (see NoteLinkBracket in
      // extensions/NoteLink.js) for an already-resolved link. These typed
      // characters need to stay visible while the user is typing them.
      new Plugin({
        key: new PluginKey('wikiLinkBracketDecor'),
        props: {
          decorations(state) {
            const suggestionState = WikiLinkPluginKey.getState(state);
            if (!suggestionState?.active) return DecorationSet.empty;

            const { range } = suggestionState;
            if (!range) return DecorationSet.empty;

            const decos = [
              Decoration.inline(range.from, range.from + 2, { class: 'note-link-bracket-typing' }),
            ];

            // Also style the closing ]] if it immediately follows the cursor
            const textAfter = state.doc.textBetween(
              range.to,
              Math.min(range.to + 2, state.doc.content.size),
            );
            if (textAfter === ']]') {
              decos.push(Decoration.inline(range.to, range.to + 2, { class: 'note-link-bracket-typing' }));
            }

            return DecorationSet.create(state.doc, decos);
          },
        },
      }),

      Suggestion({
        editor: this.editor,
        pluginKey: WikiLinkPluginKey,
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null,
        findSuggestionMatch: findWikiLinkMatch,

        render: () => ({
          onStart(props) {
            const anchorEl = {
              getBoundingClientRect: () => props.clientRect?.() ?? new DOMRect(),
              nodeType: 1,
            };
            extension.options.onStart?.({ anchorEl, command: props.command, query: props.query });
          },
          onUpdate(props) {
            extension.options.onUpdate?.({ query: props.query, command: props.command });
          },
          onExit() {
            extension.options.onExit?.();
          },
          onKeyDown({ event }) {
            return extension.options.onKeyDown?.({ event }) || false;
          },
        }),

        command({ editor, range, props: note }) {
          const { state } = editor;
          // Remove the auto-closed ]] immediately following the match range, if present
          const textAfter = state.doc.textBetween(
            range.to,
            Math.min(range.to + 2, state.doc.content.size),
          );
          const deleteEnd = textAfter === ']]' ? range.to + 2 : range.to;

          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: deleteEnd })
            .insertContentAt(
              range.from,
              wrapWithBrackets([{ type: 'text', text: note.title || 'Untitled' }], note.id),
            )
            .run();
        },
      }),
    ];
  },
});
