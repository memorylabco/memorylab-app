import { Link, useLocation, useNavigate, type LinkProps } from 'react-router';

import { newNoteOptions, newNotePath } from './newNote';

/** Starts a new note, in a deck if one is given. */
export function NewNoteLink({ deckId, ...props }: Omit<LinkProps, 'to' | 'onClick'> & { deckId?: string }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const to = newNotePath(deckId);
  return (
    <Link
      {...props}
      to={to}
      // A link has no such option of its own. A click that opens another tab is left to the browser.
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(to, { ...newNoteOptions, replace: pathname + search === to });
      }}
    />
  );
}
