import { targetRecalls } from '@memorylab/core';
import { changeSettings } from '@memorylab/storage';

import { ChoiceScreen } from '@/components/ChoiceScreen';
import { percent, revisionSettings } from '@/revise/revision';
import { useContent, useWrite } from '@/storage/useContent';

export default function TargetRecallScreen() {
  const { targetRecall } = useContent(revisionSettings);
  const write = useWrite();

  return (
    <ChoiceScreen
      title="Target recall"
      text="How likely you are to remember a note when it comes back. A higher target brings notes back sooner."
      choices={targetRecalls.map((recall) => ({ value: recall, label: percent(recall) }))}
      chosen={targetRecall}
      onChoose={(recall) => write((db, userId) => changeSettings(db, userId, { targetRecall: recall }))}
    />
  );
}
