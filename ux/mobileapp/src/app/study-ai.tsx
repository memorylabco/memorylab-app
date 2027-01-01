import type { OpenDocument } from '@memorylab/agent/screenContext';
import { useLocalSearchParams } from 'expo-router';

import { StudyAiScreen } from '@/studyAi/StudyAiScreen';

export default function StudyAi() {
  const params = useLocalSearchParams<{ note?: string; deck?: string; page?: string; asked?: string }>();
  const contentType = (['note', 'deck', 'page'] as const).find((type) => params[type]);
  const over: OpenDocument | null = contentType ? { contentType, id: params[contentType]! } : null;
  return <StudyAiScreen over={over} asked={params.asked} />;
}
