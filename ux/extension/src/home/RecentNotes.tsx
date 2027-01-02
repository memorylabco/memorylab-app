import { useRecent } from './recent';

/** The last few notes saved from the extension, each opening in the web app. */
export function RecentNotes({ account }: { account: string }) {
  const notes = useRecent(account);
  if (notes.length === 0) return null;
  return (
    <section className="home-recent" aria-labelledby="recent-heading">
      <h2 id="recent-heading">Recently saved</h2>
      <ul>
        {notes.map(({ id, title, kind }) => (
          <li key={id}>
            <a href={`${import.meta.env.VITE_WEB_APP_URL}/notes/${id}`} target="_blank" rel="noreferrer">
              <span className="home-recent-title">{title}</span>
              {kind && <span className="home-recent-kind">{kind}</span>}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
