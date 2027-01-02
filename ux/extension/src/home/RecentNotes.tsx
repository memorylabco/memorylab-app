import { NoteList } from './NoteList';
import { useRecent } from './recent';

/** The last few notes saved from the extension. */
export function RecentNotes({ account }: { account: string }) {
  const notes = useRecent(account);
  if (notes.length === 0) return null;
  return (
    <section className="home-recent" aria-labelledby="recent-heading">
      <h2 id="recent-heading">Recently saved</h2>
      <NoteList notes={notes} />
    </section>
  );
}
