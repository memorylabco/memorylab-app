import type { RouteObject } from 'react-router';
import { ComponentGallery } from './ComponentGallery';
import { Archive } from './archive/Archive';
import { ExtensionSignIn } from './auth/ExtensionSignIn';
import { RequireSignIn } from './auth/RequireSignIn';
import { SignIn } from './auth/SignIn';
import { AppLayout } from './frame/AppLayout';
import { DeckScreen } from './decks/DeckScreen';
import { Home } from './home/Home';
import type { PlaceHandle, PlainScreen } from './frame/place';
import { NoteScreen } from './notes/NoteScreen';
import { PageScreen } from './pages/PageScreen';
import { RevisionPicker } from './revision/RevisionPicker';
import { RevisionSession } from './revision/RevisionSession';
import { Placeholder } from './screens/Placeholder';
import { FirstSync } from './storageScreens/FirstSync';
import { NoStorageBanner } from './storageScreens/NoStorageBanner';
import { SignOutButton } from './storageScreens/SignOut';
import { AllNotesWithSuggestions } from './suggestions/DeckSuggestion';
import { ManageTags } from './tags/ManageTags';

const at = (screen: PlainScreen): PlaceHandle => ({ place: () => ({ screen }) });

// The screens inside the sidebar and top bar. v2 has no Decks page: the sidebar lists the decks.
export const screens: RouteObject[] = [
  { index: true, handle: at('home'), element: <Home /> },
  { path: 'revision', handle: at('revision'), element: <RevisionPicker /> },
  { path: 'notes', handle: at('notes'), element: <AllNotesWithSuggestions headerActions={<ManageTags />} /> },
  { path: 'notes/new', handle: at('new-note'), element: <NoteScreen /> },
  {
    path: 'notes/:noteId',
    handle: { place: (params) => ({ screen: 'note', noteId: params.noteId! }) } satisfies PlaceHandle,
    element: <NoteScreen />,
  },
  { path: 'connections', handle: at('connections'), element: <Placeholder title="Connections" /> },
  { path: 'archive', handle: at('archive'), element: <Archive /> },
  {
    path: 'decks/:deckId',
    handle: { place: (params) => ({ screen: 'deck', deckId: params.deckId! }) } satisfies PlaceHandle,
    element: <DeckScreen />,
  },
  { path: 'pages/new', handle: { place: () => ({ screen: 'new-page' }) } satisfies PlaceHandle, element: <PageScreen /> },
  {
    path: 'pages/:parentId/new',
    handle: { place: (params) => ({ screen: 'new-page', parentId: params.parentId! }) } satisfies PlaceHandle,
    element: <PageScreen />,
  },
  {
    path: 'pages/:pageId',
    handle: { place: (params) => ({ screen: 'page', pageId: params.pageId! }) } satisfies PlaceHandle,
    element: <PageScreen />,
  },
  {
    path: 'settings',
    handle: at('settings'),
    element: (
      <Placeholder title="Settings">
        <SignOutButton />
      </Placeholder>
    ),
  },
  { path: '*', handle: at('not-found'), element: <Placeholder title="Not found" /> },
];

export const routes: RouteObject[] = [
  {
    element: <NoStorageBanner />,
    children: [
      { path: '/login', element: <SignIn /> },
      { path: '/auth', element: <ExtensionSignIn /> },
      {
        element: <RequireSignIn />,
        children: [
          {
            element: <FirstSync />,
            children: [
              { path: '/', element: <AppLayout />, children: screens },
              { path: '/revision/session', element: <RevisionSession /> },
            ],
          },
        ],
      },
      { path: '/gallery', element: <ComponentGallery /> },
    ],
  },
];
