import {
  clozeAnswers,
  fold,
  gapNames,
  isRevising,
  namesTitle,
  ratingGaps,
  relateQuestion,
  sessionSize,
  type ContentDocument,
  type Exercise as AskedExercise,
  type ExerciseKind,
  type ReviewRating,
  type SavedConnection,
} from '@memorylab/core';
import {
  archivedDecks,
  archiveNote,
  cardExercises,
  getDocument,
  restoreNote,
  stopRevising,
  updateDocument,
  type Database,
  type ExerciseCard,
} from '@memorylab/storage';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAuth } from '@/auth/AuthProvider';
import { CardEditor } from '@/capture/CardEditor';
import { cardChanged, draftOf, ontoCards, storedCloze, type CardKind, type CardWriting, type NoteDraft } from '@/capture/draft';
import { NoteTextEditor } from '@/capture/NoteTextEditor';
import { useCardDictation } from '@/capture/useDictation';
import { goBack } from '@/components/goBack';
import { CloseIcon, MoreIcon, PencilIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { barText, useLargeText } from '@/components/largeText';
import { MessagePlace, sayArchived } from '@/components/Message';
import { Text } from '@/components/Text';
import { useAndroidBack } from '@/components/useAndroidBack';
import { plural } from '@/decks/library';
import { deckTitle, deckTitles, titleOf } from '@/notes/notes';
import { Cloze, Markdown } from '@/markdown/Markdown';
import {
  comingUp,
  exercisesOf,
  minutesFor,
  notes,
  notesToPractise,
  ratingsOffered,
  review,
  revisionSettings,
  sessionNotes,
  shownReview,
  streak,
  type Exercise,
  type RevisionSettings,
  type ShownReview,
} from '@/revise/revision';
import { useRefreshWhileOpen } from '@/revise/useRefreshWhileOpen';
import { useToday } from '@/revise/useToday';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId, useWrite } from '@/storage/useContent';
import { fonts, useColors, useIsTablet, type Colors } from '@/theme';
import { keepRest, notePlace, revisionPlace } from '@/writing/keptWriting';
import { useWritingLeft } from '@/writing/useKeptWriting';
import { useUnsavedWriting } from '@/writing/useUnsavedWriting';

// The note at a connection's other end is the cue for the card's note.
type Relate = { connection: SavedConnection; neighbour: ContentDocument };
// An edit replaces note, so the review the card was shown with is kept apart.
type Card = {
  note: ContentDocument;
  shown: ShownReview;
  deck?: string;
  exercise?: ExerciseKind;
  relate?: Relate;
  /** Counts the times its note came back asking something else, each of which starts the card afresh. */
  round?: number;
};
// A single card is one opened from search, so answering it goes back there.
// One of given notes asks them due or not, and out of revision or not.
type Session = { cards: Card[]; settings: RevisionSettings; startedAt: number; single?: boolean; given?: boolean };

const cardOf = (asked: ExerciseCard, titles: Map<string, string>): Card => ({
  note: asked.note,
  shown: shownReview(asked.note),
  deck: deckTitle(asked.note, titles),
  exercise: asked.exercise.kind,
  relate: 'connection' in asked ? { connection: asked.connection, neighbour: asked.neighbour } : undefined,
});

/** The card for a note that was opened from it, as the note is now. One asking the same keeps its place. */
function cardAgain(card: Card, now: Card, single = false): Card {
  // Stopping and resuming moves when the note is due, but only a review elsewhere leaves this card nothing to rate.
  const shown = card.shown.last === now.shown.last ? now.shown : card.shown;
  const same = single || (card.exercise === now.exercise && card.relate?.connection.id === now.relate?.connection.id);
  if (!same) return { ...now, shown, round: (card.round ?? 0) + 1 };
  return { ...card, note: now.note, deck: now.deck, relate: card.relate && now.relate, shown };
}

export default function RevisionScreen() {
  const { decks, note: noteId, card, notes: given } = useLocalSearchParams<{ decks?: string; note?: string; card?: string; notes?: string }>();
  const userId = useAuth().user!.id;
  const [session] = useState<Session | null>(() => {
    const db = appDatabase();
    const settings = revisionSettings(db, userId);
    const titles = deckTitles(db, userId);
    if (typeof noteId === 'string' && noteId) {
      const note = getDocument(db, userId, noteId);
      if (!note || note.contentType !== 'note' || note.isArchived === true) return null;
      const exercise = exercisesOf(note).find((e) => e === card);
      return { cards: [{ note, shown: shownReview(note), deck: deckTitle(note, titles), exercise }], settings, startedAt: Date.now(), single: true };
    }
    let noteIds: string[] = [];
    if (typeof given === 'string' && given) {
      const found = notesToPractise(db, userId, given.split(','));
      noteIds = found.slice(0, sessionSize(found.length, settings.sessionLimit)).map((note) => note.id);
    } else if (typeof decks === 'string' && decks) {
      noteIds = sessionNotes(db, userId, new Set(decks.split(',')), settings.sessionLimit).map((note) => note.id);
    }
    const cards = cardExercises(db, userId, noteIds).map((asked) => cardOf(asked, titles));
    return cards.length ? { cards, settings, startedAt: Date.now(), given: Boolean(given) } : null;
  });

  if (!session) return <Redirect href="/revise" />;
  return <RevisionSession {...session} />;
}

function useEndSession() {
  const router = useRouter();
  return () => goBack(router, '/revise');
}

const archivedDeckIds = (db: Database, userId: string) =>
  archivedDecks(db, userId)
    .map((deck) => deck.id)
    .sort()
    .join(',');

type Editing = { note: ContentDocument; exercise: ExerciseKind };

const asNote = (exercise: ExerciseKind): exercise is 'recall' | 'explain' | 'relate' =>
  exercise !== 'flashcard' && exercise !== 'cloze';

function RevisionSession({ cards: sessionCards, settings, startedAt, single, given }: Session) {
  const colors = useColors();
  const router = useRouter();
  const userId = useUserId();
  const endSession = useEndSession();
  const write = useWrite();
  const aboveKeyboard = useKeyboardLift();
  const [cards, setCards] = useState(sessionCards);
  const [index, setIndex] = useState(0);
  const [tally, setTally] = useState<Record<ReviewRating, number>>({ Forgot: 0, Hard: 0, Easy: 0 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const paused = useContent(archivedDeckIds);
  const goneIds = useCallback(
    (db: Database, userId: string) =>
      sessionCards
        .filter((shown) => {
          const note = getDocument(db, userId, shown.note.id);
          // A card opened from search, or one of given notes, can be of a note out of revision.
          return !note || note.isArchived === true || (!single && !given && !isRevising(note));
        })
        .map((shown) => shown.note.id)
        .join(','),
    [sessionCards, single, given],
  );
  const gone = useContent(goneIds);
  const opened = useRef<string | null>(null);
  const [away, setAway] = useState(false);
  const ending = useRef(false);

  // A deck archived during a session, as by a sync, takes its cards not yet answered with it.
  useEffect(() => {
    if (single || !paused) return;
    const ids = new Set(paused.split(','));
    setCards((current) => {
      const kept = current.filter((card, at) => at < index || !ids.has(card.note.topicId));
      return kept.length === current.length ? current : kept;
    });
  }, [paused]);

  // A note archived, deleted or taken out of revision, as by a sync or on its own screen, takes its card with it if it
  // hasn't been answered, once any edit open on it, or the note opened from it, is closed. It can be put back until then.
  useEffect(() => {
    if (single || !gone || editing || away) return;
    const ids = new Set(gone.split(','));
    setCards((current) => {
      const kept = current.filter((card, at) => at < index || !ids.has(card.note.id));
      return kept.length === current.length ? current : kept;
    });
  }, [gone, editing, away]);

  // Only in view, as going back would otherwise close the note opened over it.
  useFocusEffect(
    useCallback(() => {
      if (single && gone && !editing && !ending.current) endSession();
    }, [gone, editing]),
  );

  useFocusEffect(
    useCallback(() => {
      const id = opened.current;
      opened.current = null;
      setAway(false);
      if (!id) return;
      const db = appDatabase();
      const [asked] = cardExercises(db, userId, [id]);
      if (!asked) return;
      const now = cardOf(asked, deckTitles(db, userId));
      setCards((current) => current.map((card) => (card.note.id === id ? cardAgain(card, now, single) : card)));
    }, [userId]),
  );

  if (index >= cards.length) return <SessionComplete {...tally} forgotButton={settings.forgotButton} startedAt={startedAt} />;

  const card = cards[index];
  const answer = (rating: ReviewRating, exercise: AskedExercise) => {
    if (write((db, userId) => review(db, userId, card.note.id, card.shown, rating, exercise, settings)) === 'reviewed') {
      setTally((current) => ({ ...current, [rating]: current[rating] + 1 }));
    }
    if (single) endSession();
    else setIndex((current) => current + 1);
  };

  const takeOut = (change: (db: Database, userId: string, id: string) => unknown) => {
    ending.current = single === true;
    try {
      write((db, userId) => change(db, userId, card.note.id));
    } catch (error) {
      ending.current = false;
      throw error;
    }
    if (single) endSession();
    else setCards((current) => current.filter(({ note }) => note.id !== card.note.id));
  };
  const openNote = () => {
    opened.current = card.note.id;
    setAway(true);
    router.push({ pathname: '/note/[id]', params: { id: card.note.id } });
  };

  const saveEdit = (noteId: string, place: string, changes: Partial<ContentDocument>, rest: object | null = null) => {
    const edited = write((db, userId) =>
      db.transaction((tx) => {
        keepRest(tx, userId, place, rest);
        return updateDocument(tx, userId, noteId, changes);
      }),
    );
    setCards((current) => current.map((shown) => (shown.note.id === noteId ? { ...shown, note: edited } : shown)));
    setEditing(null);
  };

  const editPlace = editing && (asNote(editing.exercise) ? notePlace(editing.note.id) : revisionPlace(editing.note.id, editing.exercise));

  return (
    <SafeAreaView style={[styles.grow, { backgroundColor: colors.background }]} onLayout={aboveKeyboard.onContainerLayout}>
      <View style={styles.grow} onLayout={aboveKeyboard.onLayout}>
        <View
          style={styles.session}
          accessibilityElementsHidden={editing !== null}
          importantForAccessibility={editing ? 'no-hide-descendants' : 'auto'}
        >
          <Progress position={index + 1} total={cards.length} />
          <MessagePlace />
          <CardView
            key={`${card.note.id} ${card.round ?? 0}`}
            card={card}
            settings={settings}
            onAnswer={answer}
            onOpenNote={openNote}
            onStopRevising={() => takeOut(stopRevising)}
            onArchive={() => {
              const { note } = card;
              takeOut(archiveNote);
              sayArchived(titleOf(note), () => write((db, userId) => restoreNote(db, userId, note.id)));
            }}
            onEdit={(exercise) => setEditing({ note: card.note, exercise })}
          />
        </View>
        {editing && editPlace && (
          <View style={[StyleSheet.absoluteFill, { bottom: aboveKeyboard.lift }]}>
            {asNote(editing.exercise) ? (
              <NoteTextEditor
                noteId={editing.note.id}
                place={editPlace}
                initial={draftOf(editing.note)}
                onSave={(fields, beside) => saveEdit(editing.note.id, editPlace, fields, beside)}
                onClose={() => setEditing(null)}
              />
            ) : (
              <EditCard
                place={editPlace}
                note={editing.note}
                kind={editing.exercise}
                onSave={(changes) => saveEdit(editing.note.id, editPlace, changes)}
                onClose={() => setEditing(null)}
              />
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

/** What a card's editor left on the phone held, and the note it was opened on. */
type EditWriting = { from: NoteDraft; card: CardWriting; clashes: CardKind[] };

function EditCard({
  place,
  note,
  kind,
  onSave,
  onClose,
}: {
  place: string;
  note: ContentDocument;
  kind: CardKind;
  onSave(changes: Partial<ContentDocument>): void;
  onClose(): void;
}) {
  const { dictation, onDictationTarget } = useCardDictation();
  const [saveFailed, setSaveFailed] = useState(false);
  const from = draftOf(note);
  const left = useWritingLeft<EditWriting>(place);
  const [opened] = useState(() => {
    if (!left) return { card: null, clashes: [] };
    const { card, clashes } = ontoCards(left.card, left.from, from);
    return { card, clashes: [...left.clashes, ...clashes] };
  });
  const [card, setCard] = useState<CardWriting | null>(opened.card);
  const changed = (card && cardChanged(card, from)) || dictation.heard.trim() !== '';
  const writing: EditWriting | null = changed && card ? { from, card, clashes: opened.clashes } : null;
  const unsaved = useUnsavedWriting(place, writing, {
    discards: 'changes',
    onAsk: () => {
      if (dictation.listening) dictation.stop();
    },
  });
  useAndroidBack(dictation.listening ? dictation.stop : onClose);
  return (
    <>
      <CardEditor
        kind={kind}
        kinds={[kind]}
        flashcard={from.flashcard}
        cloze={from.cloze}
        left={opened.card}
        clashes={opened.clashes}
        unsaved={left !== undefined && writing !== null}
        dictation={dictation}
        onDictationTarget={onDictationTarget}
        onWriting={setCard}
        saveFailed={saveFailed}
        onAdd={(card) => {
          unsaved.finish();
          try {
            onSave('flashcard' in card ? card : { cloze: storedCloze(card.cloze) });
          } catch {
            unsaved.resume();
            setSaveFailed(true);
          }
        }}
        onDiscard={() => unsaved.discard(onClose)}
      />
      {unsaved.question}
    </>
  );
}

function Progress({ position, total }: { position: number; total: number }) {
  const colors = useColors();
  const isTablet = useIsTablet();
  const endSession = useEndSession();
  const label = `Card ${position} of ${total}`;
  const left = `~${minutesFor(total - position + 1)} min left`;
  const bar = (
    <View
      role="progressbar"
      accessibilityLabel="Session progress"
      accessibilityValue={{ min: 0, max: total, now: position }}
      style={[styles.track, isTablet && styles.tabletTrack, { backgroundColor: colors.border }]}
    >
      <View style={[styles.fill, { width: `${(position / total) * 100}%`, backgroundColor: colors.accent }]} />
    </View>
  );

  if (isTablet) {
    return (
      <View style={styles.progressRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="End session"
          onPress={endSession}
          style={[styles.endPill, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <CloseIcon color={colors.ink} size={18} />
          <Text {...barText} style={[styles.endPillText, { color: colors.ink }]}>End session</Text>
        </Pressable>
        {bar}
        <Text {...barText} style={[styles.progressText, { color: colors.secondary }]}>{`${label} · ${left}`}</Text>
      </View>
    );
  }
  return (
    <View style={styles.progressRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="End session"
        onPress={endSession}
        style={[styles.endButton, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <CloseIcon color={colors.ink} size={18} />
      </Pressable>
      <View style={styles.progress}>
        <View style={styles.progressLabels}>
          <Text {...barText} style={[styles.progressText, { color: colors.secondary }]}>{label}</Text>
          <Text {...barText} style={[styles.progressText, { color: colors.secondary }]}>{left}</Text>
        </View>
        {bar}
      </View>
    </View>
  );
}

const exerciseNames: Record<ExerciseKind, string> = {
  flashcard: 'flashcard',
  cloze: 'cloze',
  recall: 'note',
  explain: 'note',
  relate: 'note',
};

const showAsNames: Record<ExerciseKind, string> = { ...exerciseNames, explain: 'explain', relate: 'relate' };

function CardView({
  card,
  settings,
  onAnswer,
  onOpenNote,
  onStopRevising,
  onArchive,
  onEdit,
}: {
  card: Card;
  settings: RevisionSettings;
  onAnswer: (rating: ReviewRating, exercise: AskedExercise) => void;
  onOpenNote: () => void;
  onStopRevising: () => void;
  onArchive: () => void;
  onEdit: (exercise: ExerciseKind) => void;
}) {
  const { note, deck, relate } = card;
  const colors = useColors();
  const isTablet = useIsTablet();
  const large = useLargeText();
  const exercises = exercisesOf(note);
  const [picked, setPicked] = useState<ExerciseKind>(card.exercise ?? exercises[0]);
  const [revealed, setRevealed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [failed, setFailed] = useState<'stop revising' | 'archive'>();
  // The kind picked for the card stays on offer once another is shown.
  const kinds: ExerciseKind[] = card.exercise === 'explain' || card.exercise === 'relate' ? [card.exercise, ...exercises] : exercises;
  const exercise = kinds.includes(picked) ? picked : kinds[0];
  // The note lost the card shown while it was open, and the answer seen was that card's.
  if (exercise !== picked) {
    setPicked(exercise);
    setRevealed(false);
  }
  const others = kinds.filter((e) => e !== exercise);
  const revising = isRevising(note);
  const title = titleOf(note);
  const width = isTablet ? styles.tabletWidth : styles.phoneWidth;

  const show = (next: ExerciseKind) => {
    setPicked(next);
    setRevealed(false);
    setMenuOpen(false);
  };
  const edit = () => {
    setMenuOpen(false);
    onEdit(exercise);
  };
  const editLabel = `Edit ${exerciseNames[exercise]}`;
  const rate = (rating: ReviewRating) => {
    try {
      onAnswer(rating, exercise === 'relate' ? { kind: 'relate', connectionId: relate!.connection.id } : { kind: exercise });
    } catch {
      setSaveFailed(true);
    }
  };
  const attempt = (action: 'stop revising' | 'archive', change: () => void) => {
    try {
      change();
    } catch {
      setFailed(action);
    }
  };

  return (
    <>
      <ScrollView contentContainerStyle={styles.body}>
        <View
          testID="revision-card"
          style={[styles.card, isTablet && styles.tabletCard, width, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <View style={styles.cardTop}>
            <View style={[styles.chipRow, large && styles.wrapped]}>
              <Chip exercise={exercise} colors={colors} />
              {deck && <Text style={[styles.deck, { color: colors.secondary }]}>{deck}</Text>}
            </View>
            <View style={styles.topActions}>
              {revealed && (
                <>
                  <Pressable accessibilityRole="button" accessibilityLabel={editLabel} onPress={edit} style={styles.topAction}>
                    <PencilIcon color={colors.secondary} />
                  </Pressable>
                  {exercise !== 'flashcard' && (
                    <Pressable accessibilityRole="button" onPress={() => setRevealed(false)} style={styles.topAction}>
                      <Text {...barText} style={[styles.topActionText, { color: colors.secondary }]}>Hide</Text>
                    </Pressable>
                  )}
                </>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="More options"
                accessibilityState={{ expanded: menuOpen }}
                onPress={() => setMenuOpen((open) => !open)}
                style={styles.topAction}
              >
                <MoreIcon color={colors.secondary} />
              </Pressable>
            </View>
          </View>
          {menuOpen && (
            <View style={[styles.menu, { borderColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setMenuOpen(false);
                  onOpenNote();
                }}
                style={styles.menuItem}
              >
                <Text style={[styles.menuText, { color: colors.ink }]}>Open note</Text>
              </Pressable>
              {others.map((other) => (
                <Pressable key={other} accessibilityRole="button" onPress={() => show(other)} style={styles.menuItem}>
                  <Text style={[styles.menuText, { color: colors.ink }]}>{`Show as ${showAsNames[other]}`}</Text>
                </Pressable>
              ))}
              {revising && (
                <Pressable accessibilityRole="button" onPress={() => attempt('stop revising', onStopRevising)} style={styles.menuItem}>
                  <Text style={[styles.menuText, { color: colors.ink }]}>Stop revising</Text>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" onPress={() => attempt('archive', onArchive)} style={styles.menuItem}>
                <Text style={[styles.menuText, { color: colors.ink }]}>Archive</Text>
              </Pressable>
              {failed && (
                <Text accessibilityRole="alert" style={[styles.alert, styles.inMenu, { color: colors.ink, backgroundColor: colors.accentTint }]}>
                  {`Memory Lab couldn’t ${failed} this note. Try again.`}
                </Text>
              )}
            </View>
          )}

          {exercise === 'flashcard' && <FlashcardBody note={note} revealed={revealed} colors={colors} isTablet={isTablet} />}
          {exercise === 'cloze' && <ClozeBody note={note} revealed={revealed} colors={colors} />}
          {(exercise === 'recall' || exercise === 'explain') && (
            <NoteBody note={note} title={title} explain={exercise === 'explain'} revealed={revealed} colors={colors} />
          )}
          {exercise === 'relate' && relate && (
            <RelateBody note={note} title={title} relate={relate} revealed={revealed} colors={colors} isTablet={isTablet} />
          )}

          {exercise === 'relate' ? null : asNote(exercise) ? (
            exercises.length === 1 && (
              <Text style={[styles.footer, { color: colors.secondary }]}>This note has no cards yet.</Text>
            )
          ) : (
            // The title can be the answer.
            revealed && (
              <View style={[styles.source, { borderTopColor: colors.divider }]}>
                <Text style={[styles.footer, { color: colors.secondary }]}>
                  From note: <Text testID="note-title">{title}</Text>
                </Text>
              </View>
            )
          )}
        </View>
      </ScrollView>
      <View style={[styles.actions, width]}>
        {revealed && saveFailed && (
          <Text {...barText} accessibilityRole="alert" style={[styles.alert, { color: colors.ink, backgroundColor: colors.accentTint }]}>
            Memory Lab couldn’t save this review. Try again.
          </Text>
        )}
        {revealed ? (
          <Feedback note={note} settings={settings} colors={colors} onAnswer={rate} />
        ) : (
          <View style={styles.revealRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editLabel}
              onPress={edit}
              style={[styles.edit, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <PencilIcon color={colors.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setRevealed(true);
                setMenuOpen(false);
              }}
              style={[styles.reveal, styles.grow, { backgroundColor: colors.ink }]}
            >
              <Text {...barText} style={[styles.buttonText, { color: colors.background }]}>
                {revealLabels[exercise]}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );
}

const revealLabels: Record<ExerciseKind, string> = {
  flashcard: 'Show answer',
  cloze: 'Reveal answers',
  recall: 'Show note',
  explain: 'Show note',
  relate: 'Show answer',
};

function Chip({ exercise, colors }: { exercise: ExerciseKind; colors: Colors }) {
  const look = {
    flashcard: { label: 'Flashcard', background: colors.accentTint, color: colors.onAccentTint },
    cloze: { label: 'Cloze', background: colors.ink, color: colors.background },
    recall: { label: 'Note', background: colors.chip, color: colors.body },
    explain: { label: 'Explain', background: colors.chip, color: colors.body },
    relate: { label: 'Relate', background: colors.accent, color: colors.onAccent },
  }[exercise];
  return <Text {...barText} style={[styles.chip, { backgroundColor: look.background, color: look.color }]}>{look.label}</Text>;
}

function FlashcardBody({
  note,
  revealed,
  colors,
  isTablet,
}: {
  note: ContentDocument;
  revealed: boolean;
  colors: Colors;
  isTablet: boolean;
}) {
  // The web falls back to the note's own title and content for a missing side.
  const front: string = note.flashcard?.front || note.title || '';
  const back: string = note.flashcard?.back || note.content || '';
  const hint: string = note.flashcard?.hint || '';

  if (!revealed) {
    return (
      <View style={styles.centredBody}>
        <Markdown text={front} style={[styles.question, { color: colors.ink }]} />
        {hint ? <Markdown text={hint} style={[styles.helper, { color: colors.secondary }]} /> : null}
      </View>
    );
  }
  return (
    <View style={styles.answerBody}>
      <Markdown
        text={front}
        style={[styles.askedQuestion, isTablet && styles.tabletAskedQuestion, { color: colors.secondary }]}
      />
      <View style={[styles.divider, { backgroundColor: colors.divider }]} />
      <Markdown text={back} style={[styles.answer, isTablet && styles.tabletAnswer, { color: colors.ink }]} />
    </View>
  );
}

function blanksHint(count: number, revealed: boolean) {
  if (count === 0) return null;
  if (count === 1) return revealed ? 'Blank revealed.' : 'Recall the blank, then reveal.';
  if (count === 2) return revealed ? 'Both blanks revealed.' : 'Recall both blanks, then reveal.';
  return revealed ? `All ${count} blanks revealed.` : `Recall all ${count} blanks, then reveal.`;
}

function ClozeBody({ note, revealed, colors }: { note: ContentDocument; revealed: boolean; colors: Colors }) {
  const answers = clozeAnswers(note.cloze.text).map((answer) => fold(answer));
  const hint = blanksHint(answers.length, revealed);
  const title: string = note.cloze.title || '';
  const titleTells = answers.some((answer) => answer && fold(title).includes(answer));

  return (
    <View style={styles.centredBody}>
      {title && (revealed || !titleTells) ? (
        <Text style={[styles.clozeTitle, { color: colors.secondary }]}>{title}</Text>
      ) : null}
      <Cloze text={note.cloze.text} blanks={revealed ? 'answers' : 'numbered'} style={[styles.clozeText, { color: colors.ink }]} />
      {hint && <Text style={[styles.helper, { color: colors.secondary }]}>{hint}</Text>}
    </View>
  );
}

function NoteBody({
  note,
  title,
  explain,
  revealed,
  colors,
}: {
  note: ContentDocument;
  title: string;
  explain: boolean;
  revealed: boolean;
  colors: Colors;
}) {
  return (
    <View style={styles.noteBody}>
      <View style={styles.noteHeading}>
        <Text style={[styles.clozeTitle, { color: colors.secondary }]}>
          {explain ? 'Explain in your own words' : 'What do you remember about'}
        </Text>
        <Text testID="note-title" accessibilityRole="header" style={[styles.noteTitle, { color: colors.ink }]}>
          {title}
        </Text>
      </View>
      {revealed ? (
        <View style={[styles.noteContent, styles.noteHeading, { borderTopColor: colors.divider }]}>
          {explain && <Text style={[styles.clozeTitle, { color: colors.secondary }]}>Your note</Text>}
          <Markdown text={note.content || ''} style={[styles.noteText, { color: colors.body }]} />
        </View>
      ) : (
        <Text style={[styles.helper, { color: colors.secondary }]}>
          {explain
            ? 'Explain it in your own words, aloud or in your head, then show the note to compare.'
            : 'Say it out loud or in your head, then check the note.'}
        </Text>
      )}
    </View>
  );
}

// The card's own note is the answer, so its title stays hidden until the answer shows.
function RelateBody({
  note,
  title,
  relate,
  revealed,
  colors,
  isTablet,
}: {
  note: ContentDocument;
  title: string;
  relate: Relate;
  revealed: boolean;
  colors: Colors;
  isTablet: boolean;
}) {
  const { connection, neighbour } = relate;
  const cue = titleOf(neighbour);
  const question = relateQuestion(connection, note.id, cue);
  const reason = connection.reason?.trim();
  return (
    <View style={revealed ? styles.answerBody : styles.centredBody}>
      <View style={styles.noteHeading}>
        {!namesTitle(question, cue) && <Text style={[styles.clozeTitle, { color: colors.secondary }]}>{cue}</Text>}
        <Text
          style={
            revealed
              ? [styles.askedQuestion, isTablet && styles.tabletAskedQuestion, { color: colors.secondary }]
              : [styles.question, { color: colors.ink }]
          }
        >
          {question}
        </Text>
      </View>
      {revealed && (
        <View style={[styles.noteContent, styles.noteBody, { borderTopColor: colors.divider }]}>
          <View style={styles.noteHeading}>
            <Text style={[styles.clozeTitle, { color: colors.secondary }]}>Your note</Text>
            <Text testID="note-title" accessibilityRole="header" style={[styles.noteTitle, { color: colors.ink }]}>
              {title}
            </Text>
          </View>
          <Markdown text={note.content || ''} style={[styles.noteText, { color: colors.body }]} />
          {reason ? (
            <View style={styles.noteHeading}>
              <Text style={[styles.clozeTitle, { color: colors.secondary }]}>Why they connect</Text>
              <Text style={[styles.noteText, { color: colors.body }]}>{reason}</Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function Feedback({
  note,
  settings,
  colors,
  onAnswer,
}: {
  note: ContentDocument;
  settings: RevisionSettings;
  colors: Colors;
  onAnswer: (rating: ReviewRating) => void;
}) {
  const today = useToday();
  const gaps = ratingGaps(note.reviewData, settings, today);
  const offered = ratingsOffered(settings);
  const names = gapNames(Object.fromEntries(offered.map((rating) => [rating, gaps[rating]])));
  // A note out of revision stays out when rated, so it has no gap to show.
  const revising = isRevising(note);
  const button = (rating: ReviewRating) => {
    const again = `Again in ${names[rating]}`;
    const easy = rating === 'Easy';
    return (
      <Pressable
        key={rating}
        accessibilityRole="button"
        accessibilityLabel={revising ? `${rating}, ${again.toLowerCase()}` : rating}
        onPress={() => onAnswer(rating)}
        style={[
          styles.answerButton,
          styles.grow,
          easy
            ? { backgroundColor: colors.accent }
            : { backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.strongBorder },
        ]}
      >
        <Text {...barText} style={[styles.buttonText, { color: easy ? colors.onAccent : colors.ink }]}>{rating}</Text>
        {revising && (
          <Text {...barText} style={[styles.again, { color: easy ? colors.onAccentSecondary : colors.secondary }]}>{again}</Text>
        )}
      </Pressable>
    );
  };
  return (
    <View style={styles.feedback}>
      <Text {...barText} style={[styles.feedbackPrompt, { color: colors.secondary }]}>How well did you remember it?</Text>
      <View style={styles.answerRow}>{offered.map(button)}</View>
    </View>
  );
}

function SessionComplete({
  Forgot,
  Hard,
  Easy,
  forgotButton,
  startedAt,
}: Record<ReviewRating, number> & { forgotButton: boolean; startedAt: number }) {
  const colors = useColors();
  const isTablet = useIsTablet();
  const large = useLargeText();
  const endSession = useEndSession();
  const tick = useRefreshWhileOpen();
  const read = useCallback((db: Database, userId: string) => ({ tick, ...comingUp(db, userId), days: streak(db, userId) }), [tick]);
  const { due, tomorrow, days } = useContent(read);
  const reviewed = Forgot + Hard + Easy;
  const minutes = Math.max(1, Math.round((Date.now() - startedAt) / 60_000));
  const width = isTablet ? styles.tabletCompleteWidth : styles.phoneWidth;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={[styles.complete, isTablet && styles.centredColumn]}>
        <View style={styles.completeHeading}>
          <View style={[styles.completeMark, { backgroundColor: colors.accent }]}>
            <Svg width={40} height={40} viewBox="0 0 24 24" fill="none" stroke={colors.onAccent} strokeWidth={2.6}>
              <Path d="M5 12l5 5 9-10" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </View>
          <Text accessibilityRole="header" style={[styles.completeTitle, { color: colors.ink }]}>
            Session complete
          </Text>
          <Text style={[styles.helper, { color: colors.secondary }]}>
            {days > 0 ? `That’s your streak at ${plural(days, 'day')}.` : `You reviewed ${notes(reviewed)}.`}
          </Text>
          {due > 0 && (
            <Text style={[styles.helper, { color: colors.secondary }]}>
              {`${notes(due)} ${due === 1 ? 'is' : 'are'} still due.`}
            </Text>
          )}
        </View>

        <View style={[styles.stats, large && styles.stackedStats, width, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Stat label="Reviewed" value={String(reviewed)} colors={colors} />
          <Stat label="Time" value={`${minutes} min`} colors={colors} divided />
          <Stat label="Day streak" value={String(days)} colors={colors} divided />
        </View>

        <View style={[styles.breakdown, width, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View
            role="img"
            accessibilityLabel={`${Easy} easy, ${Hard} hard${forgotButton ? `, ${Forgot} forgot` : ''}`}
            style={styles.split}
          >
            <View style={{ flexGrow: Easy, backgroundColor: colors.accent }} />
            <View style={{ flexGrow: Hard, backgroundColor: colors.ink }} />
            {forgotButton && <View style={{ flexGrow: Forgot, backgroundColor: colors.danger }} />}
          </View>
          <View style={styles.legend}>
            <Legend label={`${Easy} Easy`} color={colors.accent} colors={colors} />
            <Legend label={`${Hard} Hard`} color={colors.ink} colors={colors} />
            {forgotButton && <Legend label={`${Forgot} Forgot`} color={colors.danger} colors={colors} />}
          </View>
          {tomorrow > 0 && (
            <Text style={[styles.nextUp, { color: colors.body, borderTopColor: colors.divider }]}>
              Next up: <Text style={{ fontFamily: fonts.bodyBold }}>{`${notes(tomorrow)} tomorrow`}</Text>.
            </Text>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={endSession}
          style={[styles.reveal, width, { backgroundColor: colors.ink }]}
        >
          <Text style={[styles.buttonText, { color: colors.background }]}>Done</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value, colors, divided }: { label: string; value: string; colors: Colors; divided?: boolean }) {
  const large = useLargeText();
  return (
    <View accessibilityLabel={label} style={[styles.stat, !large && [styles.grow, divided && { borderLeftWidth: 1, borderLeftColor: colors.divider }]]}>
      <Text style={[styles.statValue, { color: colors.ink }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.secondary }]}>{label}</Text>
    </View>
  );
}

function Legend({ label, color, colors }: { label: string; color: string; colors: Colors }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, { backgroundColor: color }]} />
      <Text style={[styles.legendText, { color: colors.ink }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 20,
  },
  grow: {
    flex: 1,
  },
  session: {
    flex: 1,
    paddingHorizontal: 20,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 12,
  },
  endButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endPill: {
    minHeight: 44,
    paddingVertical: 4,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  endPillText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
  },
  progress: {
    flex: 1,
    gap: 6,
  },
  progressLabels: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  progressText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  tabletTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
  },
  fill: {
    height: '100%',
    borderRadius: 3,
  },
  body: {
    flexGrow: 1,
    paddingTop: 18,
    paddingBottom: 8,
  },
  actions: {
    gap: 10,
    paddingTop: 10,
    paddingBottom: 24,
  },
  phoneWidth: {
    alignSelf: 'stretch',
  },
  tabletWidth: {
    alignSelf: 'center',
    width: 680,
  },
  tabletCompleteWidth: {
    alignSelf: 'center',
    width: 520,
  },
  card: {
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 28,
    padding: 24,
    gap: 18,
  },
  tabletCard: {
    borderRadius: 32,
    paddingVertical: 36,
    paddingHorizontal: 40,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  wrapped: {
    flexWrap: 'wrap',
  },
  chip: {
    fontFamily: fonts.bodyBold,
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    overflow: 'hidden',
  },
  deck: {
    fontFamily: fonts.body,
    fontSize: 13,
    flexShrink: 1,
  },
  topActions: {
    flexDirection: 'row',
    marginRight: -10,
  },
  topAction: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topActionText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  menu: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  menuItem: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  menuText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  centredBody: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: 14,
  },
  question: {
    fontFamily: fonts.heading,
    fontSize: 26,
    lineHeight: 34,
    letterSpacing: -0.4,
  },
  helper: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  answerBody: {
    flexGrow: 1,
    gap: 18,
  },
  askedQuestion: {
    fontFamily: fonts.heading,
    fontSize: 18,
    lineHeight: 25,
  },
  tabletAskedQuestion: {
    fontSize: 22,
    lineHeight: 30,
  },
  divider: {
    height: 1,
  },
  answer: {
    fontFamily: fonts.heading,
    fontSize: 24,
    lineHeight: 32,
    letterSpacing: -0.3,
  },
  tabletAnswer: {
    fontSize: 32,
    lineHeight: 40,
  },
  clozeTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  clozeText: {
    fontFamily: fonts.heading,
    fontSize: 23,
    lineHeight: 40,
    letterSpacing: -0.3,
  },
  noteBody: {
    flexGrow: 1,
    gap: 16,
  },
  noteHeading: {
    gap: 6,
  },
  noteTitle: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  noteContent: {
    borderTopWidth: 1,
    paddingTop: 16,
  },
  noteText: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 25,
  },
  source: {
    borderTopWidth: 1,
    paddingTop: 14,
  },
  footer: {
    fontFamily: fonts.body,
    fontSize: 13,
  },
  revealRow: {
    flexDirection: 'row',
    gap: 10,
  },
  edit: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reveal: {
    minHeight: 56,
    paddingVertical: 8,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    textAlign: 'center',
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  feedback: {
    gap: 10,
  },
  alert: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
  inMenu: {
    marginHorizontal: 8,
    marginBottom: 8,
  },
  feedbackPrompt: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    textAlign: 'center',
  },
  answerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  answerButton: {
    minHeight: 64,
    paddingVertical: 8,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  again: {
    textAlign: 'center',
    fontFamily: fonts.body,
    fontSize: 12,
  },
  complete: {
    flexGrow: 1,
    gap: 24,
    paddingTop: 60,
    paddingBottom: 24,
  },
  centredColumn: {
    alignItems: 'center',
  },
  completeHeading: {
    alignItems: 'center',
    gap: 14,
  },
  completeMark: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completeTitle: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  stats: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 20,
    paddingVertical: 14,
  },
  stackedStats: {
    flexDirection: 'column',
    gap: 12,
  },
  stat: {
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontFamily: fonts.display,
    fontSize: 24,
  },
  statLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  breakdown: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },
  split: {
    flexDirection: 'row',
    height: 14,
    borderRadius: 7,
    overflow: 'hidden',
    gap: 3,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendSwatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendText: {
    fontFamily: fonts.body,
    fontSize: 14,
  },
  nextUp: {
    borderTopWidth: 1,
    paddingTop: 12,
    fontFamily: fonts.body,
    fontSize: 14,
  },
});
