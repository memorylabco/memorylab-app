import { longestGaps } from '@memorylab/core';
import { changeSettings } from '@memorylab/storage';

import { ChoiceScreen } from '@/components/ChoiceScreen';
import { longestGapName, revisionSettings } from '@/revise/revision';
import { useContent, useWrite } from '@/storage/useContent';

export default function LongestGapScreen() {
  const { longestGapDays } = useContent(revisionSettings);
  const write = useWrite();

  return (
    <ChoiceScreen
      title="Longest gap"
      text="The longest a note waits before it comes back, however well you know it."
      choices={longestGaps.map((days) => ({ value: days, label: longestGapName(days) }))}
      chosen={longestGapDays}
      onChoose={(days) => write((db, userId) => changeSettings(db, userId, { longestGapDays: days }))}
    />
  );
}
