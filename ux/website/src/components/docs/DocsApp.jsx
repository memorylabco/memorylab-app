import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import DocsLayout from './DocsLayout';
import DashboardChartDoc from './content/DashboardChartDoc';

const DocsApp = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <DocsLayout>
      <DashboardChartDoc />
    </DocsLayout>
  </ThemeProvider>
);

export default DocsApp;
