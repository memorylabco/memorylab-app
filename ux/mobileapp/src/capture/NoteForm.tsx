import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useIsFocused, useRouter } from 'expo-router';

import { useAiFetch } from '@/ai/useAi';
import { readingColumn } from '@/components/column';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CloseIcon, TrashIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { barText, stacked, useLargeText } from '@/components/largeText';
import { Notices } from '@/components/Notices';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useAndroidBack } from '@/components/useAndroidBack';
import { deviceName } from '@/deviceName';
import { NoteEditor, shortestText, type NoteEditorHandle, type NoteFormat } from '@/editor/NoteEditor';
import { fileNewNote, linkedNotes, nothingSettled, type NewNoteFiling, type NoteRef, type NoteText } from '@memorylab/core';
import { explainPassage } from '@memorylab/agent/explain';
import { aiMode, fileLeftNote, removedTags, type NoteFields } from '@memorylab/storage';
import { linkTarget } from '@/notes/linkTarget';
import { ReportButton, ReportDialog, type Reported } from '@/report/Report';
import { appDatabase } from '@/storage/appDatabase';
import { useContent, useUserId, useWrite } from '@/storage/useContent';
import { studyAiAsking } from '@/studyAi/askedInApp';
import { useShownOnScreen } from '@/studyAi/onScreen';
import { fonts, useColors } from '@/theme';
import { useWritingLeft } from '@/writing/useKeptWriting';
import { useUnsavedWriting } from '@/writing/useUnsavedWriting';
import { AskAiPanel, RewriteUndo, useAskAi } from './AskAiPanel';
import { CardEditor } from './CardEditor';
import { DraftedCard } from './DraftedCard';
import { draftForNote } from './draftForNote';
import { suggestForCapture, type CaptureSuggestion } from './captureSuggest';
import {
  canSave,
  cardChanged,
  cardsNow,
  changedFields,
  clozeAsShown,
  draftChanged,
  draftedIn,
  hasWriting,
  cardWritingFor,
  kindsChanged,
  noteFields,
  withTag,
  type CardKind,
  type CardWriting,
  type NoteDraft,
} from './draft';
import { ontoNoteNow, type FormWriting } from './formWriting';
import { LeftUnsaved } from './LeftUnsaved';
import { LinkPicker, useTypedLink } from './LinkPicker';
import { NoteToolbar } from './NoteToolbar';
import { DictationBar, LinkPaths, PillButton } from './parts';
import { useAiGate, useAskOnPause, type Left } from './useAskOnPause';
import { TitleField } from './TitleField';
import { useCardDictation } from './useDictation';
import { useCaretInView } from './useCaretInView';
import { useLinkSuggestions } from './useLinkSuggestions';

// A deck's name shares its line with a swatch and an arrow, so it grows less than other text.
const deckText = { maxFontSizeMultiplier: 2.5 };

export type DeckOption = { id: string; title: string; color?: string };

/** What a banner can read of the form. */
export type NoteFormState = {
  /** Whether the form holds changes to the note it opened with, a card or dictation still being written included. */
  edited: boolean;
  /** The note's fields as written in the form, or none while it can't be saved. */
  fields(): Promise<NoteFields | undefined>;
  /** Tells the form the fields it last gave were saved, so changes count from them. */
  saved(): void;
  /** Stops dictation, or a start still on its way, as another screen opens over the form. */
  stopDictation(): void;
};

type Opened = Pick<FormWriting, 'saved' | 'draft' | 'card' | 'clashes' | 'cardClashes'>;

/** Puts what a form left onto its note as that is now, or a new note back as it was, whatever deck this one opened in. */
function restored(left: FormWriting, note: NoteDraft, decks: DeckOption[], isNew: boolean): Opened {
  const otherDeck = isNew ? null : note.deckId;
  const onto = isNew ? left : ontoNoteNow(left, note);
  const { draft } = onto;
  const gone = draft.deckId !== null && !decks.some((deck) => deck.id === draft.deckId);
  return gone ? { ...onto, draft: { ...draft, deckId: otherDeck } } : onto;
}

export type NoteFormHandle = {
  /** Does what Android's back button does in the form: leaves a card being written, or else closes the form. */
  back(): void;
};

type Props = {
  ref?: Ref<NoteFormHandle>;
  heading: string;
  /** Where its writing is kept on the phone until it is saved or discarded. */
  place: string;
  /** What closing it without saving discards: a new note, once it has text or a card, or changes to one. */
  discards: 'note' | 'changes';
  /** Whether the form is in a Modal over its screen, rather than a screen of its own. */
  inModal?: boolean;
  /** The note's id, once it has one. */
  noteId?: string;
  /** Whether that note isn't saved yet, though closing discards only changes, as to what it was made from. */
  isNew?: boolean;
  /** Called once Autopilot has filed a note already saved, with its new deck, if any, and the tags added, though the form has closed. */
  onFiled?(filed: NewNoteFiling['apply']): void;
  initial: NoteDraft;
  decks: DeckOption[];
  /** The user's tags, offered as they type one. */
  knownTags: string[];
  onSave(fields: NoteFields): void | Promise<void>;
  onClose(): void;
  /** Shown above the deck, such as an offer to merge the note into another. */
  banner?: (form: NoteFormState) => ReactNode;
  /** Keeps Save disabled, as for a note deleted while it was open. */
  saveDisabled?: boolean;
  /** Shown below the cards, such as an existing note's archive and delete. */
  footer?: ReactNode;
  /** Files a new note in a deck and tags it as the AI suggests while online, asking first under Copilot, suggests links, and says when AI is off. */
  suggestions?: boolean;
  /** Leaves links to other notes as text, as where the form covers the screen a note would open on. */
  linksAsText?: boolean;
};

const LONGEST_READ = 2000;

/** The note form capture opens, and an opened note is edited in. */
export function NoteForm({
  ref,
  heading,
  place,
  discards,
  inModal = false,
  noteId,
  isNew = false,
  onFiled,
  initial,
  decks,
  knownTags,
  onSave,
  onClose,
  banner,
  saveDisabled = false,
  footer,
  suggestions = false,
  linksAsText = false,
}: Props) {
  const colors = useColors();
  const large = useLargeText();
  const aiFetch = useAiFetch();
  const write = useWrite();
  const router = useRouter();
  const userId = useUserId();
  const editor = useRef<NoteEditorHandle>(null);
  const [formats, setFormats] = useState<NoteFormat[]>([]);
  const view = useCaretInView();
  const link = useTypedLink(editor);
  const askAi = useAskAi(editor);
  const aboveKeyboard = useKeyboardLift();
  const left = useWritingLeft<FormWriting>(place);
  const [opened] = useState(() => ({
    note: initial,
    ...(left
      ? restored(left, initial, decks, discards === 'note')
      : { saved: initial, draft: initial, card: null, clashes: [], cardClashes: [] }),
  }));
  const [draft, setDraft] = useState(opened.draft);
  // What the form last saved or opened with: a note synced while open changes `initial`, not what the form holds.
  const [saved, setSaved] = useState(opened.saved);
  const given = useRef<NoteDraft | null>(null);
  const gate = useAiGate(suggestions, left?.wasOffline);
  // A note made with only a title is given a card once its text is first saved.
  const begun = discards === 'changes' && noteId !== undefined && !isNew && opened.saved.content.trim() === '';
  const drafting = useAiGate(suggestions || begun, left?.wasOffline);
  const links = useLinkSuggestions(suggestions && gate.allowed, draft.title, draft.content);
  const linked = linkedNotes(draft.content);
  const unlinked = (gate.off ? [] : links).filter((note) => !linked.some((link) => link.id === note.id));
  const [pickingDeck, setPickingDeck] = useState(false);
  const [deckChosen, setDeckChosen] = useState(left?.deckChosen ?? false);
  const [settled, setSettled] = useState(left?.settled ?? nothingSettled);
  const mode = useContent(aiMode);
  const removed = useContent(removedTags);
  const [typingTag, setTypingTag] = useState<string | null>(null);
  const [card, setCard] = useState<CardKind | null>(opened.card?.kind ?? null);
  const [cardWriting, setCardWriting] = useState<CardWriting | null>(opened.card);
  // Each opening of the card editor, which starts afresh when one card added leads on to the other.
  const [cardOpened, setCardOpened] = useState(0);
  const [cardClashes, setCardClashes] = useState(opened.cardClashes);
  // Whether the card editor holds what it was left with, until it closes.
  const [cardLeft, setCardLeft] = useState(opened.card !== null);
  const [leavingCard, setLeavingCard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [deadLink, setDeadLink] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Reported | null>(null);

  // Whether the editor holds dictated words it hasn't told the form of.
  const untold = useRef(false);
  const { dictation, onDictationTarget } = useCardDictation((text) => {
    untold.current = true;
    editor.current?.insertDictation(text);
  });
  const [taken, setTaken] = useState<{ kept(): void } | null>(null);

  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  useShownOnScreen(noteId, async () => {
    await dictation.finish();
    const tooLong = new Promise<undefined>((resolve) => setTimeout(resolve, LONGEST_READ));
    // The editor tells the form of its text a moment after it changes.
    const content = await Promise.race([editor.current?.getMarkdown(), tooLong]);
    // The form can open again right after this, with only what is kept on the phone.
    if (untold.current && content !== undefined) {
      update({ content });
      await Promise.race([new Promise<void>((kept) => setTaken({ kept })), tooLong]);
    }
    return { title: latestDraft.current.title, content: content ?? latestDraft.current.content };
  });

  const changed = draftChanged(draft, saved);
  const cardWritten = cardWriting !== null && cardChanged(cardWriting, draft);
  const alsoWritten = cardWritten || dictation.heard.trim() !== '';
  const written = (discards === 'note' ? hasWriting(draft) : changed) || alsoWritten;
  const writing: FormWriting = {
    ...(discards === 'note' && { newNoteId: noteId }),
    opened: opened.note,
    saved,
    draft,
    card: cardWritten ? cardWriting : null,
    deckChosen,
    settled,
    wasOffline: drafting.wasOffline,
    clashes: opened.clashes,
    cardClashes,
  };
  const editsNote = discards === 'changes' && noteId !== undefined && !isNew;
  const changedElsewhere = changedFields(draft, saved).some((field) => opened.clashes.includes(field));
  const unsaved = useUnsavedWriting(place, written ? writing : null, {
    discards,
    inModal,
    onAsk: () => {
      if (inModal) {
        // The keyboard would cover a question that has no Modal of its own.
        editor.current?.blur();
        Keyboard.dismiss();
      }
      // Stopping settles the words heard so far into the note.
      if (dictation.listening) dictation.stop();
    },
  });
  // After the effect that keeps the writing.
  useEffect(() => taken?.kept(), [taken]);
  const close = () => unsaved.close(onClose);
  const closeCard = () => {
    setCard(null);
    setCardWriting(null);
    setCardClashes([]);
    setCardLeft(false);
    setLeavingCard(false);
  };
  const backFromCard = () => {
    if (leavingCard) return setLeavingCard(false);
    if (dictation.listening) return dictation.stop();
    // A start still on its way would listen for the note.
    dictation.stop();
    if (!cardWritten) return closeCard();
    Keyboard.dismiss();
    setLeavingCard(true);
  };
  const inCard = card !== null && !unsaved.question;
  useImperativeHandle(ref, () => ({ back: inCard ? backFromCard : close }));
  const focused = useIsFocused();
  useAndroidBack(inCard && focused ? backFromCard : undefined);
  const unsavedKinds = cardWriting ? kindsChanged(cardWriting, draft) : [];
  const stored = JSON.stringify([initial.flashcard, initial.cloze, initial.drafted]);
  useEffect(() => {
    const cards = editsNote && cardsNow(draft, saved, initial, card !== null);
    if (!cards) return;
    setDraft((current) => ({ ...current, ...cards }));
    const { flashcard, cloze, drafted } = initial;
    setSaved((note) => ({ ...note, flashcard, cloze, drafted }));
  }, [stored, card === null]);
  const question =
    unsaved.question ||
    (leavingCard && (
      <ConfirmDialog
        icon={<TrashIcon color={colors.danger} size={24} />}
        {...cardQuestion(unsavedKinds, unsavedKinds.some((kind) => draft[kind]))}
        confirm="Discard"
        cancel="Keep editing"
        inModal={inModal}
        onConfirm={closeCard}
        onCancel={() => setLeavingCard(false)}
      />
    ));
  /** Adds or removes a card, then goes on to the other kind if that is half-written, or closes the card editor. */
  const finishCard = (kind: CardKind, cards: Pick<NoteDraft, CardKind>) => {
    update(cards);
    const other = kind === 'flashcard' ? 'cloze' : 'flashcard';
    if (!cardWriting || !kindsChanged(cardWriting, draft).includes(other)) return closeCard();
    setCard(other);
    setCardWriting(cardWritingFor(other, { ...draft, ...cards, [other]: cardWriting[other] }));
    setCardClashes((kinds) => kinds.filter((clash) => clash !== kind));
    setCardOpened((count) => count + 1);
  };

  const update = (changes: Partial<NoteDraft>) => setDraft((current) => ({ ...current, ...changes }));
  const deck = decks.find((option) => option.id === draft.deckId);
  const chooseDeck = (deckId: string | null) => {
    update({ deckId });
    setDeckChosen(true);
  };

  const suggest = (note: NoteText, signal: AbortSignal) =>
    suggestForCapture(aiFetch, { noteId, ...note, decks, tags: knownTags, suggestNewTags: true }, signal);
  const { answer: suggested, current, leave } = useAskOnPause(suggestions && gate.allowed, draft.title, draft.content, suggest);
  const fileSaved = async (id: string, { note, reply }: Left<CaptureSuggestion>) => {
    const suggestion = await (reply ?? suggest(note, new AbortController().signal));
    const filed = write((db, userId) => fileLeftNote(db, userId, id, note, suggestion, { deckChosen, settled }));
    onFiled?.(filed);
  };
  const filing = suggested && !gate.off
    ? fileNewNote({
        mode,
        suggested: {
          deckId: decks.some((option) => option.id === suggested.deckId) ? suggested.deckId : null,
          tags: suggested.tags,
          newTags: suggested.newTags,
        },
        note: draft,
        deckChosen,
        settled,
        knownTags,
        removedTags: removed,
      })
    : undefined;
  const askedDeck = decks.find((option) => option.id === filing?.ask.deckId);
  const settle = (filed: NewNoteFiling['apply']) =>
    setSettled((current) => ({
      deckIds: filed.deckId === undefined ? current.deckIds : [...current.deckIds, filed.deckId],
      tags: [...current.tags, ...filed.tags],
      newTags: filing?.newTags ?? current.newTags,
    }));
  const file = (filed: NewNoteFiling['apply']) => {
    setDraft((current) => filedAs(current, filed));
    settle(filed);
  };
  // Autopilot files a reply as it arrives, and again whenever Autopilot is chosen or the note is put back as it was for.
  useEffect(() => {
    if (!current || !filing || (filing.apply.deckId === undefined && filing.apply.tags.length === 0)) return;
    file(filing.apply);
    // What Autopilot files isn't a change the person made, to be asked about.
    setSaved((note) => filedAs(note, filing.apply));
  }, [suggested, mode, current]);
  const fromAi = new Set([...settled.newTags, ...(filing?.newTags ?? [])]);
  const newTags = [...draft.tags, ...(filing?.ask.tags ?? [])].filter((tag) => fromAi.has(tag));
  const addTag = (tag: string) => {
    update({ tags: withTag(draft.tags, tag) });
    setTypingTag(null);
  };
  const tagChoices =
    typingTag === null
      ? []
      : knownTags.filter((tag) => !draft.tags.includes(tag) && tag.toLowerCase().includes(typingTag.trim().toLowerCase()));

  const save = async () => {
    if (!editor.current || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const content = await editor.current.getMarkdown();
      const ready = { ...draft, content };
      if (canSave(ready)) {
        const toFile = mode === 'autopilot' ? leave({ title: ready.title, content: ready.content }) : undefined;
        unsaved.finish();
        await onSave(noteFields(ready));
        // Nobody is there to tell when it fails, and the note stays as saved.
        if (toFile && noteId) void fileSaved(noteId, toFile).catch(() => {});
        if (noteId && drafting.allowed) {
          void draftForNote(auth.authorizedFetch, write, userId, noteId, { title: ready.title, content: ready.content.trim() });
        }
        return;
      }
    } catch {
      setSaveFailed(true);
    }
    unsaved.resume();
    setSaving(false);
  };

  const openLink = (link: NoteRef) => {
    if (link.id === noteId) return;
    const target = linkTarget(appDatabase(), userId, link.id);
    if (typeof target === 'string') {
      setDeadLink(`“${link.title}” ${target === 'archived' ? 'is archived.' : `was deleted, or isn’t on this ${deviceName()} yet.`}`);
      return;
    }
    setDeadLink(null);
    // Dictation still starting has to be stopped too, or it would write in this note from the one opened.
    dictation.stop();
    editor.current?.blur();
    router.push({ pathname: '/note/[id]', params: { id: target.id } });
  };

  const explaining = useRef(false);
  const explain = async () => {
    if (explaining.current) return;
    explaining.current = true;
    const quote = await editor.current?.selectedText().catch(() => '');
    explaining.current = false;
    if (!quote) return;
    dictation.stop();
    editor.current?.blur();
    Keyboard.dismiss();
    const source = draft.title.trim() || 'Untitled note';
    router.push(studyAiAsking(explainPassage({ quote, source }), noteId ? { contentType: 'note', id: noteId } : undefined));
  };

  const drafted = editsNote ? draftedIn(draft) : undefined;
  const missing = (['flashcard', 'cloze'] as const).filter((kind) => !draft[kind]);
  const cardKinds = (['flashcard', 'cloze'] as const).filter(
    (kind) =>
      kind === card ||
      (card !== null && !draft[card] && !draft[kind]) ||
      // One left half-written stays within reach, though another device has added that kind since.
      (cardWriting !== null && kindsChanged(cardWriting, draft).includes(kind)),
  );
  const form: NoteFormState = {
    edited: changed || alsoWritten || dictation.listening,
    fields: async () => {
      if (!editor.current || dictation.listening) return undefined;
      given.current = { ...draft, content: await editor.current.getMarkdown() };
      return canSave(given.current) ? noteFields(given.current) : undefined;
    },
    saved: () => {
      if (given.current) setSaved(given.current);
    },
    stopDictation: dictation.stop,
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} onLayout={aboveKeyboard.onContainerLayout}>
      <View
        style={[styles.screen, { paddingBottom: aboveKeyboard.lift }]}
        onLayout={aboveKeyboard.onLayout}
        accessibilityElementsHidden={!!question}
        importantForAccessibility={question ? 'no-hide-descendants' : 'auto'}
      >
        <View
          style={styles.screen}
          accessibilityElementsHidden={card !== null}
          importantForAccessibility={card !== null ? 'no-hide-descendants' : 'auto'}
        >
          <View style={[styles.header, { borderColor: colors.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={close}
              style={[styles.close, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <CloseIcon color={colors.ink} />
            </Pressable>
            <Text {...barText} accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
              {heading}
            </Text>
            <PillButton {...barText} label="Save" disabled={saveDisabled || !canSave(draft) || dictation.listening || saving} onPress={save} />
          </View>
          {gate.offline && (
            <Notices>
              <View style={{ backgroundColor: colors.chip }}>
                <View accessibilityRole="alert" style={styles.offline}>
                  <OfflineIcon color={colors.ink} />
                  <Text {...barText} style={[styles.offlineText, { color: colors.ink }]}>
                    <Text style={styles.offlineLead}>Offline.</Text> AI suggestions are off. Your note saves on this {deviceName()} and
                    syncs when you’re back online.
                  </Text>
                </View>
              </View>
            </Notices>
          )}

          <ScrollView
            testID="note-form"
            {...view.form}
            style={styles.screen}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            // Android's drag dismissal blurs only React Native's text fields, not the editor's web view.
            onScrollBeginDrag={() => editor.current?.blur()}
          >
            {saveFailed && (
              <Text accessibilityRole="alert" style={[styles.saveFailed, { color: colors.ink, backgroundColor: colors.accentTint }]}>
                Memory Lab couldn’t save this note. Try again.
              </Text>
            )}
            {(changedElsewhere || (editsNote && left && written && !saveDisabled)) && <LeftUnsaved changedElsewhere={changedElsewhere} />}
            {banner?.(form)}
            <View style={styles.deckRow}>
              <Text style={[styles.label, styles.deckLabel, { color: colors.secondary }]}>Deck</Text>
              <PillButton
                variant="outline"
                accessibilityLabel={`Deck: ${deck?.title ?? 'Ungrouped'}`}
                onPress={() => setPickingDeck((open) => !open)}
              >
                <View style={[styles.swatch, { backgroundColor: deck?.color ?? colors.border }]} />
                <Text {...deckText} style={[styles.chipText, { color: colors.ink }]}>
                  {deck?.title ?? 'Ungrouped'}
                </Text>
                <Chevron color={colors.ink} />
              </PillButton>
            </View>
            {askedDeck && (
              <AskToFile
                question={`Add to ${askedDeck.title}?`}
                addLabel={`Add to ${askedDeck.title}`}
                declineLabel={`Not now, ${askedDeck.title} deck`}
                onAdd={() => file({ deckId: askedDeck.id, tags: [] })}
                onDecline={() => settle({ deckId: askedDeck.id, tags: [] })}
              />
            )}
            {pickingDeck && (
              <View style={[styles.deckList, { borderColor: colors.border, backgroundColor: colors.card }]}>
                {[{ id: null, title: 'Ungrouped', color: undefined }, ...decks].map((option) => (
                  <Pressable
                    key={option.id ?? 'ungrouped'}
                    accessibilityRole="button"
                    accessibilityLabel={option.title}
                    accessibilityState={{ selected: option.id === draft.deckId }}
                    onPress={() => {
                      chooseDeck(option.id);
                      setPickingDeck(false);
                    }}
                    style={styles.deckOption}
                  >
                    <View style={[styles.swatch, { backgroundColor: option.color ?? colors.border }]} />
                    <Text {...deckText} style={[styles.chipText, { color: colors.ink }]}>
                      {option.title}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            <TitleField value={draft.title} onChangeText={(title) => update({ title })} onNext={() => editor.current?.focus()} />

            <View testID="note-text" onLayout={view.onEditorLayout} style={styles.editor}>
              <NoteEditor
                ref={editor}
                markdown={opened.draft.content}
                onChange={(content) => {
                  untold.current = false;
                  update({ content });
                }}
                onFormats={setFormats}
                onCaret={view.onCaret}
                onTypedLink={link.onTypedLink}
                onRewriteState={askAi.onRewriteState}
                onOpenLink={linksAsText ? undefined : ({ noteId: id, title }) => openLink({ id, title })}
              />
            </View>

            <View style={[styles.section, { borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.secondary }]}>Tags</Text>
              <View style={styles.chips}>
                {draft.tags.map((tag) => (
                  <View key={tag} style={[styles.tag, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.chipText, { color: colors.ink }]}>#{tag}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove tag ${tag}`}
                      onPress={() => {
                        update({ tags: draft.tags.filter((kept) => kept !== tag) });
                        settle({ tags: [tag] });
                      }}
                      style={styles.removeTag}
                    >
                      <Text {...barText} style={[styles.chipText, { color: colors.secondary }]}>
                        ×
                      </Text>
                    </Pressable>
                  </View>
                ))}
                {typingTag === null && <PillButton label="Add tag" variant="outline" onPress={() => setTypingTag('')} />}
              </View>
              {filing?.ask.tags.map((tag) => (
                <AskToFile
                  key={tag}
                  question={knownTags.includes(tag) ? `Tag it #${tag}?` : `Tag it #${tag}, a new tag?`}
                  addLabel={`Add #${tag}`}
                  declineLabel={`Not now, #${tag}`}
                  onAdd={() => file({ tags: [tag] })}
                  onDecline={() => settle({ tags: [tag] })}
                />
              ))}
              {newTags.length > 0 && (
                <ReportButton
                  label="Report new tags"
                  onPress={() => {
                    dictation.stop();
                    setReporting({ kind: 'newTags', text: newTags.map((tag) => `#${tag}`).join(', ') });
                  }}
                />
              )}
              {typingTag !== null && (
                <>
                  <TextField
                    accessibilityLabel="New tag"
                    placeholder="Tag"
                    placeholderTextColor={colors.secondary}
                    autoFocus
                    autoCapitalize="none"
                    value={typingTag}
                    onChangeText={setTypingTag}
                    onSubmitEditing={() => addTag(typingTag)}
                    style={[styles.tagInput, { color: colors.ink, borderColor: colors.border, backgroundColor: colors.card }]}
                  />
                  <View style={styles.chips}>
                    {tagChoices.map((tag) => (
                      <PillButton
                        key={tag}
                        label={`+ #${tag}`}
                        accessibilityLabel={`Add tag ${tag}`}
                        variant="suggestion"
                        onPress={() => addTag(tag)}
                      />
                    ))}
                  </View>
                </>
              )}
            </View>

            {suggestions && (linked.length > 0 || unlinked.length > 0) && (
              <View style={styles.links}>
                <Text style={[styles.label, { color: colors.secondary }]}>Linked notes</Text>
                <View style={styles.chips}>
                  {linked.map((note) => (
                    <Pressable
                      key={note.id}
                      accessibilityRole={linksAsText ? undefined : 'link'}
                      disabled={linksAsText}
                      accessibilityLabel={`Linked to ${note.title}`}
                      onPress={() => openLink(note)}
                      style={[styles.linked, { backgroundColor: colors.chip }]}
                    >
                      <LinkIcon color={colors.ink} />
                      <Text style={[styles.chipText, { color: colors.ink }]}>{note.title}</Text>
                    </Pressable>
                  ))}
                  {unlinked.map((note) => (
                    <PillButton
                      key={note.id}
                      label={`+ ${note.title}`}
                      accessibilityLabel={`Link ${note.title}`}
                      variant="suggestion"
                      onPress={() => editor.current?.insertNoteLink(note.id, note.title)}
                    />
                  ))}
                </View>
                {unlinked.length > 0 && (
                  <Text style={[styles.hint, { color: colors.secondary }]}>Dashed items are suggestions. Tap to add.</Text>
                )}
              </View>
            )}

            <View style={[styles.section, { borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.secondary }]}>
                Cards · {Number(!!draft.flashcard) + Number(!!draft.cloze)}
              </Text>
              {draft.flashcard && !drafted?.flashcard && (
                <CardRow kind="Flashcard" text={draft.flashcard.front} onPress={() => setCard('flashcard')} />
              )}
              {draft.cloze && !drafted?.cloze && (
                <CardRow kind="Cloze" text={clozeAsShown(draft.cloze.text)} onPress={() => setCard('cloze')} />
              )}
              {drafted && noteId && (
                <DraftedCard
                  noteId={noteId}
                  note={draft}
                  card={drafted}
                  otherTaken={!!(drafted.flashcard ? draft.cloze : draft.flashcard)}
                  onEdit={() => setCard(drafted.flashcard ? 'flashcard' : 'cloze')}
                  onReport={(text) => {
                    dictation.stop();
                    setReporting({ kind: 'card', text });
                  }}
                />
              )}
              <View style={styles.chips}>
                {missing.map((kind) => (
                  <PillButton
                    key={kind}
                    label={kind === 'flashcard' ? '+ Flashcard' : '+ Cloze'}
                    accessibilityLabel={kind === 'flashcard' ? 'Add flashcard' : 'Add cloze'}
                    variant="outline"
                    onPress={() => setCard(kind)}
                    style={[styles.addCard, large && styles.wholeRow]}
                  />
                ))}
              </View>
            </View>
            {footer}
          </ScrollView>

          {deadLink && (
            <View style={readingColumn}>
              <View style={[styles.deadLink, { backgroundColor: colors.accentTint }]}>
                <Text accessibilityRole="alert" style={[styles.deadLinkText, { color: colors.onAccentTint }]}>
                  {deadLink}
                </Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={12} onPress={() => setDeadLink(null)}>
                  <CloseIcon color={colors.onAccentTint} size={18} />
                </Pressable>
              </View>
            </View>
          )}
          <DictationBar dictation={card === null ? dictation : { ...dictation, problem: null, listening: false }} />
          {askAi.asked ? (
            <AskAiPanel key={askAi.asked.key} ask={askAi} editor={editor} note={draft} beforeReport={dictation.stop} />
          ) : (
            // A note written while offline is never sent to the AI for suggestions.
            <LinkPicker link={link} editor={editor} noteId={noteId} note={draft} related={!gate.wasOffline} />
          )}
          <RewriteUndo ask={askAi} editor={editor} />
          <NoteToolbar
            editor={editor}
            formats={formats}
            onLinkNote={link.start}
            askAi={askAi}
            // Study AI would open under a Modal.
            onExplain={inModal ? undefined : () => void explain()}
            dictation={dictation}
          />
        </View>

        {card !== null && (
          <View
            // An absolutely placed view covers its parent's padding too.
            style={[StyleSheet.absoluteFill, { bottom: aboveKeyboard.lift }]}
          >
            <CardEditor
              key={cardOpened}
              kind={card}
              kinds={cardKinds}
              flashcard={draft.flashcard}
              cloze={draft.cloze}
              left={cardWriting}
              clashes={cardClashes}
              unsaved={editsNote && cardLeft && cardWritten}
              dictation={dictation}
              onDictationTarget={onDictationTarget}
              onWriting={setCardWriting}
              onAdd={(added) => finishCard('flashcard' in added ? 'flashcard' : 'cloze', added)}
              onDiscard={closeCard}
              onRemove={(kind) => finishCard(kind, { [kind]: undefined })}
            />
          </View>
        )}
      </View>

      {reporting && <ReportDialog reported={reporting} onClose={() => setReporting(null)} />}
      {question}
    </SafeAreaView>
  );
}

/** Asks about the cards whose writing would be lost, which can be on the tab that isn't showing. */
function cardQuestion(kinds: CardKind[], edited: boolean) {
  const both = kinds.length > 1;
  const cards = both ? 'both cards' : kinds[0] === 'cloze' ? 'this cloze card' : 'this flashcard';
  if (edited) return { title: `Discard your changes to ${cards}?`, message: 'They haven’t been saved, so what you’ve changed will be lost.' };
  return {
    title: `Discard ${cards}?`,
    message: `${both ? 'They haven’t' : 'It hasn’t'} been added to the note, so what you’ve written will be lost.`,
  };
}

const filedAs = (draft: NoteDraft, filed: NewNoteFiling['apply']): NoteDraft => ({
  ...draft,
  ...(filed.deckId !== undefined && { deckId: filed.deckId }),
  tags: filed.tags.reduce(withTag, draft.tags),
});

function AskToFile({
  question,
  addLabel,
  declineLabel,
  onAdd,
  onDecline,
}: {
  question: string;
  addLabel: string;
  declineLabel: string;
  onAdd(): void;
  onDecline(): void;
}) {
  const colors = useColors();
  const large = useLargeText();
  return (
    <View style={[styles.ask, large && [stacked, styles.stackedAsk], { borderColor: colors.link, backgroundColor: colors.accentTint }]}>
      <Text style={[styles.askText, !large && styles.grow, { color: colors.ink }]}>{question}</Text>
      <PillButton label="Not now" accessibilityLabel={declineLabel} variant="plain" onPress={onDecline} style={styles.askButton} />
      <PillButton label="Add" accessibilityLabel={addLabel} onPress={onAdd} style={styles.askButton} />
    </View>
  );
}

function CardRow({ kind, text, onPress }: { kind: string; text: string; onPress(): void }) {
  const colors = useColors();
  const large = useLargeText();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${kind.toLowerCase()}`}
      onPress={onPress}
      style={[styles.cardRow, large && stacked, { borderColor: colors.border, backgroundColor: colors.card }]}
    >
      <Text style={[styles.cardKind, { color: colors.onAccentTint, backgroundColor: colors.accentTint }]}>{kind}</Text>
      <Text numberOfLines={1} style={[styles.cardText, !large && styles.grow, { color: colors.ink }]}>
        {text}
      </Text>
    </Pressable>
  );
}

function OfflineIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M2 8.8a15 15 0 0 1 20 0" />
      <Path d="M5 12.5a10 10 0 0 1 14 0" />
      <Path d="M8.5 16a5 5 0 0 1 7 0" />
      <Path d="M3 3l18 18" />
    </Svg>
  );
}

function LinkIcon({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <LinkPaths />
    </Svg>
  );
}

function Chevron({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 9l6 6 6-6" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  grow: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    ...readingColumn,
    padding: 20,
    gap: 14,
  },
  deadLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 12,
  },
  deadLinkText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  offline: {
    ...readingColumn,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  offlineText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
  },
  offlineLead: {
    fontFamily: fonts.bodyBold,
  },
  links: {
    gap: 8,
  },
  linked: {
    alignSelf: 'flex-start',
    minHeight: 32,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  hint: {
    fontFamily: fonts.body,
    fontSize: 12,
  },
  ask: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  stackedAsk: {
    paddingRight: 14,
    paddingVertical: 10,
  },
  askText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  askButton: {
    paddingHorizontal: 14,
  },
  saveFailed: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    padding: 12,
    borderRadius: 12,
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  deckLabel: {
    minWidth: 44,
  },
  deckList: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingVertical: 4,
  },
  deckOption: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  label: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
  },
  editor: {
    minHeight: shortestText,
  },
  section: {
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipText: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  tag: {
    alignSelf: 'flex-start',
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 10,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  removeTag: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagInput: {
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  cardKind: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    textTransform: 'uppercase',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: 'hidden',
  },
  cardText: {
    fontFamily: fonts.body,
    fontSize: 14,
  },
  wholeRow: {
    flexBasis: '100%',
  },
  addCard: {
    flex: 1,
    borderRadius: 14,
    minHeight: 44,
  },
});
