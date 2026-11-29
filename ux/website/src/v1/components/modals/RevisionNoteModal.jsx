import React, { useState } from 'react';
import BaseModal from './BaseModal';
import RevisionNoteEditor from './RevisionNoteEditor';
import { useNoteModal } from '../../contexts/NoteModalContext';
import { useNotes } from '../../contexts/ContentContext';
import { useUpdateNote } from '../../offlineDb/content/useNotes';

/**
 * RevisionNoteModal - Modal wrapper for RevisionNoteEditor.
 * Navigation history is managed via NoteModalContext (noteStack).
 * Submit always calls onSubmit prop — caller decides upsert vs create.
 *
 * @param {Boolean}  props.open
 * @param {Function} props.onClose
 * @param {Function} props.onSubmit        - Called with form data on save
 * @param {String}   props.title
 * @param {String}   props.initialTab
 * @param {Array}    props.availableTags
 * @param {Function} props.onCreateTag
 * @param {Object}   [props.initialContent] - Prefilled { content, tags } for a not-yet-persisted
 *   note (e.g. reviewing an AI draft). Only used when there is no currentNoteId to load from RxDB.
 */
const RevisionNoteModal = ({
  open,
  onClose,
  onSubmit,
  title = 'Edit Note & Exercises',
  initialTab = 'quicknote',
  availableTags = [],
  onCreateTag,
  initialTitle = '',
  initialContent,
}) => {
  const { noteStack, pushNote, popNote } = useNoteModal();
  const { notes } = useNotes();
  const [updateNote] = useUpdateNote();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [newNoteTitle, setNewNoteTitle] = useState(initialTitle);

  const canGoBack = noteStack.length > 1;
  const currentNoteId = noteStack.at(-1);
  const currentNote = currentNoteId ? notes.find(n => n.id === currentNoteId) : null;

  const activeContent = currentNote
    ? {
        noteId: currentNote.id,
        title: currentNote.title || '',
        content: currentNote.content || '',
        tags: currentNote.tags || [],
        flashcard: currentNote.flashcard,
        cloze: currentNote.cloze,
      }
    : { title: newNoteTitle, content: initialContent?.content ?? '', tags: initialContent?.tags ?? [] };

  const activeTab = noteStack.length > 1 ? 'quicknote' : initialTab;

  const executeAction = (action) => {
    setPendingAction(null);
    if (action.type === 'close') {
      onClose?.();
    } else if (action.type === 'back') {
      setNewNoteTitle('');
      popNote();
    } else if (action.type === 'navigate') {
      setNewNoteTitle(action.noteId ? '' : (action.displayText || ''));
      pushNote(action.noteId);
    }
  };

  const handleClose = () => setPendingAction({ type: 'close' });
  const handleBack = () => setPendingAction({ type: 'back' });
  const handleNoteLinkClick = (noteId, displayText) => setPendingAction({ type: 'navigate', noteId, displayText });

  const handleWrappedSubmit = async (data, keepOpen = false) => {
    if (!onSubmit || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await onSubmit(data, keepOpen);
      if (!currentNoteId) {
        if (result?.id && newNoteTitle) {
          const previousNoteId = noteStack.at(-2);
          const previousNote = previousNoteId ? notes.find(n => n.id === previousNoteId) : null;
          if (previousNote?.content?.includes(`[[${newNoteTitle}]]`)) {
            await updateNote(previousNoteId, {
              content: previousNote.content.replaceAll(
                `[[${newNoteTitle}]]`,
                `[[${result.id}|${newNoteTitle}]]`
              ),
            });
          }
        }
        popNote();
        if (result?.id) pushNote(result.id);
      }
      if (!keepOpen) onClose?.();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <BaseModal
        open={open}
        onClose={handleClose}
        title={title}
        onGoBack={canGoBack ? handleBack : undefined}
      >
        <RevisionNoteEditor
          key={currentNoteId ?? noteStack.length}
          initialContent={activeContent}
          initialTab={activeTab}
          availableTags={availableTags}
          onCreateTag={onCreateTag}
          onSubmit={handleWrappedSubmit}
          isSubmitting={isSubmitting}
          onNoteLinkClick={handleNoteLinkClick}
          pendingAction={pendingAction}
          onExecuteAction={executeAction}
          onCancelAction={() => setPendingAction(null)}
        />
      </BaseModal>
    </>
  );
};

export default RevisionNoteModal;
