import { ChoiceScreen } from '@/components/ChoiceScreen';
import { hardIntervalMultipliers, revisionSettings, times } from '@/revise/revision';
import { changeSettings } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';

export default function HardIntervalScreen() {
  const { hardIntervalMultiplier } = useContent(revisionSettings);
  const write = useWrite();

  return (
    <ChoiceScreen
      title="Hard interval"
      text="Answering Hard multiplies the time before a note comes back by this. Lower brings hard notes back sooner."
      choices={hardIntervalMultipliers.map((multiplier) => ({ value: multiplier, label: times(multiplier) }))}
      chosen={hardIntervalMultiplier}
      onChoose={(multiplier) => write((db, userId) => changeSettings(db, userId, { hardIntervalMultiplier: multiplier }))}
    />
  );
}
