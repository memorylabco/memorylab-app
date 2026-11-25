import { useKeyboard } from '@10play/tentap-editor';
import type { ReactNode, RefObject } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { KeyboardDownIcon } from '@/components/icons';
import type { NoteEditorHandle } from '@/editor/NoteEditor';
import { useColors } from '@/theme';
import { DictateButton } from './parts';
import type { Dictation } from './useDictation';

export function NoteToolbar({ editor, dictation }: { editor: RefObject<NoteEditorHandle | null>; dictation: Dictation }) {
  const colors = useColors();
  const { isKeyboardUp } = useKeyboard();

  const hideKeyboard = () => {
    editor.current?.blur();
    Keyboard.dismiss();
  };

  return (
    <View style={[styles.toolbar, { borderColor: colors.border }]}>
      <ToolButton label="Bold" onPress={() => editor.current?.toggleBold()}>
        <Path d="M7 4h6a4 4 0 0 1 0 8H7z" />
        <Path d="M7 12h7a4 4 0 0 1 0 8H7z" />
      </ToolButton>
      <ToolButton label="Bulleted list" onPress={() => editor.current?.toggleBulletList()}>
        <Path d="M9 6h11M9 12h11M9 18h11" />
        <Path d="M4 6h.01M4 12h.01M4 18h.01" />
      </ToolButton>
      <View style={styles.spacer} />
      <DictateButton dictation={dictation} />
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

function ToolButton({ label, onPress, children }: { label: string; onPress(): void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.tool}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tool: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spacer: {
    flex: 1,
  },
  hideKeyboard: {
    marginLeft: 4,
  },
});
