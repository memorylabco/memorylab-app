import './saving.css';

/** What the person selected on a page, as if they had run a highlighter over it. */
export function Quote({ text }: { text: string }) {
  return (
    <blockquote className="saved-quote">
      <mark>{text}</mark>
    </blockquote>
  );
}
