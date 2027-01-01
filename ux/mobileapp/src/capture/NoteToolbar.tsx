import { useKeyboard } from '@10play/tentap-editor';
import { useState, type ReactNode, type RefObject } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { readingColumn } from '@/components/column';
import { KeyboardDownIcon } from '@/components/icons';
import { useLargeText } from '@/components/largeText';
import type { NoteEditorHandle, NoteFormat } from '@/editor/NoteEditor';
import { useColors } from '@/theme';
import type { AskAi } from './AskAiPanel';
import { DictateButton, LinkPaths } from './parts';
import type { Dictation } from './useDictation';

// The web's tools, with its icons. The lists come first, as the last ones are out of sight beside Dictate.
const tools: { format: NoteFormat; label: string; paths: string[] }[] = [
  { format: 'bulletList', label: 'Bulleted list', paths: ['M9 6h11M9 12h11M9 18h11', 'M4 6h.01M4 12h.01M4 18h.01'] },
  {
    format: 'orderedList',
    label: 'Numbered list',
    paths: ['M10 6h10M10 12h10M10 18h10', 'M4 5l1.5-1v5M3.5 14.5a1.5 1.5 0 1 1 2.5 1.2L3.5 19h3'],
  },
  { format: 'bold', label: 'Bold', paths: ['M7 4h6a4 4 0 0 1 0 8H7z', 'M7 12h7a4 4 0 0 1 0 8H7z'] },
  { format: 'italic', label: 'Italic', paths: ['M14 4h-4M14 20h-4M14 4l-4 16'] },
  { format: 'heading', label: 'Heading', paths: ['M6 4v16M18 4v16M6 12h12'] },
  { format: 'codeBlock', label: 'Code', paths: ['M8 8l-4 4 4 4M16 8l4 4-4 4'] },
];

const TOOL = 44;
const GAP = 4;

/** The space between the tools: where they don't all fit, what cuts the last in sight in half, which shows there are more. */
function gapIn(width: number, count: number) {
  if (width === 0 || count * (TOOL + GAP) - GAP <= width) return GAP;
  const beforeLast = width - TOOL / 2;
  return beforeLast / Math.max(1, Math.floor(beforeLast / TOOL)) - TOOL;
}

type Props = {
  editor: RefObject<NoteEditorHandle | null>;
  /** The formatting the cursor is in. */
  formats: NoteFormat[];
  onLinkNote(): void;
  askAi: AskAi;
  /** Has Study AI explain the selected text. Without it, the tool isn't there. */
  onExplain?(): void;
  dictation: Dictation;
};

export function NoteToolbar({ editor, formats, onLinkNote, askAi, onExplain, dictation }: Props) {
  const colors = useColors();
  const large = useLargeText();
  const { isKeyboardUp } = useKeyboard();
  const [width, setWidth] = useState(0);

  const hideKeyboard = () => {
    editor.current?.blur();
    Keyboard.dismiss();
  };

  return (
    <View style={[styles.toolbar, { borderColor: colors.border }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        // A tap would otherwise close the keyboard first.
        keyboardShouldPersistTaps="always"
        testID="note-tools"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={styles.tools}
        contentContainerStyle={{ gap: gapIn(width, tools.length + (onExplain ? 3 : 2)) }}
      >
        <ToolButton
          label="Ask AI"
          hint={askAi.offline ? 'You’re offline, so AI is paused' : 'Rewrites the selected text'}
          disabled={!askAi.ready}
          onPress={() => void askAi.open()}
        >
          <Path d="M4 5h16v11H10l-5 4v-4H4z" />
        </ToolButton>
        {onExplain && (
          <ToolButton
            label="Explain"
            hint={askAi.offline ? 'You’re offline, so AI is paused' : 'Has Study AI explain the selected text'}
            disabled={!askAi.ready}
            onPress={onExplain}
          >
            <Path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
          </ToolButton>
        )}
        <ToolButton label="Link a note" disabled={formats.includes('codeBlock')} onPress={onLinkNote}>
          <LinkPaths />
        </ToolButton>
        {tools.map(({ format, label, paths }) => (
          <ToolButton key={format} label={label} on={formats.includes(format)} onPress={() => editor.current?.toggle(format)}>
            {paths.map((d) => (
              <Path key={d} d={d} />
            ))}
          </ToolButton>
        ))}
      </ScrollView>
      <DictateButton dictation={dictation} short={isKeyboardUp || large} />
      {isKeyboardUp && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hide keyboard"
          onPress={hideKeyboard}
          style={[styles.tool, styles.hideKeyboard, { backgroundColor: colors.chip }]}
        >
          <KeyboardDownIcon color={colors.ink} />
        </Pressable>
      )}
    </View>
  );
}

type ToolButtonProps = { label: string; hint?: string; on?: boolean; disabled?: boolean; onPress(): void; children: ReactNode };

function ToolButton({ label, hint, on, disabled = false, onPress, children }: ToolButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.tool, disabled && styles.off, on && { backgroundColor: colors.accentTint }]}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={on ? colors.onAccentTint : colors.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    ...readingColumn,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tool: {
    width: TOOL,
    height: TOOL,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: {
    opacity: 0.4,
  },
  tools: {
    flex: 1,
  },
  hideKeyboard: {
    marginLeft: 4,
  },
});
