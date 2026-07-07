import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import Header from '../landing/components/Header';

const DocsHeader = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <Header />
  </ThemeProvider>
);

export default DocsHeader;
