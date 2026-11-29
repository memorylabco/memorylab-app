import { createContext, useContext, useMemo } from 'react';
import { useGetNotes, useGetArchivedNotes } from '../offlineDb/content/useNotes';
import { useGetTopics } from '../offlineDb/content/useTopics';
import { useGetDecks, useGetArchivedDecks } from '../offlineDb/content/useDeck';
import { useGetPages } from '../offlineDb/content/usePages';
import { useGetUserSettings } from '../offlineDb/content/useSettings';

const ContentContext = createContext(null);

export const ContentProvider = ({ children }) => {
  const { data: notes = [], isLoading: notesLoading } = useGetNotes();
  const { data: archivedNotes = [] } = useGetArchivedNotes();
  const { data: topics = [], isLoading: topicsLoading } = useGetTopics();
  const { data: decks = [], isLoading: decksLoading } = useGetDecks();
  const { data: archivedDecks = [], isLoading: archivedDecksLoading } = useGetArchivedDecks();
  const { data: pages = [], isLoading: pagesLoading } = useGetPages();
  const { data: settings = {}, isLoading: settingsLoading } = useGetUserSettings();

  // Derive the global tag list and per-tag note counts in a single pass over
  // all notes (active + archived), so tag management sees every tag — including
  // ones used only on archived notes. Cheap: one pass, memoized.
  const { tags, tagCounts } = useMemo(() => {
    const tagCounts = {};
    for (const note of [...notes, ...archivedNotes]) {
      for (const tag of note.tags ?? []) {
        tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
      }
    }
    return { tags: Object.keys(tagCounts).sort(), tagCounts };
  }, [notes, archivedNotes]);

  const value = useMemo(
    () => ({ notes, archivedNotes, tags, tagCounts, notesLoading, topics, topicsLoading, decks, decksLoading, archivedDecks, archivedDecksLoading, pages, pagesLoading, settings, settingsLoading }),
    [notes, archivedNotes, tags, tagCounts, notesLoading, topics, topicsLoading, decks, decksLoading, archivedDecks, archivedDecksLoading, pages, pagesLoading, settings, settingsLoading]
  );

  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>;
};

const useContentContext = () => {
  const ctx = useContext(ContentContext);
  if (!ctx) throw new Error('Must be used within ContentProvider');
  return ctx;
};

export const useNotes = () => {
  const { notes, notesLoading: isLoading } = useContentContext();
  return { notes, isLoading };
};

export const useArchivedNotes = () => {
  const { archivedNotes, notesLoading: isLoading } = useContentContext();
  return { archivedNotes, isLoading };
};

export const useTags = () => {
  const { tags, tagCounts, notesLoading: isLoading } = useContentContext();
  return { tags, tagCounts, isLoading };
};

export const useTopics = () => {
  const { topics, topicsLoading: isLoading } = useContentContext();
  return { topics, isLoading };
};

export const useDecks = () => {
  const { decks, decksLoading: isLoading } = useContentContext();
  return { decks, isLoading };
};

export const useArchivedDecks = () => {
  const { archivedDecks, archivedDecksLoading: isLoading } = useContentContext();
  return { archivedDecks, isLoading };
};

export const usePages = () => {
  const { pages, pagesLoading: isLoading } = useContentContext();
  return { pages, isLoading };
};

export const useSettings = () => {
  const { settings, settingsLoading: isLoading } = useContentContext();
  return { settings, isLoading };
};
