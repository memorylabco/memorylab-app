import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import { NoteModalProvider } from '@shared/contexts/NoteModalContext';
import { ContentProvider } from '@shared/contexts/ContentContext';
import { NotificationProvider } from '@shared/components/notification/NotificationContext';
import DocsLayout from './DocsLayout';
import OutlineDoc from './content/OutlineDoc';
import DashboardChartDoc from './content/DashboardChartDoc';
import CreateNoteDoc from './content/CreateNoteDoc';
import LinkingNotesDoc from './content/LinkingNotesDoc';
import TopicDoc from './content/TopicDoc';
import DeckDoc from './content/DeckDoc';
import TagsDoc from './content/TagsDoc';
import ConnectionsDoc from './content/ConnectionsDoc';
import RevisionDoc from './content/RevisionDoc';
import SpacedRepetitionDoc from './content/SpacedRepetitionDoc';
import FlashcardDoc from './content/FlashcardDoc';
import ClozeDoc from './content/ClozeDoc';
import RevisionRemindersDoc from './content/RevisionRemindersDoc';
import AIAssistantDoc from './content/AIAssistantDoc';

const CONTENT = {
  '/docs': OutlineDoc,
  '/docs/progress': DashboardChartDoc,
  '/docs/create-note': CreateNoteDoc,
  '/docs/link-notes': LinkingNotesDoc,
  '/docs/connections': ConnectionsDoc,
  '/docs/revise': RevisionDoc,
  '/docs/spaced-repetition': SpacedRepetitionDoc,
  '/docs/flashcards': FlashcardDoc,
  '/docs/cloze': ClozeDoc,
  '/docs/revision-reminders': RevisionRemindersDoc,
  '/docs/ai-companion': AIAssistantDoc,
  '/docs/library/topic': TopicDoc,
  '/docs/library/deck': DeckDoc,
  '/docs/library/tags': TagsDoc,
};

const DocsApp = ({ pathname }) => {
  const path = pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/docs');
  const Content = CONTENT[path] ?? OutlineDoc;
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <NotificationProvider>
        <ContentProvider>
          <NoteModalProvider>
            <DocsLayout>
              <Content />
            </DocsLayout>
          </NoteModalProvider>
        </ContentProvider>
      </NotificationProvider>
    </ThemeProvider>
  );
};

export default DocsApp;
