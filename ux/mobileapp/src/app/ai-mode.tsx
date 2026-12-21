import { aiMode, changeAiMode } from '@memorylab/storage';

import { ChoiceScreen } from '@/components/ChoiceScreen';
import { aiModeChoices } from '@/settings/aiModes';
import { useContent, useWrite } from '@/storage/useContent';

export default function AiModeScreen() {
  const mode = useContent(aiMode);
  const write = useWrite();

  return (
    <ChoiceScreen
      title="AI for new notes"
      text="Only notes you make from now on follow this. Notes you already have stay as they are."
      choices={aiModeChoices}
      chosen={mode}
      onChoose={(next) => write((db, userId) => changeAiMode(db, userId, next))}
    />
  );
}
