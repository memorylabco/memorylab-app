import type { Draft } from '@memorylab/agent';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { draftChanged, type NoteDraft } from '@/capture/draft';
import type { FormWriting } from '@/capture/formWriting';
import { NoteForm, type NoteFormHandle } from '@/capture/NoteForm';
import { PillButton } from '@/capture/parts';
import { CheckIcon } from '@/components/icons';
import { Text } from '@/components/Text';
import { Cloze, Markdown } from '@/markdown/Markdown';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { draftPlace, forgetWriting, writingLeft } from '@/writing/keptWriting';
import { draftChoices, noteDraftOf, shownNote, toSave } from './draftNotes';
import type { StudyAi } from './useStudyAi';

type Props = {
  threadId: string;
  drafts: Draft[];
  /** The ids of drafts a later answer changed. */
  replaced: Set<string>;
  ai: StudyAi;
  /** Called as the note form opens over the conversation. */
  beforeEdit(): void;
};

/** The notes an answer drafted, each to save, edit or remove, and Save all for more than one. */
export function Drafts({ threadId, drafts, replaced, ai, beforeEdit }: Props) {
  const stored = useContent(draftChoices);
  const shown = useContent(useCallback((db, userId) => drafts.map((draft) => shownNote(db, userId, draft)), [drafts]));
  const userId = useUserId();
  const form = useRef<NoteFormHandle>(null);
  const placeOf = (draft: Draft) => draftPlace(threadId, draft.id);
  // What was left of a draft's edits, unless its note has them: the app can close between saving them and forgetting them.
  const editsLeft = (draft: Draft) => {
    const left = writingLeft<FormWriting>(appDatabase(), userId, placeOf(draft));
    return left && (draft.status !== 'saved' || left.card !== null || draftChanged(left.draft, shownNote(appDatabase(), userId, draft)));
  };
  // A draft left while it was being edited opens again.
  const [editing, setEditing] = useState<Draft | null>(() => drafts.find(editsLeft) ?? null);
  useEffect(() => {
    for (const draft of drafts) if (draft.status === 'saved' && !editsLeft(draft)) forgetWriting(appDatabase(), userId, placeOf(draft));
  }, [drafts]);
  const unsaved = toSave(drafts, replaced);

  return (
    <View style={styles.drafts}>
      {drafts.map((draft, at) => (
        <DraftCard
          key={draft.id}
          draft={draft}
          note={shown[at]}
          replaced={replaced.has(draft.id)}
          deck={stored.named.find((deck) => deck.id === shown[at].deckId)}
          disabled={ai.busy}
          failed={ai.draftFailed?.id === draft.id ? ai.draftFailed.text : null}
          onSave={() => ai.drafts.save([draft])}
          onEdit={() => {
            beforeEdit();
            setEditing(draft);
          }}
          onRemove={() => ai.drafts.remove(draft)}
          onUndo={() => ai.drafts.undo(draft)}
        />
      ))}
      {drafts.length > 1 && unsaved.length > 0 && (
        <PillButton label="Save all" disabled={ai.busy} onPress={() => ai.drafts.save(unsaved)} style={styles.saveAll} />
      )}
      <Modal visible={editing !== null} animationType="slide" onRequestClose={() => form.current?.back()}>
        {editing && (
          <NoteForm
            ref={form}
            heading="New note"
            place={placeOf(editing)}
            discards="changes"
            inModal
            initial={noteDraftOf(editing)}
            suggestions
            linksAsText
            decks={stored.named.filter((deck) => deck.id === editing.deckId || stored.decks.includes(deck))}
            knownTags={stored.tags}
            onClose={() => setEditing(null)}
            onSave={async (fields) => {
              if (!(await ai.drafts.saveEdited(editing, fields))) throw new Error('The draft wasn’t saved');
              forgetWriting(appDatabase(), userId, placeOf(editing));
              setEditing(null);
            }}
          />
        )}
      </Modal>
    </View>
  );
}

type CardProps = {
  draft: Draft;
  /** The draft, or the note it was saved as. */
  note: NoteDraft;
  /** A later answer changed this draft. */
  replaced: boolean;
  deck: { title: string; color?: string } | undefined;
  disabled: boolean;
  failed: string | null;
  onSave(): void;
  onEdit(): void;
  onRemove(): void;
  onUndo(): void;
};

function DraftCard({ draft, note, replaced, deck, disabled, failed, onSave, onEdit, onRemove, onUndo }: CardProps) {
  const colors = useColors();
  const setAside = draft.status === 'removed' || (draft.status === 'drafted' && replaced);

  return (
    <View
      accessibilityLabel={`Draft: ${note.title}`}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, setAside && styles.setAside]}
    >
      {!setAside && (
        <View style={styles.meta}>
          {deck ? (
            <View style={[styles.chip, { backgroundColor: colors.chip }]}>
              <View style={[styles.swatch, { backgroundColor: deck.color ?? colors.border }]} />
              <Text style={[styles.chipText, { color: colors.onChip }]}>{deck.title}</Text>
            </View>
          ) : (
            <Text style={[styles.chipText, styles.noDeck, { color: colors.secondary }]}>Not in a deck</Text>
          )}
          {note.tags.map((tag) => (
            <Text key={tag} style={[styles.chipText, styles.chip, { color: colors.onChip, backgroundColor: colors.chip }]}>
              #{tag}
            </Text>
          ))}
        </View>
      )}
      <Text style={[styles.title, { color: colors.ink }]}>{note.title}</Text>
      {!setAside && (
        <>
          <Markdown text={note.content} style={[styles.content, { color: colors.body }]} />
          {(note.flashcard || note.cloze) && (
            <View style={[styles.flashcard, { backgroundColor: colors.sunken }]}>
              <Text style={[styles.kind, { color: colors.secondary }]}>{note.flashcard ? 'Flashcard' : 'Cloze'}</Text>
              {note.flashcard ? (
                <>
                  <Markdown text={note.flashcard.front} style={[styles.front, { color: colors.ink }]} />
                  <Markdown text={note.flashcard.back} style={[styles.back, { color: colors.secondary }]} />
                  {note.flashcard.hint.trim() !== '' && (
                    <View style={styles.hint}>
                      <Text style={[styles.back, { color: colors.secondary }]}>Hint:</Text>
                      <View style={styles.hintText}>
                        <Markdown text={note.flashcard.hint} style={[styles.back, { color: colors.secondary }]} />
                      </View>
                    </View>
                  )}
                </>
              ) : (
                <Cloze text={note.cloze?.text ?? ''} blanks="lines" style={[styles.front, { color: colors.ink }]} />
              )}
            </View>
          )}
        </>
      )}
      {failed && (
        <Text accessibilityRole="alert" style={[styles.failed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
          {failed}
        </Text>
      )}
      {draft.status === 'saved' ? (
        <View style={styles.footer}>
          <CheckIcon color={colors.link} />
          <Text style={[styles.status, { color: colors.ink }]}>Saved · first review tomorrow</Text>
          <PillButton label="Undo" variant="plain" disabled={disabled} onPress={onUndo} style={styles.last} />
        </View>
      ) : draft.status === 'removed' ? (
        <View style={styles.footer}>
          <Text style={[styles.status, { color: colors.secondary }]}>Removed</Text>
          <PillButton label="Undo" variant="plain" disabled={disabled} onPress={onUndo} style={styles.last} />
        </View>
      ) : replaced ? (
        <Text style={[styles.status, { color: colors.secondary }]}>Changed in a later reply</Text>
      ) : (
        <View style={styles.footer}>
          <PillButton label="Save" disabled={disabled} onPress={onSave} />
          <PillButton label="Edit" variant="outline" disabled={disabled} onPress={onEdit} />
          <PillButton label="Remove" variant="plain" disabled={disabled} onPress={onRemove} style={styles.last} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  drafts: {
    gap: 10,
  },
  card: {
    gap: 8,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  setAside: {
    opacity: 0.7,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  noDeck: {
    paddingVertical: 3,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  chipText: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
  },
  title: {
    fontFamily: fonts.heading,
    fontSize: 18,
  },
  content: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  flashcard: {
    gap: 4,
    padding: 12,
    borderRadius: 12,
  },
  kind: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  front: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
  back: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  hint: {
    flexDirection: 'row',
    gap: 4,
  },
  hintText: {
    flex: 1,
  },
  failed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 10,
    borderRadius: 10,
    overflow: 'hidden',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  status: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  last: {
    marginLeft: 'auto',
  },
  saveAll: {
    alignSelf: 'flex-end',
  },
});
