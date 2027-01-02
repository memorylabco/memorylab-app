import type { AiMode } from '@memorylab/core';
import {
  changeAiMode,
  completeOnboarding,
  createOnboardingDecks,
  onboardingMode,
  onboardingSteps,
  skipOnboarding,
  type OnboardingStep,
} from '@memorylab/storage';
import { randomUUID } from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { useAiAllowed } from '@/ai/useAi';
import { Text } from '@/components/Text';
import { deviceName } from '@/deviceName';
import { ModeChoices } from '@/onboarding/ModeChoices';
import { firstOffered, ReminderStep } from '@/onboarding/ReminderStep';
import { SubjectPicker, subjects } from '@/onboarding/SubjectPicker';
import { Features, Heading, Hint, PrimaryButton, SecondaryButton, Step, type Feature } from '@/onboarding/ui';
import { useMarkReminderOffered, useReminderOffered } from '@/reminders/reminderOffered';
import { appDatabase } from '@/storage/appDatabase';
import { useUserId, useWrite, type Change } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

const capture: Feature = {
  icon: 'capture',
  title: 'Capture from +',
  text: 'Tell Study AI what you want to remember, by typing or speaking, and it drafts the notes.',
};

const welcomeFeatures: Feature[] = [
  capture,
  {
    icon: 'connect',
    title: 'Notes that connect themselves',
    text: 'AI links each note to related ones, so what you know grows into a graph. [[Links]] you add are your own.',
  },
  {
    icon: 'revise',
    title: 'Revision that sticks',
    text: 'Each note comes back just before you’d forget it. You recall it, explain it, or say how it connects to another.',
  },
];

const whatsNewFeatures: Feature[] = [
  {
    icon: 'connect',
    title: 'Your notes connect themselves',
    text: 'AI connects each of your notes to related ones, so what you know grows into a graph. Open a note to see its connections. [[Links]] you made stay as they are.',
  },
  {
    icon: 'revise',
    title: 'Revision asks more',
    text: 'As well as your flashcards, it asks you to recall a note, explain it, or say how it connects to another. Your due dates stay as they were.',
  },
  capture,
];

const featuresWithoutAi: Feature[] = [
  { icon: 'capture', title: 'Capture from +', text: 'Write down what you want to remember, by typing or speaking.' },
  {
    icon: 'connect',
    title: 'Link your notes',
    text: 'Type [[ in a note to link it to another, so what you know grows into a graph.',
  },
  welcomeFeatures[2],
];

const counted = (count: number, one: string, many: string) => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

function heldLine(notes: number, decks: number) {
  const held = decks ? `${counted(notes, 'note', 'notes')} and ${counted(decks, 'deck', 'decks')}` : counted(notes, 'note', 'notes');
  return `Your ${held} are on this ${deviceName()}, with their tags and pages.`;
}

const sameSubject = (a: string, b: string) => a.toLocaleLowerCase('en') === b.toLocaleLowerCase('en');

/** Shown in place of the tabs until the account has completed onboarding, from its first step each time it opens. */
export default function OnboardingScreen() {
  const colors = useColors();
  const userId = useUserId();
  const write = useWrite();
  const ai = useAiAllowed();
  const offered = useReminderOffered();
  const markOffered = useMarkReminderOffered();
  // Read once, as making decks changes which steps apply.
  const [{ allSteps, notes, decks }] = useState(() => {
    const { steps, ...held } = onboardingSteps(appDatabase(), userId);
    return { ...held, allSteps: offered ? steps : [...steps, 'reminder' as const] };
  });
  const [reached, setReached] = useState<OnboardingStep | 'reminder'>(allSteps[0]);
  // AI can be turned off or on elsewhere while setup shows.
  const steps = ai ? allSteps : allSteps.filter((step) => step !== 'mode');
  const step = steps.includes(reached) ? reached : allSteps[allSteps.indexOf(reached) - 1];
  const index = steps.indexOf(step);
  const [mode, setMode] = useState<AiMode>(() => onboardingMode(appDatabase(), userId));
  const [modePicked, setModePicked] = useState(false);
  const [own, setOwn] = useState<string[]>([]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [typed, setTyped] = useState('');
  const [made, setMade] = useState<ReadonlySet<string>>(new Set());
  const [reminderTime, setReminderTime] = useState(firstOffered);
  // Each subject keeps its deck's id, so a second tap of "Create" makes no second deck.
  const deckIds = useRef(new Map<string, string>());

  const shown = [...own, ...subjects];
  // One write, as a second change to the settings in the same millisecond can lose to the push of the first.
  const next = (save?: Change<unknown>) => {
    const last = index + 1 === steps.length;
    if (save || last)
      write((db, user) => {
        save?.(db, user);
        if (last) completeOnboarding(db, user);
      });
    if (last) return;
    // Read as the mode opens, as another device can save one while the steps before it show.
    if (steps[index + 1] === 'mode' && !modePicked) setMode(onboardingMode(appDatabase(), userId));
    setReached(steps[index + 1]);
  };
  const skip = () => {
    markOffered();
    write(skipOnboarding);
  };
  const before = steps[index - 1];
  const back = useCallback(() => setReached(before), [before]);
  const place = { step: index + 1, of: steps.length, onBack: index > 0 ? back : undefined };

  const pickMode = (picked: AiMode) => {
    setMode(picked);
    setModePicked(true);
  };

  const toggle = (subject: string) =>
    setPicked((before) => {
      const after = new Set(before);
      if (!after.delete(subject)) after.add(subject);
      return after;
    });

  const subject = typed.trim();
  const existing = shown.find((one) => sameSubject(one, subject));
  const ownWithTyped = subject && !existing ? [subject, ...own] : own;
  const pickedWithTyped = subject ? new Set(picked).add(existing ?? subject) : picked;
  const toMake = [...pickedWithTyped].filter((one) => !made.has(one)).length;

  const add = () => {
    setOwn(ownWithTyped);
    setPicked(pickedWithTyped);
    setTyped('');
  };

  const createDecks = () => {
    add();
    // Those made before come first, as a deck's colour follows its place in the list.
    const inOrder = new Set([...deckIds.current.keys(), ...ownWithTyped, ...subjects]);
    const chosen = [...inOrder].filter((one) => pickedWithTyped.has(one));
    for (const one of chosen) if (!deckIds.current.has(one)) deckIds.current.set(one, randomUUID());
    next((db, user) => createOnboardingDecks(db, user, chosen.map((one) => ({ id: deckIds.current.get(one)!, subject: one }))));
    setMade(pickedWithTyped);
  };

  // Keyed by step, so each opens scrolled to its top.
  if (step === 'welcome' || step === 'whats-new') {
    const welcome = step === 'welcome';
    return (
      <Step key={step} {...place} onSkip={skip} actions={<PrimaryButton label={welcome ? 'Get started' : 'Continue'} onPress={() => next()} />}>
        <Heading
          logo
          title={welcome ? 'Welcome to Memory Lab' : 'Welcome to the new Memory Lab'}
          text={
            welcome
              ? `Write down what you learn. Memory Lab ${ai ? 'connects it to what you know, and ' : ''}brings it back before you forget it.`
              : heldLine(notes, decks)
          }
        />
        <Features items={!ai ? featuresWithoutAi : welcome ? welcomeFeatures : whatsNewFeatures} />
      </Step>
    );
  }

  if (step === 'mode') {
    const title = 'How should AI file your new notes?';
    return (
      <Step
        key={step}
        {...place}
        onSkip={skip}
        actions={
          <>
            <PrimaryButton
              label="Continue"
              onPress={() => next((db, user) => changeAiMode(db, user, mode))}
            />
            <Hint>Your choice applies to notes you add from now on. You can change it in Profile at any time.</Hint>
          </>
        }
      >
        <Heading title={title} text="When you add a note, AI can choose its deck and add tags." />
        <ModeChoices label={title} chosen={mode} onChoose={pickMode} />
        <Text style={[styles.eitherWay, { color: colors.secondary }]}>
          Either way, AI connects each new note to related ones, which is how your graph grows, and asks before merging two notes.
        </Text>
      </Step>
    );
  }

  if (step === 'reminder') return <ReminderStep {...place} time={reminderTime} onPickTime={setReminderTime} onAnswer={() => next()} />;

  return (
    <Step
      key={step}
      {...place}
      actions={
        made.size > 0 && toMake === 0 ? (
          <PrimaryButton label="Continue" onPress={() => next()} />
        ) : (
          <>
            <PrimaryButton
              label={toMake === 0 ? 'Create decks' : `Create ${counted(toMake, 'deck', 'decks')}`}
              disabled={toMake === 0}
              onPress={createDecks}
            />
            {made.size === 0 && <SecondaryButton label="I’ll add decks later" onPress={() => next()} />}
          </>
        )
      }
    >
      <Heading title="What are you learning?" text="Each one becomes a deck for its notes. Pick a few, or add your own." />
      <SubjectPicker shown={shown} picked={picked} made={made} onToggle={toggle} typed={typed} onType={setTyped} onAdd={add} />
    </Step>
  );
}

const styles = StyleSheet.create({
  eitherWay: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
});
