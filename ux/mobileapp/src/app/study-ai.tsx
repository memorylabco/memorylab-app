import { useLocalSearchParams } from 'expo-router';

import { StudyAiScreen } from '@/studyAi/StudyAiScreen';

export default function StudyAi() {
  const { note, deck } = useLocalSearchParams<{ note?: string; deck?: string }>();
  return <StudyAiScreen over={note ? { contentType: 'note', id: note } : deck ? { contentType: 'deck', id: deck } : null} />;
}
