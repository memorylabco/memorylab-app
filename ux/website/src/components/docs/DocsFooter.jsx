import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../theme';
import ClosingCTA from '../landing/components/ClosingCTA';
import Footer from '../landing/components/Footer';

const DocsFooter = () => (
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <ClosingCTA />
    <Footer />
  </ThemeProvider>
);

export default DocsFooter;
