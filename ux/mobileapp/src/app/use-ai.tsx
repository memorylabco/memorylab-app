import { answerAi } from '@memorylab/storage';
import { Link } from 'expo-router';
import { StyleSheet } from 'react-native';

import { Features, Heading, Hint, PrimaryButton, SecondaryButton, Step, type Feature } from '@/onboarding/ui';
import { useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

const told: Feature[] = [
  {
    icon: 'note',
    title: 'What is sent',
    text: 'Your notes, decks, tags and pages, what you ask Study AI, and your answers in quizzes.',
  },
  { icon: 'cloud', title: 'Who it goes to', text: 'AI models on Microsoft Azure, in Memory Lab’s own account there.' },
  {
    icon: 'help',
    title: 'What it’s for',
    text: 'To suggest decks, tags and links, connect related notes, draft notes, write quizzes and answer your questions.',
  },
];

/** Asks once, before anything is sent to AI, whether it may read the person's notes. */
export default function UseAiScreen() {
  const colors = useColors();
  const write = useWrite();
  const answer = (useAi: boolean) => write((db, userId) => answerAi(db, userId, useAi));

  return (
    <Step
      actions={
        <>
          <PrimaryButton label="Use AI" onPress={() => answer(true)} />
          <SecondaryButton label="Not now" onPress={() => answer(false)} />
          <Hint>Without AI you can still write and revise. You can change this in Profile at any time.</Hint>
        </>
      }
    >
      <Heading logo title="May AI read your notes?" text="Memory Lab can use AI to help you learn. To do that, it sends AI what you write. We ask only once." />
      <Features items={told} />
      <Link href="https://www.memorylab.co/privacy-policy" style={[styles.link, { color: colors.link }]}>
        Privacy Policy
      </Link>
    </Step>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: 'flex-start', paddingVertical: 12, fontFamily: fonts.bodyBold, fontSize: 14 },
});
