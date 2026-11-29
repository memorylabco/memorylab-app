import { createContext, useContext, useMemo } from 'react';
import { useNotes } from './ContentContext';
import { useCreateNote } from '../offlineDb/content/useNotes';

const NoteLinkingContext = createContext(null);

export const NoteLinkingProvider = ({ children }) => {
  const { notes } = useNotes();
  const [createNote] = useCreateNote();

  const value = useMemo(() => ({ notes, createNote }), [notes, createNote]);

  return (
    <NoteLinkingContext.Provider value={value}>
      {children}
    </NoteLinkingContext.Provider>
  );
};

// Returns null when no provider is mounted — callers handle gracefully.
export const useNoteLinkingContext = () => useContext(NoteLinkingContext);
