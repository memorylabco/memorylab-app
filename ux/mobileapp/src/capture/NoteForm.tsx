import { useKeyboard } from '@10play/tentap-editor';
import { usePreventRemove } from 'expo-router';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useAuth } from '@/auth/AuthProvider';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CloseIcon, KeyboardDownIcon, TrashIcon } from '@/components/icons';
import { useKeyboardLift } from '@/components/keyboardLift';
import { TextField } from '@/components/TextField';
import { NoteEditor, type NoteEditorHandle } from '@/editor/NoteEditor';
import type { NoteFields } from '@/storage/content';
import { fonts, useColors } from '@/theme';
import { CardEditor, type CardKind } from './CardEditor';
import { suggestForCapture, type CaptureInput } from './captureSuggest';
import { canSave, hasWriting, noteFields, withTag, type NoteDraft } from './draft';
import { linkedNotes, MIN_WORDS, noteWords } from './linkSuggestions';
import { DictateButton, DictationBar, PillButton } from './parts';
import { useAiGate, useAskOnPause } from './useAskOnPause';
import { useDictation } from './useDictation';
import { useLinkSuggestions } from './useLinkSuggestions';

export type DeckOption = { id: string; title: string; color?: string };

type Props = {
  heading: string;
  initial: NoteDraft;
  decks: DeckOption[];
  /** The user's tags, offered as they type one. */
  knownTags: string[];
  onSave(fields: NoteFields): void | Promise<void>;
  onClose(): void;
  /** Shown below the cards, such as an existing note's archive and delete. */
  footer?: ReactNode;
  /** Drafts a card from the note while online, and says when AI is off. */
  drafts?: boolean;
  /** Suggests a deck, tags and links while online. */
  suggestions?: boolean;
  /** Asks Discard or Keep editing before the screen closes with text or a card written, except by saving. */
  askToDiscard?: boolean;
};

/** The note form capture opens, and an opened note is edited in. */
export function NoteForm({
  heading,
  initial,
  decks,
  knownTags,
  onSave,
  onClose,
  footer,
  drafts = false,
  suggestions = false,
  askToDiscard = false,
}: Props) {
  const colors = useColors();
  const auth = useAuth();
  const editor = useRef<NoteEditorHandle>(null);
  const { isKeyboardUp } = useKeyboard();
  const aboveKeyboard = useKeyboardLift();
  const [draft, setDraft] = useState(initial);
  const gate = useAiGate(drafts || suggestions);
  const links = useLinkSuggestions(suggestions && gate.allowed, draft.title, draft.content);
  const linked = linkedNotes(draft.content);
  const unlinked = links.filter((note) => !linked.some((link) => link.id === note.id));
  const [pickingDeck, setPickingDeck] = useState(false);
  const [deckChosen, setDeckChosen] = useState(false);
  const [typingTag, setTypingTag] = useState<string | null>(null);
  const [card, setCard] = useState<CardKind | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const cardTarget = useRef<((text: string) => void) | null>(null);
  const [cardWritten, setCardWritten] = useState(false);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const [closing, setClosing] = useState(false);
  const leavingOnSave = useRef(false);

  const dictation = useDictation((text) => {
    if (cardTarget.current) cardTarget.current(text);
    else editor.current?.insertDictation(text);
  });
  const onDictationTarget = useCallback((target: ((text: string) => void) | null) => {
    cardTarget.current = target;
  }, []);

  const written = hasWriting(draft) || cardWritten || dictation.heard.trim() !== '';
  usePreventRemove(askToDiscard && written && !closing, ({ repeat }) => {
    const close = () => {
      setClosing(true);
      repeat();
    };
    if (leavingOnSave.current) return close();
    // Stopping settles the words heard so far into the note.
    if (dictation.listening) dictation.stop();
    setDiscard(() => close);
  });

  const hideKeyboard = () => {
    editor.current?.blur();
    Keyboard.dismiss();
  };

  const update = (changes: Partial<NoteDraft>) => setDraft((current) => ({ ...current, ...changes }));
  const deck = decks.find((option) => option.id === draft.deckId);
  const chooseDeck = (deckId: string | null) => {
    update({ deckId });
    setDeckChosen(true);
  };

  const ask = (kind: CaptureInput['kind'], note: { title: string; content: string }, signal: AbortSignal) =>
    suggestForCapture(auth.authorizedFetch, { kind, ...note, decks, tags: knownTags }, signal);
  const suggested = useAskOnPause(suggestions && gate.allowed, draft.title, draft.content, (note, signal) => ask(null, note, signal));
  const suggestedDeck = deckChosen || draft.deckId !== null ? undefined : decks.find((option) => option.id === suggested?.deckId);
  const suggestedTags = (suggested?.tags ?? []).filter((tag) => knownTags.includes(tag) && !draft.tags.includes(tag));
  const draftCard =
    drafts && gate.allowed && noteWords(draft.title, draft.content).length >= MIN_WORDS
      ? async (kind: CardKind, signal: AbortSignal) => (await ask(kind, { title: draft.title, content: draft.content }, signal))[kind]
      : undefined;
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
        leavingOnSave.current = true;
        await onSave(noteFields(ready));
        return;
      }
    } catch {
      setSaveFailed(true);
    }
    leavingOnSave.current = false;
    setSaving(false);
  };

  const missing = (['flashcard', 'cloze'] as const).filter((kind) => !draft[kind]);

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
              onPress={onClose}
              style={[styles.close, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <CloseIcon color={colors.ink} />
            </Pressable>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>
              {heading}
            </Text>
            <PillButton label="Save" disabled={!canSave(draft) || dictation.listening || saving} onPress={save} />
          </View>
          {gate.offline && (
            <View accessibilityRole="alert" style={[styles.offline, { backgroundColor: colors.chip }]}>
              <OfflineIcon color={colors.ink} />
              <Text style={[styles.offlineText, { color: colors.ink }]}>
                <Text style={styles.offlineLead}>Offline.</Text> AI drafting is off. Your card saves on this phone and syncs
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
            <View style={styles.deckRow}>
              <Text style={[styles.label, styles.deckLabel, { color: colors.secondary }]}>Deck</Text>
              {suggestedDeck ? (
                <PillButton
                  variant="suggestion"
                  accessibilityLabel={`Deck: ${suggestedDeck.title}, suggested`}
                  onPress={() => {
                    chooseDeck(suggestedDeck.id);
                    setPickingDeck(true);
                  }}
                >
                  <View style={[styles.swatch, { backgroundColor: suggestedDeck.color ?? colors.border }]} />
                  <Text style={[styles.chipText, { color: colors.link }]}>{suggestedDeck.title}</Text>
                  <Chevron color={colors.link} />
                </PillButton>
              ) : (
                <PillButton
                  variant="outline"
                  accessibilityLabel={`Deck: ${deck?.title ?? 'Ungrouped'}`}
                  onPress={() => setPickingDeck((open) => !open)}
                >
                  <View style={[styles.swatch, { backgroundColor: deck?.color ?? colors.border }]} />
                  <Text style={[styles.chipText, { color: colors.ink }]}>{deck?.title ?? 'Ungrouped'}</Text>
                  <Chevron color={colors.ink} />
                </PillButton>
              )}
              {suggestedDeck && <Text style={[styles.hint, { color: colors.secondary }]}>Suggested · tap to change</Text>}
            </View>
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
              <NoteEditor ref={editor} markdown={initial.content} onChange={(content) => update({ content })} />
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
                      onPress={() => update({ tags: draft.tags.filter((kept) => kept !== tag) })}
                      style={styles.removeTag}
                    >
                      <Text style={[styles.chipText, { color: colors.secondary }]}>×</Text>
                    </Pressable>
                  </View>
                ))}
                {suggestedTags.map((tag) => (
                  <PillButton
                    key={tag}
                    label={`+ #${tag}`}
                    accessibilityLabel={`Suggested tag ${tag}`}
                    variant="suggestion"
                    onPress={() => update({ tags: withTag(draft.tags, tag) })}
                  />
                ))}
                {typingTag === null && <PillButton label="Add tag" variant="outline" onPress={() => setTypingTag('')} />}
              </View>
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
            {footer}
          </ScrollView>

          <DictationBar dictation={card === null ? dictation : { ...dictation, problem: null, listening: false }} />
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
              draft={draftCard}
              dictation={dictation}
              onDictationTarget={onDictationTarget}
              onWritten={setCardWritten}
              onAdd={(added) => {
                update(added);
                setCard(null);
              }}
              onDiscard={() => setCard(null)}
              onRemove={() => {
                update({ [card]: undefined });
                setCard(null);
              }}
            />
          </View>
        )}

        {discard && (
          <ConfirmDialog
            icon={<TrashIcon color={colors.danger} size={24} />}
            title="Discard this note?"
            message="It hasn’t been saved, so what you’ve written will be lost."
            confirm="Discard"
            cancel="Keep editing"
            onConfirm={discard}
            onCancel={() => setDiscard(null)}
          />
        )}
      </View>
    </SafeAreaView>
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

function ToolButton({ label, onPress, children }: { label: string; onPress(): void; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.tool}>
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </Svg>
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
