import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import DocsLayout from './DocsLayout';
import DashboardChartDoc from './content/DashboardChartDoc';
import LinkingNotesDoc from './content/LinkingNotesDoc';

const CONTENT = {
  '/docs': DashboardChartDoc,
  '/docs/linking-notes': LinkingNotesDoc,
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
