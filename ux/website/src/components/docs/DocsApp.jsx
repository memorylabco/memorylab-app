import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import { NoteModalProvider } from '@shared/contexts/NoteModalContext';
import { ContentProvider } from '@shared/contexts/ContentContext';
import DocsLayout from './DocsLayout';
import DashboardChartDoc from './content/DashboardChartDoc';
import CreateNoteDoc from './content/CreateNoteDoc';
import LinkingNotesDoc from './content/LinkingNotesDoc';
import TopicDoc from './content/TopicDoc';
import DeckDoc from './content/DeckDoc';
import TagsDoc from './content/TagsDoc';
import ConnectionsDoc from './content/ConnectionsDoc';

const CONTENT = {
  '/docs': DashboardChartDoc,
  '/docs/create-note': CreateNoteDoc,
  '/docs/linking-notes': LinkingNotesDoc,
  '/docs/connections': ConnectionsDoc,
  '/docs/library/topic': TopicDoc,
  '/docs/library/deck': DeckDoc,
  '/docs/library/tags': TagsDoc,
};

const DocsApp = () => {
  const path = typeof window !== 'undefined' ? window.location.pathname : '/docs';
  const Content = CONTENT[path] ?? DashboardChartDoc;
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <ContentProvider>
        <NoteModalProvider>
          <DocsLayout>
            <Content />
          </DocsLayout>
        </NoteModalProvider>
      </ContentProvider>
    </ThemeProvider>
  );
};

export default DocsApp;
