import { useMatches, type Params } from 'react-router';

export type PlainScreen = 'home' | 'revision' | 'notes' | 'new-note' | 'connections' | 'archive' | 'settings' | 'not-found';

export type Place =
  | { screen: PlainScreen }
  | { screen: 'deck'; deckId: string }
  | { screen: 'note'; noteId: string }
  | { screen: 'page'; pageId: string }
  | { screen: 'new-page'; parentId?: string };

// A route's handle says which place it shows.
export type PlaceHandle = { place: (params: Params) => Place };

function hasPlace(handle: unknown): handle is PlaceHandle {
  return typeof (handle as PlaceHandle | undefined)?.place === 'function';
}

export function usePlace(): Place {
  const matches = useMatches();
  const match = [...matches].reverse().find((candidate) => hasPlace(candidate.handle));
  return match && hasPlace(match.handle) ? match.handle.place(match.params) : { screen: 'not-found' };
}
