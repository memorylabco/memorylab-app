import { ChoiceScreen } from '@/components/ChoiceScreen';
import { notes, revisionSettings, sessionLimits } from '@/revise/revision';
import { changeSettings } from '@memorylab/storage';
import { useContent, useWrite } from '@/storage/useContent';

export default function NotesPerSessionScreen() {
  const { sessionLimit } = useContent(revisionSettings);
  const write = useWrite();

  return (
    <ChoiceScreen
      title="Notes per session"
      text="A revision session holds at most this many of the notes due. The rest stay due for the next one."
      choices={sessionLimits.map((limit) => ({ value: limit, label: notes(limit) }))}
      chosen={sessionLimit}
      onChoose={(limit) => write((db, userId) => changeSettings(db, userId, { revisionNotesCount: limit }))}
    />
  );
}
