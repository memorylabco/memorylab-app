import { Mark, mergeAttributes, getMarkRange } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const noteLinkPluginKey = new PluginKey('noteLink');
const noteLinkExtendPluginKey = new PluginKey('noteLinkExtend');
const noteLinkModePluginKey = new PluginKey('noteLinkMode');
const noteLinkIntegrityPluginKey = new PluginKey('noteLinkIntegrity');

// Returns the mark of the given type touching $pos on exactly one side — i.e.
// $pos is right after a run's last character or right before its first — or
// null if $pos is strictly inside a run (both sides marked) or not touching
// one at all. Generic over markType: used both for the noteLink mark itself
// (the inner content boundary) and for noteLinkBracket (the outer edge of a
// visible `[[`/`]]` run).
function findBoundaryMark($pos, markType) {
  const before = $pos.nodeBefore?.marks.find((m) => m.type === markType);
  const after = $pos.nodeAfter?.marks.find((m) => m.type === markType);
  if (before && after) return null;
  return before || after || null;
}

// Given $pos touching (on either side) a link's content or one of its bracket
// runs — including strictly inside a 2-character "[[" / "]]" run itself, not
// just at its edges — returns { openRange, closeRange }, the full extent of
// both bracket runs for that link. Returns null if $pos doesn't touch the
// link at all. This defines the whole "should the [[ ]] cue be visible" zone:
// from right before the opening bracket through right after the closing one,
// not just the inner content boundary. Takes only $pos (not a separate doc)
// since $pos.doc is always the document it resolves into.
function findLinkBracketRanges($pos, markType, bracketType) {
  const { doc } = $pos;
  const contentRange = getMarkRange($pos, markType);
  if (contentRange) {
    return {
      openRange: getMarkRange(doc.resolve(contentRange.from), bracketType),
      closeRange: getMarkRange(doc.resolve(contentRange.to), bracketType),
    };
  }

  const bracketRange = getMarkRange($pos, bracketType);
  if (!bracketRange) return null;

  // getMarkRange itself resolves ties (e.g. the exact seam between two
  // adjacent links, "]][[") by checking the node AFTER $pos before the node
  // before it — match that same preference here so this always refers to the
  // identical run getMarkRange just found, not its neighbor.
  const bracketMark =
    $pos.nodeAfter?.marks.find((m) => m.type === bracketType) ||
    $pos.nodeBefore?.marks.find((m) => m.type === bracketType);

  if (bracketMark?.attrs.side === 'close') {
    const innerContent = getMarkRange(doc.resolve(bracketRange.from), markType);
    return {
      openRange: innerContent ? getMarkRange(doc.resolve(innerContent.from), bracketType) : null,
      closeRange: bracketRange,
    };
  }

  const innerContent = getMarkRange(doc.resolve(bracketRange.to), markType);
  return {
    openRange: bracketRange,
    closeRange: innerContent ? getMarkRange(doc.resolve(innerContent.to), bracketType) : null,
  };
}

/**
 * NoteLinkBracket — marks the literal `[[`/`]]` characters that visually frame
 * a NoteLink. These are real, persistent text in the document (not a
 * synthesized decoration), so native and computed cursor math always agree
 * with what's on screen. They're hidden by default via CSS and revealed by an
 * inline decoration (see NoteLink's noteLinkModePluginKey) when the cursor is
 * at or inside the adjacent link. Deliberately a separate mark from noteLink
 * (not merged into one wider range) so the noteLink mark's own text stays
 * exactly the display text — no bracket-stripping needed anywhere that reads
 * it (click handling, pending-link resolution, markdown save).
 *
 * The `side` attr ('open' | 'close') exists so two adjacent links with no
 * separator (e.g. "[[A]][[B]]") don't merge into one bracket range:
 * getMarkRange treats marks as contiguous only when their attrs match, and a
 * closing run's 'close' never matches the next link's opening 'open' — so
 * "]][[" at the seam is correctly seen as two distinct runs, not one.
 */
export const NoteLinkBracket = Mark.create({
  name: 'noteLinkBracket',

  inclusive: false,

  addAttributes() {
    return {
      side: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-bracket-side') || null,
        renderHTML: (attrs) => attrs.side ? { 'data-bracket-side': attrs.side } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span.note-link-bracket' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'note-link-bracket' }), 0];
  },

  // The mark's real text already IS the bracket characters — pass through
  // verbatim, no extra syntax to add.
  renderMarkdown(node, helpers) {
    return helpers.renderChildren(node.content);
  },
});

// Builds the three-node [ "[[" , ...content , "]]" ] array a link's content
// must always take: the bracket runs carry the noteLinkBracket mark; the
// content nodes get the noteLink mark appended (preserving any marks already
// present on them, e.g. from parsing bold/italic inside the display text).
// Exported so WikiLink's suggestion-select command builds the same shape.
export function wrapWithBrackets(content, noteId) {
  const withLinkMark = content.map((node) => ({
    ...node,
    marks: [...(node.marks || []), { type: 'noteLink', attrs: { noteId } }],
  }));
  return [
    { type: 'text', text: '[[', marks: [{ type: 'noteLinkBracket', attrs: { side: 'open' } }] },
    ...withLinkMark,
    { type: 'text', text: ']]', marks: [{ type: 'noteLinkBracket', attrs: { side: 'close' } }] },
  ];
}

/**
 * NoteLink — TipTap mark for linking to another note.
 *
 * Resolved link storage format:  [[noteId|display text]]
 * Pending link storage format:   [[display text]]      (noteId is null)
 *
 * Pending links render with the `note-link-pending` CSS class (grey).
 * Clicking a pending link calls onNoteLinkClick(null, displayText) so the
 * parent can open a create-note modal to resolve it.
 *
 * Options:
 *   onNoteLinkClick(noteId, displayText) — called when the user clicks a linked span.
 *     noteId is null for pending (unresolved) links.
 *
 * Commands:
 *   replacePendingNoteLinks({ title, noteId })          — resolve all pending marks matching title.
 */
export const NoteLink = Mark.create({
  name: 'noteLink',

  // Keep this false so ProseMirror's default typing behavior excludes the mark
  // at both boundaries. Boundary extension (including spaces, so multi-word
  // link text can be typed) is instead handled explicitly by
  // noteLinkExtendPluginKey below; this default is only what applies once
  // noteLinkModePluginKey has suppressed boundary editing via the arrow keys.
  inclusive: false,

  addOptions() {
    return {
      onNoteLinkClick: null,
    };
  },

  addAttributes() {
    return {
      noteId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-note-id') || null,
        renderHTML: (attrs) => attrs.noteId ? { 'data-note-id': attrs.noteId } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-note-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const isPending = !HTMLAttributes['data-note-id'];
    const cls = isPending ? 'note-link note-link-pending' : 'note-link';
    return ['span', mergeAttributes(HTMLAttributes, { class: cls }), 0];
  },

  // Resolved: noteId|display text  /  Pending: display text — the surrounding
  // [[ ]] are no longer synthesized here; they're the real, separately-marked
  // noteLinkBracket text nodes that always sit adjacent to this mark's own
  // content (see wrapWithBrackets), so adding them again here would double
  // them up in the saved markdown (verified empirically while implementing
  // this: without this change, save output was "[[[[noteId|text]]]]").
  renderMarkdown(node, helpers) {
    const noteId = node.attrs?.noteId;
    const text = helpers.renderChildren(node.content);
    return noteId ? `${noteId}|${text}` : text;
  },

  // Tokenizes both [[noteId|display text]] and [[display text]] (pending).
  markdownTokenizer: {
    name: 'noteLink',
    level: 'inline',
    start: (src) => src.indexOf('[['),
    tokenize: (src, _tokens, lexer) => {
      // Try resolved link first: [[noteId|text]]
      const resolved = /^\[\[([^\]|]+)\|([^\]]+)\]\]/.exec(src);
      if (resolved) {
        return {
          type: 'noteLink',
          raw: resolved[0],
          text: resolved[2],
          tokens: lexer.inlineTokens(resolved[2]),
          noteId: resolved[1],
        };
      }
      // Try pending link: [[title]] (no pipe)
      const pending = /^\[\[([^\]|]+)\]\]/.exec(src);
      if (pending) {
        return {
          type: 'noteLink',
          raw: pending[0],
          text: pending[1],
          tokens: lexer.inlineTokens(pending[1]),
          noteId: null,
        };
      }
      return undefined;
    },
  },

  // Returns the [ "[[", ...content, "]]" ] node array directly (rather than
  // helpers.applyMark's single-mark wrapper) since a link now always needs
  // three sibling nodes, not one — both the top-level parseToken path and
  // parseInlineTokens' handler dispatch flatten/splice a plain array return
  // correctly (@tiptap/markdown's MarkdownManager normalizes and flatMaps
  // array results in both places).
  parseMarkdown(token, helpers) {
    const content = helpers.parseInline(token.tokens || []);
    return wrapWithBrackets(content, token.noteId);
  },

  addCommands() {
    return {
      /**
       * Resolve all pending noteLink marks whose text content matches `title`
       * by replacing them with a resolved mark carrying the given `noteId`.
       */
      replacePendingNoteLinks:
        ({ title, noteId }) =>
        ({ state, tr, dispatch }) => {
          let changed = false;
          const markType = state.schema.marks.noteLink;
          if (!markType) return false;

          state.doc.descendants((node, pos) => {
            if (!node.isText) return;
            const pendingMark = node.marks.find(
              (m) => m.type === markType && !m.attrs.noteId
            );
            if (!pendingMark || node.text !== title) return;

            const resolvedMark = markType.create({ noteId });
            tr.removeMark(pos, pos + node.nodeSize, pendingMark.type);
            tr.addMark(pos, pos + node.nodeSize, resolvedMark);
            changed = true;
          });

          if (changed && dispatch) dispatch(tr);
          return changed;
        },
    };
  },

  addProseMirrorPlugins() {
    const extension = this;
    return [
      new Plugin({
        key: noteLinkPluginKey,
        props: {
          handleClick(view, pos, event) {
            if (!extension.options.onNoteLinkClick) return false;
            const $pos = view.state.doc.resolve(pos);
            const noteLinkMark = $pos
              .marks()
              .find((m) => m.type.name === 'noteLink');
            if (noteLinkMark) {
              event.preventDefault();
              const range = getMarkRange($pos, noteLinkMark.type);
              const displayText = range
                ? view.state.doc.textBetween(range.from, range.to)
                : '';
              extension.options.onNoteLinkClick(noteLinkMark.attrs.noteId, displayText);
              return true;
            }
            return false;
          },
        },
      }),

      // Tracks whether boundary editing has been explicitly turned off by an
      // ArrowLeft/ArrowRight press, and renders the [[ ]] bracket decoration
      // that cues it. These two concerns are computed together in one plugin
      // state — rather than as separate plugins reading each other's state —
      // because ProseMirror computes each plugin's state field sequentially
      // in registration order, so a plugin can only see another plugin's
      // already-computed value if it happens to run earlier in the array.
      // Keeping suppression and its decoration in a single `apply()` means
      // there's no cross-plugin ordering to accidentally break.
      //
      // Suppression is carried by the 'suppress' meta on the very transaction
      // that performs the arrow-key move — set directly in handleKeyDown
      // rather than left to the browser's native caret movement — so there's
      // no race between "the key was pressed" and "the resulting selection
      // change arrived". A pure navigation transaction WITHOUT that meta (a
      // click, Home/End, arrowing elsewhere) clears it, so returning to a
      // boundary by any other means starts fresh with editing enabled.
      //
      // The reset condition is `selectionSet && !docChanged`, NOT just
      // `selectionSet`. In a real browser, ordinary typing is reconciled via
      // prosemirror-view's readDOMChange, whose default-insert fallback
      // (`mkTr`, used exactly when handleTextInput — and therefore our own
      // suppression check — declines to handle it) explicitly calls
      // `tr.setSelection(...)` to match the DOM caret the browser already
      // moved. So a plain `Transaction.insertText()` never sets
      // `selectionSet`, but the transaction a real keystroke actually
      // produces does — checking `selectionSet` alone would clear
      // suppression on every keystroke, not just deliberate navigation.
      // Requiring `!docChanged` excludes that typing/deletion reconciliation
      // while still catching real navigation, which never touches the doc.
      //
      // Decoration visibility is deliberately NOT gated by `suppressed` —
      // `suppressed` only controls whether typed text merges into the link
      // (read by noteLinkExtendPluginKey below). The [[ ]] cue is visible
      // whenever $pos touches the link's content or bracket marks at all
      // (findLinkBracketRanges), which includes the position right outside
      // each bracket and the positions strictly inside a bracket run itself.
      // So leaving the link (which atomically jumps across the bracket, see
      // handleKeyDown) still lands with the cue visible, and it only hides
      // once a further keystroke moves past that point entirely — at which
      // point $pos no longer touches anything and findLinkBracketRanges
      // naturally returns null, with no extra state to track for that.
      new Plugin({
        key: noteLinkModePluginKey,
        state: {
          init: () => ({ suppressed: false, decorations: DecorationSet.empty }),
          apply(tr, prev, _oldState, newState) {
            const suppressed =
              tr.getMeta(noteLinkModePluginKey) === 'suppress'
                ? true
                : tr.selectionSet && !tr.docChanged
                  ? false
                  : prev.suppressed;

            const { selection } = newState;
            const markType = newState.schema.marks.noteLink;
            const bracketType = newState.schema.marks.noteLinkBracket;
            if (!selection.empty || !markType || !bracketType) {
              return { suppressed, decorations: DecorationSet.empty };
            }

            const ranges = findLinkBracketRanges(selection.$from, markType, bracketType);
            if (!ranges) return { suppressed, decorations: DecorationSet.empty };

            // The mark's own CSS keeps the bracket runs font-size: 0 by
            // default; this class overrides that, rather than synthesizing
            // fake content the way a Decoration.widget would.
            const decos = [];
            if (ranges.openRange) decos.push(Decoration.inline(ranges.openRange.from, ranges.openRange.to, { class: 'note-link-bracket-visible' }));
            if (ranges.closeRange) decos.push(Decoration.inline(ranges.closeRange.from, ranges.closeRange.to, { class: 'note-link-bracket-visible' }));

            return {
              suppressed,
              decorations: decos.length ? DecorationSet.create(newState.doc, decos) : DecorationSet.empty,
            };
          },
        },
        props: {
          decorations(state) {
            return this.getState(state).decorations;
          },
          handleKeyDown(view, event) {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
            // Only a plain arrow press moves the cursor by exactly one run.
            // Shift extends a selection instead, and Ctrl/Alt/Meta do word/line
            // jumps — neither should be hijacked by this move.
            if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;

            const { state } = view;
            const { selection } = state;
            if (!selection.empty) return false;

            const markType = state.schema.marks.noteLink;
            const bracketType = state.schema.marks.noteLinkBracket;
            if (!markType || !bracketType) return false;

            const $pos = selection.$from;
            const movingLeft = event.key === 'ArrowLeft';
            // The side of $pos the cursor is about to cross into, and the
            // side it's leaving behind.
            const near = movingLeft ? $pos.nodeBefore : $pos.nodeAfter;
            const far = movingLeft ? $pos.nodeAfter : $pos.nodeBefore;

            // Only intercept when about to cross a real bracket run — this
            // covers both the inner edge (content <-> bracket, "leaving" the
            // link) and the outer edge (bracket <-> unrelated content,
            // "entering" it), since the bracket is real, positioned text now
            // rather than a phantom decoration. Interior movement within the
            // content, and movement nowhere near a link, is left untouched.
            if (!near?.marks.some((m) => m.type === bracketType)) return false;

            const bracketRange = getMarkRange($pos, bracketType);
            if (!bracketRange) return false;
            const targetPos = movingLeft ? bracketRange.from : bracketRange.to;

            const bias = movingLeft ? -1 : 1;
            const tr = state.tr.setSelection(TextSelection.near(state.doc.resolve(targetPos), bias));

            // Suppress only when the jump originates at the link's own
            // content edge (the far side carries the noteLink mark) — that's
            // "leaving" the link. Starting from the outer edge (far side
            // unrelated or absent) is "entering" it, which re-enables editing
            // via the selectionSet check above rather than suppressing.
            const leavingLink = !!far?.marks.some((m) => m.type === markType);
            if (leavingLink) tr.setMeta(noteLinkModePluginKey, 'suppress');

            view.dispatch(tr);
            return true;
          },
        },
      }),

      // Grows a noteLink mark onto text typed immediately at its start or end
      // boundary — including spaces, so multi-word link text can be typed —
      // so editing behaves like an HTML anchor. Suppressed while
      // noteLinkModePluginKey is active (see above), in which case this falls
      // through to default insertion, which (per `inclusive: false` above)
      // never carries the mark.
      new Plugin({
        key: noteLinkExtendPluginKey,
        props: {
          handleTextInput(view, from, to, text) {
            if (from !== to) return false;
            if (noteLinkModePluginKey.getState(view.state).suppressed) return false;

            const markType = view.state.schema.marks.noteLink;
            if (!markType) return false;

            const $pos = view.state.doc.resolve(from);
            const mark = findBoundaryMark($pos, markType);
            if (!mark) return false;

            const tr = view.state.tr
              .insertText(text, from, to)
              .addMark(from, from + text.length, mark);
            view.dispatch(tr);
            return true;
          },
        },
      }),

      // Enforces that a noteLink's content is only ever a link while it's
      // actually wrapped in intact "[["/"]]" — nothing upstream (backspace,
      // delete, or typing directly into a bracket run, which inherits the
      // mark like any other text since NoteLinkBracket's non-inclusive edges
      // don't prevent interior edits) stops a bracket run from being damaged
      // down to the wrong text. Without this, a user backspacing one
      // character out of a hidden "]]" ends up with a mark that's still a
      // "link" but no longer has two real bracket characters framing it — a
      // corrupted, half-collapsed state with no way back to plain text short
      // of manually deleting the stray bracket.
      //
      // appendTransaction runs once after any docChanged transaction and can
      // dispatch a corrective follow-up — the standard ProseMirror mechanism
      // for invariants a schema can't express on its own. It's cheap to skip:
      // pure selection-only transactions (arrow keys, clicks) never reach the
      // body of this check at all.
      new Plugin({
        key: noteLinkIntegrityPluginKey,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((t) => t.docChanged)) return null;

          const { doc } = newState;
          const markType = newState.schema.marks.noteLink;
          const bracketType = newState.schema.marks.noteLinkBracket;
          if (!markType || !bracketType) return null;

          const isIntact = (bracketRange, text) =>
            !!bracketRange && doc.textBetween(bracketRange.from, bracketRange.to) === text;

          // getMarkRange falls back from childAfter to childBefore (or vice
          // versa) when the side it tried first isn't marked — meaning if
          // THIS link's own bracket was deleted entirely, querying from its
          // content edge can walk straight across the gap into a
          // NEIGHBORING link's bracket instead (e.g. "[[A]][[B]]" with B's
          // own "[[" deleted: querying from B's content start for an 'open'
          // bracket falls through to A's already-correct 'close' bracket).
          // Only trust a found range as this link's own if its side attr
          // actually matches what we asked for — otherwise treat it as not
          // found, so a link with a missing bracket never causes an
          // unrelated neighbor's intact bracket to be mutated as collateral.
          const ownBracketRange = (range, side) => {
            if (!range) return null;
            const mark = doc.resolve(range.from).nodeAfter?.marks.find((m) => m.type === bracketType);
            return mark?.attrs.side === side ? range : null;
          };

          const checkedFrom = new Set();
          const broken = [];

          doc.descendants((node, pos) => {
            if (!node.isText) return;
            if (!node.marks.some((m) => m.type === markType)) return;

            const contentRange = getMarkRange(doc.resolve(pos), markType);
            if (!contentRange || checkedFrom.has(contentRange.from)) return;
            checkedFrom.add(contentRange.from);

            const openRange = ownBracketRange(getMarkRange(doc.resolve(contentRange.from), bracketType), 'open');
            const closeRange = ownBracketRange(getMarkRange(doc.resolve(contentRange.to), bracketType), 'close');
            if (!isIntact(openRange, '[[') || !isIntact(closeRange, ']]')) {
              broken.push({ contentRange, openRange, closeRange });
            }
          });

          // Second pass: an open bracket with no real noteLink content right
          // after it — the display text was deleted entirely (or never
          // there), leaving "[[]]" pointing at nothing. The first pass can't
          // see this at all, since it starts from noteLink-marked text, and
          // there isn't any once the content is gone. The two passes are
          // mutually exclusive per link (this one skips whenever content is
          // present, whether that content turns out intact or itself broken),
          // so a link is never queued twice.
          const checkedOpenFrom = new Set();
          doc.descendants((node, pos) => {
            if (!node.isText) return;
            if (!node.marks.some((m) => m.type === bracketType && m.attrs.side === 'open')) return;

            const openRange = getMarkRange(doc.resolve(pos), bracketType);
            if (!openRange || checkedOpenFrom.has(openRange.from)) return;
            checkedOpenFrom.add(openRange.from);

            const hasContent = doc.resolve(openRange.to).nodeAfter?.marks.some((m) => m.type === markType);
            if (hasContent) return; // real content follows — leave it to the first pass, intact or not

            // Reaching here already means there's no display text at all —
            // that alone is disqualifying regardless of whether the brackets
            // themselves happen to still be intact (e.g. "[[]]"), so this
            // always breaks; bracket intactness only matters for what there
            // is to actually strip a mark from below.
            const closeRange = ownBracketRange(getMarkRange(doc.resolve(openRange.to), bracketType), 'close');
            broken.push({ contentRange: null, openRange, closeRange });
          });

          if (!broken.length) return null;

          const tr = newState.tr;
          for (const { contentRange, openRange, closeRange } of broken) {
            if (contentRange) tr.removeMark(contentRange.from, contentRange.to, markType);
            if (openRange) tr.removeMark(openRange.from, openRange.to, bracketType);
            if (closeRange) tr.removeMark(closeRange.from, closeRange.to, bracketType);
          }
          return tr;
        },
      }),
    ];
  },
});
