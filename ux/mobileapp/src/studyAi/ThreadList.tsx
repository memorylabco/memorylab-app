import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CheckIcon } from '@/components/icons';
import { stacked, useLargeText } from '@/components/largeText';
import { Text } from '@/components/Text';
import { ReportButton, ReportDialog } from '@/report/Report';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { studyAiThreads } from './threads';

function day(time: number) {
  const date = new Date(time);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** The user's Study AI conversations, newest first, from which one is chosen to show. */
export function ThreadList({ current, onChoose }: { current: string | null; onChoose: (threadId: string) => void }) {
  const colors = useColors();
  const large = useLargeText();
  const threads = useContent(studyAiThreads);
  const open = threads.find(({ id }) => id === current);
  // A sync can take the conversation away while a report of its name is open.
  const [reporting, setReporting] = useState<string | null>(null);
  return (
    <>
      <View accessibilityLabel="Earlier conversations" style={styles.threads}>
        <Text style={[styles.overline, { color: colors.secondary }]}>Earlier conversations</Text>
        {threads.length === 0 ? (
          <Text style={[styles.empty, { color: colors.secondary }]}>No earlier conversations</Text>
        ) : (
          <View style={[styles.list, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {threads.map((thread, index) => {
              const chosen = thread.id === current;
              const when = day(thread.updatedAt);
              return (
                <Pressable
                  key={thread.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${thread.name}, ${when}`}
                  accessibilityState={{ selected: chosen }}
                  onPress={() => onChoose(thread.id)}
                  style={[styles.row, large && stacked, index > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
                >
                  <Text numberOfLines={large ? 2 : 1} style={[styles.name, !large && styles.grow, { color: colors.ink }, chosen && styles.chosen]}>
                    {thread.name}
                  </Text>
                  <Text style={[styles.day, { color: colors.secondary }]}>{when}</Text>
                  <View style={styles.mark}>{chosen && <CheckIcon color={colors.ink} />}</View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      {open?.named && (
        <ReportButton
          quiet
          label="Report this name"
          name={`Report this name: ${open.name}`}
          onPress={() => setReporting(open.name)}
          style={styles.report}
        />
      )}
      {reporting && <ReportDialog reported={{ kind: 'conversationName', text: reporting }} onClose={() => setReporting(null)} />}
    </>
  );
}

const styles = StyleSheet.create({
  threads: {
    gap: 8,
  },
  overline: {
    paddingHorizontal: 4,
    fontFamily: fonts.bodyBold,
    fontSize: 13,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  empty: {
    paddingHorizontal: 4,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  list: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingLeft: 16,
    paddingRight: 12,
  },
  grow: {
    flex: 1,
  },
  name: {
    fontFamily: fonts.body,
    fontSize: 15,
  },
  chosen: {
    fontFamily: fonts.bodyBold,
  },
  day: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  report: {
    alignSelf: 'center',
    marginTop: 4,
  },
  mark: {
    width: 16,
    alignItems: 'center',
  },
});
