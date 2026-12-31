import type { Editor } from '@tiptap/react';
import { Component, createRef, type ReactNode } from 'react';

const gap = 8;

/** The room `HeldTop` takes over the editor's text, so that the caret is scrolled clear of it. */
export const belowHeldTop = {
  get top() {
    return (document.querySelector<HTMLElement>('.note-held')?.offsetHeight ?? 0) + gap;
  },
  bottom: 5,
  left: 0,
  right: 0,
};

// A browser leaves a text field where it is if it is in the window, though the bar covers it.
function showField({ target }: FocusEvent) {
  if (target instanceof Element && target.matches('input, textarea') && !target.closest('.note-held')) target.scrollIntoView?.({ block: 'nearest' });
}

type Props = {
  editor: Editor;
  /** What says it isn't being saved, or null while it is. */
  notice: ReactNode;
  children: ReactNode;
};

/**
 * A note's or page's tools, and what says it isn't being saved, held at the top of the window as its text scrolls. The
 * line being typed stays where it is as the notice comes and goes, or moves only as far as it must to stay clear of it.
 */
export class HeldTop extends Component<Props> {
  private readonly bar = createRef<HTMLDivElement>();
  // Its tools wrap in a narrow window, so only the page knows its height.
  private readonly resized =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => this.note().style.setProperty('--note-held-height', `${this.bar.current!.offsetHeight}px`));

  // Set as it mounts, as the bar has gone by the time it unmounts.
  private stop = () => {};

  override componentDidMount() {
    const note = this.note();
    this.resized?.observe(this.bar.current!);
    note.addEventListener('focusin', showField);
    this.stop = () => {
      this.resized?.disconnect();
      note.removeEventListener('focusin', showField);
    };
  }

  override componentWillUnmount() {
    this.stop();
  }

  override getSnapshotBeforeUpdate() {
    return this.textTop();
  }

  override componentDidUpdate(before: Props, _state: unknown, textTop: number) {
    if (!before.notice === !this.props.notice) return;
    // None where the browser has kept the text in place itself, as most do once the page has scrolled.
    const moved = this.textTop() - textTop;
    const target = this.scroller().scrollTop + moved;
    this.makeRoom(target);
    this.scroller().scrollTop = target;
    const { bottom, height } = this.bar.current!.getBoundingClientRect();
    const covered = Math.max(bottom, this.scrollerTop() + height) + gap - this.lineTop();
    if (covered > 0) this.scroller().scrollTop -= covered;
  }

  override render() {
    return (
      <div ref={this.bar} className="note-held">
        {/* First, so nothing that arrives later moves its buttons. */}
        {this.props.notice}
        {this.props.children}
      </div>
    );
  }

  private note() {
    return this.bar.current!.closest<HTMLElement>('.note-screen, .note-embedded')!;
  }

  private scroller() {
    return this.bar.current!.closest('.session-edit-body') ?? document.documentElement;
  }

  private scrollerTop() {
    const scroller = this.scroller();
    return scroller === document.documentElement ? 0 : scroller.getBoundingClientRect().top;
  }

  private textTop() {
    return this.props.editor.view.dom.getBoundingClientRect().top;
  }

  /** The top of the line with the caret, in the text or in the title; below everything when neither has it. */
  private lineTop() {
    const { view } = this.props.editor;
    if (view.hasFocus()) return view.coordsAtPos(view.state.selection.head).top;
    const title = document.activeElement?.closest('.note-title');
    return title ? title.getBoundingClientRect().top : Infinity;
  }

  /** Lengthens a note that ends too soon for the page to scroll that far. */
  private makeRoom(target: number) {
    const note = this.note();
    note.style.marginBottom = '';
    const scroller = this.scroller();
    if (target <= scroller.scrollHeight - scroller.clientHeight) return;
    const end = note.getBoundingClientRect().bottom - this.scrollerTop() + scroller.scrollTop;
    note.style.marginBottom = `${Math.max(0, target + scroller.clientHeight - end)}px`;
  }
}
