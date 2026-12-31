import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

/** What is said between a screen's bars. It scrolls in the space left, so the controls under it stay on the screen. */
export function Notices({ children }: { children: ReactNode }) {
  return (
    <ScrollView style={styles.notices} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  notices: {
    flexGrow: 0,
    flexShrink: 1,
  },
});
