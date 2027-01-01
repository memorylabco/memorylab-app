import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PillButton } from '@/capture/parts';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CloseIcon, TrashIcon } from '@/components/icons';
import { connectionSentence } from '@memorylab/core';
import { listedConnections, removeConnection, type Database, type ListedConnection } from '@memorylab/storage';
import { Text } from '@/components/Text';
import { ReportButton, ReportDialog } from '@/report/Report';
import { useContent, useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

type Props = { noteId: string; title: string };

const stop = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** The note's connections, each opening the note at its other end, with a way to remove each and to add one. */
export function NoteConnections({ noteId, title }: Props) {
  const colors = useColors();
  const router = useRouter();
  const write = useWrite();
  const connections = useContent(useCallback((db: Database, userId: string) => listedConnections(db, userId, noteId), [noteId]));
  const [removing, setRemoving] = useState<ListedConnection | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  return (
    <View accessibilityLabel="Connections" style={[styles.section, { borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.label, { color: colors.secondary }]}>
        Connections · {connections.length}
      </Text>
      {connections.length === 0 && <Text style={[styles.empty, { color: colors.secondary }]}>No connections yet.</Text>}
      {connections.map((connection) => {
        const [from, to] = connection.fromNoteId === noteId ? [title, connection.title] : [connection.title, title];
        const sentence = connectionSentence(from, connection.relation, to);
        const madeBy = connection.madeBy === 'person' ? 'Connected by you' : 'Connected by AI';
        return (
          <View key={connection.id} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.main}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={[connection.title, sentence, connection.reason ?? '', madeBy].filter(Boolean).map(stop).join(' ')}
                onPress={() => router.push({ pathname: '/note/[id]', params: { id: connection.noteId } })}
                style={styles.text}
              >
                <Text numberOfLines={2} style={[styles.title, { color: colors.ink }]}>
                  {connection.title}
                </Text>
                <Text style={[styles.sentence, { color: colors.onChip }]}>{sentence}</Text>
                {connection.reason && <Text style={[styles.reason, { color: colors.secondary }]}>{connection.reason}</Text>}
                <Text style={[styles.madeBy, { color: colors.secondary }]}>{madeBy}</Text>
              </Pressable>
              {connection.reason && (
                <ReportButton name={`Report reason for ${connection.title}`} onPress={() => setReporting(connection.reason)} style={styles.report} />
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove connection to ${connection.title}`}
              onPress={() => setRemoving(connection)}
              hitSlop={4}
              style={styles.remove}
            >
              <CloseIcon color={colors.secondary} size={18} />
            </Pressable>
          </View>
        );
      })}
      <PillButton
        label="+ Connect a note"
        accessibilityLabel="Connect a note"
        variant="outline"
        onPress={() => router.push({ pathname: '/connect/[id]', params: { id: noteId } })}
        style={styles.connect}
      />

      {reporting && <ReportDialog reported={{ kind: 'connectionReason', text: reporting }} onClose={() => setReporting(null)} />}
      {removing && (
        <ConfirmDialog
          icon={<TrashIcon color={colors.danger} size={24} />}
          title={`Remove the connection to “${removing.title}”?`}
          message="Both notes stay. The AI won’t connect them again, but you can."
          confirm="Remove"
          cancel="Keep"
          backdropLabel="Keep connection"
          onConfirm={() => {
            write((db, userId) => removeConnection(db, userId, removing.id));
            setRemoving(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  empty: {
    fontFamily: fonts.body,
    fontSize: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
  },
  main: {
    flex: 1,
  },
  report: {
    marginTop: -10,
    paddingHorizontal: 14,
  },
  text: {
    gap: 3,
    paddingVertical: 12,
    paddingLeft: 14,
  },
  title: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  sentence: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  reason: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  madeBy: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  remove: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connect: {
    alignSelf: 'flex-start',
  },
});
