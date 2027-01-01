import { useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from 'react-native';

import type { Caret } from '@/editor/NoteEditor';

const MARGIN = 12;

/**
 * Scrolls a form to keep the line its editor's cursor is on in sight, as the cursor moves and as the keyboard and what
 * is above it take room from the form. The editor is as tall as its text, so it never scrolls by itself.
 */
export function useCaretInView() {
  const form = useRef<ScrollViewInstance>(null);
  const scrolled = useRef(0);
  const [caret, setCaret] = useState<Caret | null>(null);
  const [formHeight, setFormHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [editorTop, setEditorTop] = useState(0);

  useEffect(() => {
    if (!caret || formHeight === 0) return;
    const lowest = editorTop + caret.top - MARGIN;
    const highest = editorTop + caret.bottom + MARGIN - formHeight;
    // A form too short for the margins shows the end of the line.
    const y = scrolled.current < highest || highest > lowest ? highest : Math.min(scrolled.current, lowest);
    if (y === scrolled.current) return;
    form.current?.scrollTo({ y: Math.max(0, y), animated: false });
    // The text can grow after the cursor moves on to a new line. The form scrolls no further than it is until then, and
    // says nothing where that leaves it in place.
    const furthest = contentHeight > 0 ? Math.max(0, contentHeight - formHeight) : Infinity;
    scrolled.current = Math.min(Math.max(0, y), furthest);
  }, [caret, formHeight, contentHeight, editorTop]);

  return {
    onCaret: setCaret,
    /** For the ScrollView the editor is in. */
    form: {
      ref: form,
      scrollEventThrottle: 16,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => (scrolled.current = event.nativeEvent.contentOffset.y),
      onLayout: (event: LayoutChangeEvent) => setFormHeight(event.nativeEvent.layout.height),
      onContentSizeChange: (_width: number, height: number) => setContentHeight(height),
    },
    /** For the view the editor is in, straight inside that ScrollView. */
    onEditorLayout: (event: LayoutChangeEvent) => setEditorTop(event.nativeEvent.layout.y),
  };
}
