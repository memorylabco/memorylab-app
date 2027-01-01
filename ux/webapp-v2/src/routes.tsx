import { Navigate, type RouteObject } from 'react-router';
import { Archive } from './archive/Archive';
import { ExtensionSignIn } from './auth/ExtensionSignIn';
import { RequireSignIn } from './auth/RequireSignIn';
import { SignIn } from './auth/SignIn';
import { Connections } from './connections/Connections';
import { AppLayout } from './frame/AppLayout';
import { DeckScreen } from './decks/DeckScreen';
import { Home } from './home/Home';
import type { PlaceHandle, PlainScreen } from './frame/place';
import { KeepVisits } from './frame/visits';
import { NoteScreen } from './notes/NoteScreen';
import { Onboarding } from './onboarding/Onboarding';
import { PageScreen } from './pages/PageScreen';
import { PhoneBrowser } from './phoneBrowser/PhoneBrowser';
import { RevisionPicker } from './revision/RevisionPicker';
import { RevisionSession } from './revision/RevisionSession';
import { Placeholder } from './screens/Placeholder';
import { SettingsOverScreen } from './settings/Settings';
import { FirstSync } from './storageScreens/FirstSync';
import { NoStorageBanner } from './storageScreens/NoStorageBanner';
import { AllNotesWithSuggestions } from './suggestions/DeckSuggestion';
import { ManageTags } from './tags/ManageTags';
import { OutOfDate } from './update/OutOfDate';
import { V1Leftovers } from './v1Leftovers/V1Leftovers';

// Imported on demand, as a stylesheet imported at the top stays in a build that never uses it.
const developmentPages: RouteObject[] = import.meta.env.DEV
  ? [{ path: '/gallery', lazy: async () => ({ Component: (await import('./ComponentGallery')).ComponentGallery }) }]
  : [];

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
  { path: 'connections', handle: at('connections'), element: <Connections /> },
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
  // Settings itself is drawn over every screen, and over Home on a visit to its address.
  { path: 'settings', handle: at('home'), element: <Home /> },
  { path: '*', handle: at('not-found'), element: <Placeholder title="Not found" /> },
];

export const routes: RouteObject[] = [
  {
    element: (
      <OutOfDate>
        <NoStorageBanner />
      </OutOfDate>
    ),
    children: [
      { path: '/login', element: <SignIn /> },
      { path: '/auth', element: <ExtensionSignIn /> },
      // Addresses only v1 served, kept for bookmarks and links to them.
      { path: '/discover', element: <Navigate to="/" replace /> },
      { path: '/pages/:pageId/:view', element: <Navigate to=".." relative="path" replace /> },
      {
        element: <RequireSignIn />,
        children: [
          {
            element: <PhoneBrowser />,
            children: [
              {
                element: <KeepVisits />,
                children: [
                  {
                    element: <FirstSync />,
                    children: [
                      {
                        element: <V1Leftovers />,
                        children: [
                          {
                            element: <Onboarding />,
                            children: [
                              {
                                element: <SettingsOverScreen />,
                                children: [
                                  { path: '/', element: <AppLayout />, children: screens },
                                  { path: '/revision/session', element: <RevisionSession /> },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      ...developmentPages,
    ],
  },
];
