import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import DocsLayout from './DocsLayout';
import DashboardChartDoc from './content/DashboardChartDoc';
import LinkingNotesDoc from './content/LinkingNotesDoc';
import TopicDoc from './content/TopicDoc';
import DeckDoc from './content/DeckDoc';
import TagsDoc from './content/TagsDoc';

const CONTENT = {
  '/docs': DashboardChartDoc,
  '/docs/linking-notes': LinkingNotesDoc,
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
      <DocsLayout>
        <Content />
      </DocsLayout>
    </ThemeProvider>
  );
};

export default DocsApp;
