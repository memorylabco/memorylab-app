import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAuth } from '@/auth/AuthProvider';
import { CloseIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { TextField } from '@/components/TextField';
import { NoteEditor, type NoteEditorHandle } from '@/editor/NoteEditor';
import { fileNewNote, nothingSettled, type NewNoteFiling, type SettledFiling } from '@memorylab/core';
import { aiMode, type NoteFields } from '@memorylab/storage';
import { useContent } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';
import { useWritingLeft } from '@/writing/useKeptWriting';
import { useUnsavedWriting } from '@/writing/useUnsavedWriting';
import { CardEditor, type CardKind } from './CardEditor';
import { suggestForCapture } from './captureSuggest';
import { ChangedElsewhere } from './ChangedElsewhere';
import {
  canSave,
  cardChanged,
  draftChanged,
  hasWriting,
  noteFields,
  ontoNote,
  withTag,
  type CardWriting,
  type NoteDraft,
} from './draft';
import { linkedNotes } from './linkSuggestions';
import { NoteToolbar } from './NoteToolbar';
import { DictationBar, PillButton } from './parts';
import { useAiGate, useAskOnPause } from './useAskOnPause';
import { useCardDictation } from './useDictation';
import { useLinkSuggestions } from './useLinkSuggestions';

export type DeckOption = { id: string; title: string; color?: string };

/** What a banner can read of the form. */
export type NoteFormState = {
  /** Whether the form holds changes to the note it opened with, a card or dictation still being written included. */
  edited: boolean;
  /** The note's fields as written in the form, or none while it can't be saved. */
  fields(): Promise<NoteFields | undefined>;
  /** Tells the form the fields it last gave were saved, so changes count from them. */
  saved(): void;
  /** Tells the form its note is gone, so it closes without asking about its changes. */
  finish(): void;
};

/** What a form left on the phone held. */
type FormWriting = {
  /** The note as the form opened with it. */
  opened: NoteDraft;
  saved: NoteDraft;
  draft: NoteDraft;
  card: CardWriting | null;
  deckChosen: boolean;
  settled: SettledFiling;
  /** Whether the note was changed somewhere else in a field the draft changes too. */
  clashes: boolean;
};

/** Puts what a form left onto the note as it is now. */
function restored(left: FormWriting, note: NoteDraft, decks: DeckOption[]): Pick<FormWriting, 'saved' | 'draft' | 'clashes'> {
  const { card, saved } = left;
  const inDeck = (draft: NoteDraft) =>
    draft.deckId === null || decks.some((deck) => deck.id === draft.deckId) ? draft : { ...draft, deckId: note.deckId };
  if (!draftChanged(note, left.opened)) return { saved, draft: inDeck(left.draft), clashes: left.clashes };
  const { draft, clashes } = ontoNote(left.draft, saved, note);
  const cardClashes = card !== null && draftChanged({ ...saved, [card.kind]: note[card.kind] }, saved);
  return { saved: note, draft: inDeck(draft), clashes: left.clashes || clashes || cardClashes };
}

export type NoteFormHandle = {
  /** Closes the form as its Close button does. */
  close(): void;
};

type Props = {
  ref?: Ref<NoteFormHandle>;
  heading: string;
  /** Where its writing is kept on the phone until it is saved or discarded. */
  place: string;
  /** What closing it without saving discards: a new note, once it has text or a card, or changes to one. */
  discards: 'note' | 'changes';
  /** The note's id, once it has one. */
  noteId?: string;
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
  footer?: (form: NoteFormState) => ReactNode;
  /** Files a new note in a deck and tags it as the AI suggests while online, asking first under Copilot, suggests links, and says when AI is off. */
  suggestions?: boolean;
};

/** The note form capture opens, and an opened note is edited in. */
export function NoteForm({
  ref,
  heading,
  place,
  discards,
  noteId,
  initial,
  decks,
  knownTags,
  onSave,
  onClose,
  banner,
  saveDisabled = false,
  footer,
  suggestions = false,
}: Props) {
  const colors = useColors();
  const auth = useAuth();
  const editor = useRef<NoteEditorHandle>(null);
  const aboveKeyboard = useKeyboardLift();
  const left = useWritingLeft<FormWriting>(place);
  const [opened] = useState(() => ({
    note: initial,
    ...(left ? restored(left, initial, decks) : { saved: initial, draft: initial, clashes: false }),
  }));
  const [draft, setDraft] = useState(opened.draft);
  // What the form last saved or opened with: a note synced while open changes `initial`, not what the form holds.
  const [saved, setSaved] = useState(opened.saved);
  const given = useRef<NoteDraft | null>(null);
  const gate = useAiGate(suggestions);
  const links = useLinkSuggestions(suggestions && gate.allowed, draft.title, draft.content);
  const linked = linkedNotes(draft.content);
  const unlinked = links.filter((note) => !linked.some((link) => link.id === note.id));
  const [pickingDeck, setPickingDeck] = useState(false);
  const [deckChosen, setDeckChosen] = useState(left?.deckChosen ?? false);
  const [settled, setSettled] = useState(left?.settled ?? nothingSettled);
  const mode = useContent(aiMode);
  const [typingTag, setTypingTag] = useState<string | null>(null);
  const [card, setCard] = useState<CardKind | null>(left?.card?.kind ?? null);
  const [cardWriting, setCardWriting] = useState<CardWriting | null>(left?.card ?? null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const { dictation, onDictationTarget } = useCardDictation((text) => editor.current?.insertDictation(text));

  const changed = draftChanged(draft, saved);
  const alsoWritten = (cardWriting !== null && cardChanged(cardWriting, draft)) || dictation.heard.trim() !== '';
  const written = (discards === 'note' ? hasWriting(draft) : changed) || alsoWritten;
  const writing: FormWriting = { opened: opened.note, saved, draft, card: cardWriting, deckChosen, settled, clashes: opened.clashes };
  const unsaved = useUnsavedWriting(place, written ? writing : null, {
    discards,
    onAsk: () => {
      // Stopping settles the words heard so far into the note.
      if (dictation.listening) dictation.stop();
    },
  });
  const close = () => unsaved.close(onClose);
  useImperativeHandle(ref, () => ({ close }));
  const closeCard = () => {
    setCard(null);
    setCardWriting(null);
  };

  const update = (changes: Partial<NoteDraft>) => setDraft((current) => ({ ...current, ...changes }));
  const deck = decks.find((option) => option.id === draft.deckId);
  const chooseDeck = (deckId: string | null) => {
    update({ deckId });
    setDeckChosen(true);
  };

  const { answer: suggested, current } = useAskOnPause(suggestions && gate.allowed, draft.title, draft.content, (note, signal) =>
    suggestForCapture(auth.authorizedFetch, { noteId, ...note, decks, tags: knownTags }, signal),
  );
  const filing = suggested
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
        unsaved.finish();
        await onSave(noteFields(ready));
        return;
      }
    } catch {
      setSaveFailed(true);
    }
    unsaved.resume();
    setSaving(false);
  };

  const missing = (['flashcard', 'cloze'] as const).filter((kind) => !draft[kind]);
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
    finish: unsaved.finish,
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} onLayout={aboveKeyboard.onContainerLayout}>
      <View style={[styles.screen, { paddingBottom: aboveKeyboard.lift }]} onLayout={aboveKeyboard.onLayout}>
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
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
              {heading}
            </Text>
            <PillButton label="Save" disabled={saveDisabled || !canSave(draft) || dictation.listening || saving} onPress={save} />
          </View>
          {gate.offline && (
            <View accessibilityRole="alert" style={[styles.offline, { backgroundColor: colors.chip }]}>
              <OfflineIcon color={colors.ink} />
              <Text style={[styles.offlineText, { color: colors.ink }]}>
                <Text style={styles.offlineLead}>Offline.</Text> AI suggestions are off. Your note saves on this phone and syncs
                when you’re back online.
              </Text>
            </View>
          )}

          <ScrollView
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
            {opened.clashes && written && <ChangedElsewhere />}
            {banner?.(form)}
            <View style={styles.deckRow}>
              <Text style={[styles.label, styles.deckLabel, { color: colors.secondary }]}>Deck</Text>
              <PillButton
                variant="outline"
                accessibilityLabel={`Deck: ${deck?.title ?? 'Ungrouped'}`}
                onPress={() => setPickingDeck((open) => !open)}
              >
                <View style={[styles.swatch, { backgroundColor: deck?.color ?? colors.border }]} />
                <Text style={[styles.chipText, { color: colors.ink }]}>{deck?.title ?? 'Ungrouped'}</Text>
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
                    <Text style={[styles.chipText, { color: colors.ink }]}>{option.title}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            <TextField
              accessibilityLabel="Title"
              placeholder="Title"
              placeholderTextColor={colors.secondary}
              value={draft.title}
              onChangeText={(title) => update({ title })}
              style={[styles.title, { color: colors.ink }]}
            />

            <View style={styles.editor}>
              <NoteEditor ref={editor} markdown={opened.draft.content} onChange={(content) => update({ content })} />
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
                      <Text style={[styles.chipText, { color: colors.secondary }]}>×</Text>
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
                    <View
                      key={note.id}
                      accessible
                      accessibilityLabel={`Linked to ${note.title}`}
                      style={[styles.linked, { backgroundColor: colors.chip }]}
                    >
                      <LinkIcon color={colors.ink} />
                      <Text style={[styles.chipText, { color: colors.ink }]}>{note.title}</Text>
                    </View>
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
              {draft.flashcard && (
                <CardRow kind="Flashcard" text={draft.flashcard.front} onPress={() => setCard('flashcard')} />
              )}
              {draft.cloze && <CardRow kind="Cloze" text={draft.cloze.text} onPress={() => setCard('cloze')} />}
              <View style={styles.chips}>
                {missing.map((kind) => (
                  <PillButton
                    key={kind}
                    label={kind === 'flashcard' ? '+ Flashcard' : '+ Cloze'}
                    accessibilityLabel={kind === 'flashcard' ? 'Add flashcard' : 'Add cloze'}
                    variant="outline"
                    onPress={() => setCard(kind)}
                    style={styles.addCard}
                  />
                ))}
              </View>
            </View>
            {footer?.(form)}
          </ScrollView>

          <DictationBar dictation={card === null ? dictation : { ...dictation, problem: null, listening: false }} />
          <NoteToolbar editor={editor} dictation={dictation} />
        </View>

        {card !== null && (
          <View
            // An absolutely placed view covers its parent's padding too.
            style={[StyleSheet.absoluteFill, { bottom: aboveKeyboard.lift }]}
          >
            <CardEditor
              kind={card}
              kinds={draft[card] ? [card] : missing}
              flashcard={draft.flashcard}
              cloze={draft.cloze}
              left={cardWriting}
              dictation={dictation}
              onDictationTarget={onDictationTarget}
              onWriting={setCardWriting}
              onAdd={(added) => {
                update(added);
                closeCard();
              }}
              onDiscard={closeCard}
              onRemove={() => {
                update({ [card]: undefined });
                closeCard();
              }}
            />
          </View>
        )}

        {unsaved.question}
      </View>
    </SafeAreaView>
  );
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
  return (
    <View style={[styles.ask, { borderColor: colors.link, backgroundColor: colors.accentTint }]}>
      <Text style={[styles.askText, { color: colors.ink }]}>{question}</Text>
      <PillButton label="Not now" accessibilityLabel={declineLabel} variant="plain" onPress={onDecline} style={styles.askButton} />
      <PillButton label="Add" accessibilityLabel={addLabel} onPress={onAdd} style={styles.askButton} />
    </View>
  );
}

function CardRow({ kind, text, onPress }: { kind: string; text: string; onPress(): void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${kind.toLowerCase()}`}
      onPress={onPress}
      style={[styles.cardRow, { borderColor: colors.border, backgroundColor: colors.card }]}
    >
      <Text style={[styles.cardKind, { color: colors.onAccentTint, backgroundColor: colors.accentTint }]}>{kind}</Text>
      <Text numberOfLines={1} style={[styles.cardText, { color: colors.ink }]}>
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
      <Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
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
    padding: 20,
    gap: 14,
  },
  offline: {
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
    height: 32,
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
  askText: {
    flex: 1,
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
    width: 44,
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
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    padding: 0,
  },
  editor: {
    height: 240,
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
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  tag: {
    height: 32,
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
    height: 40,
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
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 14,
  },
  addCard: {
    flex: 1,
    borderRadius: 14,
    minHeight: 44,
  },
});
