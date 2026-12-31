import { useLocation, type LinkProps } from 'react-router';

import { DrawAtOnceLink } from '../frame/DrawAtOnceLink';
import { newNotePath } from './newNote';

/** Starts a new note, in a deck if one is given. */
export function NewNoteLink({ deckId, ...props }: Omit<LinkProps, 'to' | 'onClick'> & { deckId?: string }) {
  const { pathname, search } = useLocation();
  const to = newNotePath(deckId);
  return <DrawAtOnceLink {...props} to={to} replace={pathname + search === to} />;
}
