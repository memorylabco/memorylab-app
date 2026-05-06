import React from 'react';
import { Box, Container } from '@mui/material';
import Header from '../landing/components/Header';
import Footer from '../landing/components/Footer';
import ClosingCTA from '../landing/components/ClosingCTA';
import DocsSidebar from './DocsSidebar';

const DocsLayout = ({ children }) => (
  <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'hidden' }}>
    <Header />
    <Box sx={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
      <Container
        maxWidth="lg"
        sx={{
          display: 'flex',
          gap: 6,
          py: 6,
          alignItems: 'flex-start',
        }}
      >
        <DocsSidebar />
        <Box component="main" sx={{ flex: 1, minWidth: 0 }}>
          {children}
        </Box>
      </Container>
      <ClosingCTA />
      <Footer />
    </Box>
  </Box>
);

export default DocsLayout;
