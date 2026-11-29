import React, { createContext, useContext, useState, useCallback } from 'react';

const NoteModalContext = createContext(null);

export const NoteModalProvider = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [modalConfig, setModalConfig] = useState(null);
  // Full navigation stack of note IDs. First entry = initial note, subsequent = linked notes.
  const [noteStack, setNoteStack] = useState([]);

  const openNoteModal = useCallback(({
    title = "Edit Note & Exercises",
    note = {},
    initialTab = 'quicknote',
    onSubmit,
    initialTitle = '',
    sourceNoteId = null,
  }) => {
    setModalConfig({ title, initialTab, onSubmit, initialTitle, sourceNoteId });
    setNoteStack(note?.id ? [note.id] : []);
    setIsOpen(true);
  }, []);

  const closeNoteModal = useCallback(() => {
    setIsOpen(false);
    setTimeout(() => {
      setModalConfig(null);
      setNoteStack([]);
    }, 300);
  }, []);

  const pushNote = useCallback((noteId) => {
    setNoteStack(prev => [...prev, noteId]);
  }, []);

  const popNote = useCallback(() => {
    setNoteStack(prev => prev.slice(0, -1));
  }, []);

  return (
    <NoteModalContext.Provider
      value={{
        isOpen,
        modalConfig,
        noteStack,
        openNoteModal,
        closeNoteModal,
        pushNote,
        popNote,
      }}
    >
      {children}
    </NoteModalContext.Provider>
  );
};

export const useNoteModal = () => {
  const context = useContext(NoteModalContext);
  if (!context) {
    return {
      isOpen: false,
      modalConfig: null,
      noteStack: [],
      openNoteModal: () => {},
      closeNoteModal: () => {},
      pushNote: () => {},
      popNote: () => {},
    };
  }
  return context;
};

export default NoteModalContext;
