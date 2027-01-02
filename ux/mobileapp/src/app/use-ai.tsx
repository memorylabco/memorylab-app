import { answerAi } from '@memorylab/storage';
import { Link } from 'expo-router';
import { StyleSheet } from 'react-native';

import { Text } from '@/components/Text';
import { Features, Heading, PrimaryButton, SecondaryButton, Step, type Feature } from '@/onboarding/ui';
import { useWrite } from '@/storage/useContent';
import { fonts, useColors } from '@/theme';

const told: Feature[] = [
  {
    icon: 'note',
    title: 'What is sent',
    text: 'Your notes, decks, tags and pages, and what you write in Study AI and quizzes.',
  },
  { icon: 'cloud', title: 'Who it goes to', text: 'AI models on Microsoft Azure, in Memory Lab’s own account there.' },
  {
    icon: 'help',
    title: 'What it’s for',
    text: 'To suggest decks, tags and links, connect your notes, draft new ones, write quizzes and answer your questions.',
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
        </>
      }
    >
      <Heading title="May AI read your notes?" text="Memory Lab can use AI to help you learn. We ask only once." />
      <Features items={told} />
      <Link href="https://www.memorylab.co/privacy-policy" style={[styles.link, { color: colors.link }]}>
        Privacy Policy
      </Link>
      <Text style={[styles.either, { color: colors.secondary }]}>
        Without AI you can still write and revise. You can change your answer in Profile at any time.
      </Text>
    </Step>
  );
}

const styles = StyleSheet.create({
  either: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  link: { alignSelf: 'flex-start', paddingVertical: 12, marginVertical: -12, fontFamily: fonts.bodyBold, fontSize: 14 },
});
