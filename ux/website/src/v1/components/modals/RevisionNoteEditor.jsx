import React, { useState, useEffect, useRef } from 'react';
import {
  Box,
  Tabs,
  Tab,
  IconButton,
  Alert,
  Dialog,
  Button,
  Typography,
} from '@mui/material';
import NoteIcon from '@mui/icons-material/NotesOutlined';
import FlashcardIcon from '@mui/icons-material/StyleOutlined';
import ClozeIcon from '@mui/icons-material/HelpCenterOutlined';
import AddIcon from '@mui/icons-material/Add';
import AutofillIcon from '@mui/icons-material/ContentCopyOutlined';

// Import refactored input components
import QuickNoteInput, { MAX_NOTE_LENGTH, shouldShowCounter, getCounterColor } from '../input/quicknote/QuickNoteInput';
import FlashcardInput from '../input/flashcard/FlashcardInput';
import ClozeInput from '../input/cloze/ClozeInput';
import NoteInputActionBar from '../input/actionBar/NoteInputActionBar';
import FlashcardPreviewModal from '../input/flashcard/FlashcardPreviewModal';
import DetailedDropdownMenuView from '../dropdown/DetailedDropdownMenuView';
import NoteLinkSearchPopover from '../deck/NoteLinkSearchPopover';
import RevisionNoteModal from './RevisionNoteModal';
import { NoteModalProvider } from '../../contexts/NoteModalContext';
import useNoteLinking from '../../hooks/useNoteLinking';

import { stripNoteLinks } from '../../utils/content-formatter/custom';

// Converts editor content to plain text suitable for flashcard/cloze fields:
// strips HTML tags and replaces [[noteId|displayText]] with displayText.
const toPlainText = (content) => {
  if (!content) return '';
  const withNewlines = content
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n');
  const withoutHtml = withNewlines.replace(/<[^>]*>/g, '').replace(/[ \t]+/g, ' ');
  const normalized = withoutHtml.replace(/\n{2,}/g, '\n').trim();
  return stripNoteLinks(normalized);
};

/**
 * RevisionNoteEditor - Editor component for creating/editing all exercise types
 * Separated from modal wrapper to allow reuse in different contexts (modals, inline editors, etc.)
 * Manages all three input types (QuickNote, Flashcard, Cloze) as a single form
 *
 * @param {Object} props
 * @param {Object} props.initialContent - Initial content object
 * @param {String} props.initialTab - Initial tab to show: 'quicknote', 'flashcard', 'cloze' (default: 'quicknote')
 * @param {Array} props.availableTags - Available tags for selection
 * @param {Function} props.onCreateTag - Callback to create new tag
 * @param {Function} props.onSubmit - Callback when content is submitted (receives all form data)
 * @param {Boolean} props.isSubmitting - Whether form is currently submitting
 */
const RevisionNoteEditor = ({
  initialContent = {},
  initialTab = 'quicknote',
  availableTags = [],
  onCreateTag,
  onSubmit,
  isSubmitting = false,
  onDirtyChange,
  onNoteLinkClick: onNoteLinkClickOverride,
  pendingAction,
  onExecuteAction,
  onCancelAction,
}) => {
  // Determine which exercises are available - quicknote is always available
  const [availableExercises, setAvailableExercises] = useState(() => {
    const exercises = ['quicknote'];
    if (initialContent.flashcard?.front || initialContent.flashcard?.back) {
      exercises.push('flashcard');
    }
    if (initialContent.cloze?.text) {
      exercises.push('cloze');
    }
    // Ensure the initial tab is always present so Tabs value matches on first render
    if (initialTab && !exercises.includes(initialTab)) {
      exercises.push(initialTab);
    }
    return exercises;
  });

  // Determine initial tab
  const [activeTab, setActiveTab] = useState(initialTab);

  // Update active tab when initialTab prop changes and auto-add exercise if needed
  useEffect(() => {
    setActiveTab(initialTab);

    // If initialTab is not in available exercises, add it automatically
    if (initialTab && !availableExercises.includes(initialTab)) {
      setAvailableExercises(prev => {
        if (prev.includes(initialTab)) return prev;
        return [...prev, initialTab];
      });
    }
  }, [initialTab]);

  // Form state
  const [formData, setFormData] = useState({
    // QuickNote fields
    title: initialContent.title || '',
    content: initialContent.content || '',
    tags: initialContent.tags || [],

    // Flashcard fields
    flashcard: {
      front: initialContent.flashcard?.front || '',
      back: initialContent.flashcard?.back || '',
      hint: initialContent.flashcard?.hint || ''
    },

    // Cloze fields
    cloze: {
      title: initialContent.cloze?.title || '',
      text: initialContent.cloze?.text || ''
    }
  });

  // Common state
  const [isDirty, setIsDirty] = useState(false);
  const [tagError, setTagError] = useState(null);
  const [showHint, setShowHint] = useState(!!initialContent.flashcard?.hint);
  const [quickNoteEditor, setQuickNoteEditor] = useState(null);
  const quickNoteEditorRef = useRef(null);
  const [showFlashcardPreview, setShowFlashcardPreview] = useState(false);
  const [addExerciseAnchor, setAddExerciseAnchor] = useState(null);

  const {
    noteLinkState,
    wikiQuery,
    wikiFilteredNotes,
    wikiSelectedIndex,
    createNoteQuery,
    handleNoteLinkStart,
    handleNoteLinkUpdate,
    handleNoteLinkExit,
    handleNoteLinkSelect,
    handleNoteLinkKeyDown,
    handleNoteLinkClick,
    handleNoteLinkCreateRequest,
    handleCreateLinkedNoteSubmit,
    handleNoteLinkCreateCancel,
    setWikiSelectedIndex,
  } = useNoteLinking();

  const handleLinkNote = () => {
    const editor = quickNoteEditorRef.current;
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const selectedText = empty ? '' : editor.state.doc.textBetween(from, to);
    editor.commands.insertWikiLink(selectedText);
  };

  // Handle keyboard shortcuts (Ctrl+S or Ctrl+Enter to submit)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault();
        handleSubmit();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [formData]);

  const handleEditorReady = (editor) => {
    quickNoteEditorRef.current = editor;
    setQuickNoteEditor(editor);
  };

  const handleTabChange = (_event, newValue) => {
    setActiveTab(newValue);
    if (newValue !== 'quicknote') { quickNoteEditorRef.current = null; setQuickNoteEditor(null); }
  };

  // Handle adding new exercise type
  const handleAddExercise = (exerciseType) => {
    if (!availableExercises.includes(exerciseType)) {
      setAvailableExercises(prev => [...prev, exerciseType]);
      setActiveTab(exerciseType);
    }
    setAddExerciseAnchor(null);
  };

  const markDirty = () => { setIsDirty(true); onDirtyChange?.(true); };
  const markClean = () => { setIsDirty(false); onDirtyChange?.(false); };

  // Update fields
  const handleQuickNoteChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    markDirty();
  };

  const handleFlashcardChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      flashcard: { ...prev.flashcard, [field]: value }
    }));
    markDirty();
  };

  const handleClozeChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      cloze: { ...prev.cloze, [field]: value }
    }));
    markDirty();
  };

  const handleTagsChange = (tags) => {
    setFormData(prev => ({ ...prev, tags }));
    markDirty();
  };

  const handleCreateTag = async (tagName) => {
    if (onCreateTag) {
      try {
        setTagError(null);
        await onCreateTag({ name: tagName });
      } catch (error) {
        let errorMessage = 'Failed to create tag';
        if (error?.data?.error) errorMessage = error.data.error;
        else if (error?.error) errorMessage = error.error;
        else if (error?.message) errorMessage = error.message;
        setTagError(errorMessage);
        throw error;
      }
    }
  };

  const handleClearTagError = () => {
    setTagError(null);
  };

  const canSubmit = () => {
    // QuickNote content is required
    if (!formData.content?.trim()) return false;

    // Flashcard validation
    const hasFlashcardInput = formData.flashcard.front?.trim() || formData.flashcard.back?.trim();
    if (hasFlashcardInput) {
      if (!formData.flashcard.front?.trim() || !formData.flashcard.back?.trim()) {
        return false;
      }
    }

    // Cloze validation
    const hasClozeInput = formData.cloze.title?.trim() || formData.cloze.text?.trim();
    if (hasClozeInput) {
      const clozeRegex = /\{\{([^}]+)\}\}/g;
      const clozeMatches = formData.cloze.text?.match(clozeRegex);
      if (!formData.cloze.text?.trim() || !clozeMatches || clozeMatches.length === 0) {
        return false;
      }
    }

    return true;
  };

  const handleSubmit = async (keepOpen = false) => {
    if (canSubmit() && onSubmit && !isSubmitting) {
      const hasFlashcardInput = formData.flashcard.front?.trim() || formData.flashcard.back?.trim();
      const flashcard = hasFlashcardInput ? formData.flashcard : undefined;

      const hasClozeInput = formData.cloze.title?.trim() || formData.cloze.text?.trim();
      let cloze = undefined;
      if (hasClozeInput) {
        const clozeRegex = /\{\{([^}]+)\}\}/g;
        const answers = [];
        let match;
        while ((match = clozeRegex.exec(formData.cloze.text)) !== null) {
          answers.push(match[1].trim());
        }

        cloze = {
          title: formData.cloze.title,
          text: formData.cloze.text,
          answers
        };
      }

      await onSubmit({
        title: formData.title,
        content: formData.content.trim(),
        tags: formData.tags,
        flashcard,
        cloze,
        exerciseType: activeTab
      }, keepOpen);
      markClean();
    }
  };

  useEffect(() => {
    if (!pendingAction) return;
    if (!isDirty) onExecuteAction?.(pendingAction);
  }, [pendingAction]);

  const handleSaveAndExecute = async () => {
    await handleSubmit(true);
    onExecuteAction?.(pendingAction);
  };

  const handleAutofillFlashcard = () => {
    setFormData(prev => ({
      ...prev,
      flashcard: {
        ...prev.flashcard,
        front: prev.title || '',
        back: toPlainText(prev.content)
      }
    }));
  };

  const handleSwapFlashcard = () => {
    setFormData(prev => ({
      ...prev,
      flashcard: {
        ...prev.flashcard,
        front: prev.flashcard.back || '',
        back: prev.flashcard.front || ''
      }
    }));
  };

  const handleAutofillCloze = () => {
    setFormData(prev => ({
      ...prev,
      cloze: {
        title: prev.title || '',
        text: toPlainText(prev.content)
      }
    }));
  };

  // Render character counter
  const renderCharacterCounter = () => {
    let currentLength = 0;
    if (activeTab === 'quicknote') {
      currentLength = formData.content.length;
    } else if (activeTab === 'cloze') {
      currentLength = formData.cloze.text.length;
    } else {
      return null;
    }

    if (!shouldShowCounter(currentLength, MAX_NOTE_LENGTH)) {
      return null;
    }

    return (
      <Box
        component="span"
        sx={{
          color: getCounterColor(currentLength, MAX_NOTE_LENGTH),
          fontSize: '0.75rem',
          fontWeight: currentLength >= (MAX_NOTE_LENGTH * 0.95) ? 'bold' : 'normal',
          mr: 1
        }}
      >
        {currentLength}/{MAX_NOTE_LENGTH}
      </Box>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Exercise Type Tabs */}
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 1, px: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <Tabs
            value={activeTab}
            onChange={handleTabChange}
            aria-label="exercise type tabs"
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
            sx={{ minHeight: 48 }}
          >
            {availableExercises.includes('quicknote') && (
              <Tab
                label="Revision"
                icon={<NoteIcon sx={{ fontSize: '1.2rem' }} />}
                iconPosition="start"
                value="quicknote"
                sx={{ textTransform: 'none', minHeight: 48, paddingY: 0 }}
              />
            )}
            {availableExercises.includes('flashcard') && (
              <Tab
                label="Flashcard"
                icon={<FlashcardIcon sx={{ fontSize: '1.2rem' }} />}
                iconPosition="start"
                value="flashcard"
                sx={{ textTransform: 'none', minHeight: 48, paddingY: 0 }}
              />
            )}
            {availableExercises.includes('cloze') && (
              <Tab
                label="Cloze"
                icon={<ClozeIcon sx={{ fontSize: '1.2rem' }} />}
                iconPosition="start"
                value="cloze"
                sx={{ textTransform: 'none', minHeight: 48, paddingY: 0 }}
              />
            )}
          </Tabs>

          {/* Add Exercise Button */}
          {availableExercises.length < 3 && (
            <Box sx={{ display: 'flex', alignItems: 'center', ml: 0.5 }}>
              <IconButton
                size="small"
                onClick={(e) => setAddExerciseAnchor(e.currentTarget)}
                sx={{
                  color: 'primary.main',
                  borderRadius: '50%',
                  '&:hover': {
                    bgcolor: 'action.hover'
                  }
                }}
              >
                <AddIcon fontSize="small" />
              </IconButton>
            </Box>
          )}
        </Box>
      </Box>

      {/* Tip Messages */}
      {activeTab === 'flashcard' && !formData.flashcard.front?.trim() && !formData.flashcard.back?.trim() && (
        <Box sx={{ px: 2, pt: 1 }}>
          <Alert
            severity="info"
            sx={{
              fontSize: '0.875rem',
              backgroundColor: 'rgb(254, 215, 170)',
              color: 'text.secondary',
              '& .MuiAlert-icon': {
                color: 'primary.main'
              }
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
              Creating a new flashcard. Click the
              <AutofillIcon
                onClick={handleAutofillFlashcard}
                sx={{
                  fontSize: '1rem',
                  mx: 0.25,
                  flexShrink: 0,
                  cursor: 'pointer',
                  '&:hover': {
                    color: 'primary.main'
                  }
                }}
              />
              icon to copy content from your note.
            </Box>
          </Alert>
        </Box>
      )}
      {activeTab === 'cloze' && !formData.cloze.text?.trim() && (
        <Box sx={{ px: 2, pt: 1 }}>
          <Alert
            severity="info"
            sx={{
              fontSize: '0.875rem',
              backgroundColor: 'rgb(254, 215, 170)',
              color: 'text.secondary',
              '& .MuiAlert-icon': {
                color: 'primary.main'
              }
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
              Creating a new cloze exercise. Click the
              <AutofillIcon
                onClick={handleAutofillCloze}
                sx={{
                  fontSize: '1rem',
                  mx: 0.25,
                  flexShrink: 0,
                  cursor: 'pointer',
                  '&:hover': {
                    color: 'primary.main'
                  }
                }}
              />
              icon to copy content from your note.
            </Box>
          </Alert>
        </Box>
      )}

      {/* Content Area */}
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        {activeTab === 'quicknote' && (
          <QuickNoteInput
            title={formData.title}
            content={formData.content}
            onTitleChange={(value) => handleQuickNoteChange('title', value)}
            onContentChange={(value) => handleQuickNoteChange('content', value)}
            onEditorReady={handleEditorReady}
            onNoteLinkStart={handleNoteLinkStart}
            onNoteLinkUpdate={handleNoteLinkUpdate}
            onNoteLinkExit={handleNoteLinkExit}
            onNoteLinkKeyDown={noteLinkState ? handleNoteLinkKeyDown : null}
            onNoteLinkClick={onNoteLinkClickOverride ?? handleNoteLinkClick}
          />
        )}

        {activeTab === 'flashcard' && (
          <FlashcardInput
            flashcard={formData.flashcard}
            onFlashcardChange={handleFlashcardChange}
            showHintInput={showHint}
          />
        )}

        {activeTab === 'cloze' && (
          <ClozeInput
            clozeTitle={formData.cloze.title}
            clozeText={formData.cloze.text}
            onClozeChange={handleClozeChange}
          />
        )}
      </Box>

      {/* Action Bar */}
      <Box>
        <NoteInputActionBar
          mode={activeTab}
          editor={quickNoteEditor}
          onLinkNote={activeTab === 'quicknote' ? handleLinkNote : null}
          selectedTags={formData.tags}
          onTagsChange={handleTagsChange}
          availableTags={availableTags}
          onCreateTag={handleCreateTag}
          tagError={tagError}
          onClearTagError={handleClearTagError}
          showAutofill={
            (activeTab === 'flashcard' && !formData.flashcard.front?.trim() && !formData.flashcard.back?.trim()) ||
            (activeTab === 'cloze' && !formData.cloze.title?.trim() && !formData.cloze.text?.trim())
          }
          onAutofill={activeTab === 'flashcard' ? handleAutofillFlashcard : (activeTab === 'cloze' ? handleAutofillCloze : undefined)}
          onSwap={activeTab === 'flashcard' ? handleSwapFlashcard : undefined}
          onPreview={activeTab === 'flashcard' ? () => setShowFlashcardPreview(true) : undefined}
          showHint={showHint}
          onToggleHint={activeTab === 'flashcard' ? () => setShowHint(v => !v) : undefined}
          onSubmit={() => handleSubmit()}
          isSubmitDisabled={!canSubmit() || isSubmitting}
          isSubmitting={isSubmitting}
          submitTooltip="Save note"
          characterCounter={renderCharacterCounter()}
        />
      </Box>

      {/* Preview Modal */}
      <FlashcardPreviewModal
        open={showFlashcardPreview}
        onClose={() => setShowFlashcardPreview(false)}
        flashcardData={formData.flashcard}
      />

      <NoteLinkSearchPopover
        open={!!noteLinkState}
        anchorEl={noteLinkState?.anchorEl}
        filteredNotes={wikiFilteredNotes}
        selectedIndex={wikiSelectedIndex}
        onHover={setWikiSelectedIndex}
        onSelect={handleNoteLinkSelect}
        onClose={handleNoteLinkExit}
        wikiQuery={wikiQuery}
        onCreateNote={handleNoteLinkCreateRequest}
      />

      {createNoteQuery != null && (
        <NoteModalProvider>
          <RevisionNoteModal
            open={true}
            onClose={handleNoteLinkCreateCancel}
            onSubmit={(data, keepOpen) => handleCreateLinkedNoteSubmit(data, quickNoteEditorRef.current, keepOpen)}
            initialTitle={createNoteQuery}
            title="Create New Note"
            availableTags={availableTags}
            onCreateTag={onCreateTag}
          />
        </NoteModalProvider>
      )}

      {/* Unsaved Changes Dialog */}
      <Dialog open={!!pendingAction && isDirty} onClose={onCancelAction}>
        <Box sx={{ p: 3, minWidth: 320 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>Unsaved changes</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            You have unsaved changes that will be lost. Are you sure you want to continue?
          </Typography>
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
            <Button onClick={() => { onExecuteAction?.(pendingAction); }} color="error" variant="outlined">
              Discard
            </Button>
            <Button onClick={handleSaveAndExecute} variant="contained">
              Save
            </Button>
          </Box>
        </Box>
      </Dialog>

      {/* Add Exercise Menu */}
      <DetailedDropdownMenuView
        open={Boolean(addExerciseAnchor)}
        anchorEl={addExerciseAnchor}
        onClose={() => setAddExerciseAnchor(null)}
        items={[
          ...(!availableExercises.includes('flashcard') ? [{
            id: 'flashcard',
            title: 'Flashcard',
            subtitle: 'Question and answer format for active recall',
            icon: <FlashcardIcon />,
            onClick: () => handleAddExercise('flashcard')
          }] : []),
          ...(!availableExercises.includes('cloze') ? [{
            id: 'cloze',
            title: 'Cloze',
            subtitle: 'Fill-in-the-blank exercises with {{ hidden }} text',
            icon: <ClozeIcon />,
            onClick: () => handleAddExercise('cloze')
          }] : [])
        ]}
        minWidth={280}
      />
    </Box>
  );
};

export default RevisionNoteEditor;
