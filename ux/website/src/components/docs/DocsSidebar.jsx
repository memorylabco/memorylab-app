import React from 'react';
import { Box } from '@mui/material';
import DocsNavList from './DocsNavList';

const DocsSidebar = () => {
  const current = typeof window !== 'undefined' ? window.location.pathname : '';

  return (
    <Box
      component="nav"
      sx={{
        width: 220,
        flexShrink: 0,
        borderRight: '1px solid',
        borderColor: 'divider',
        pr: 2,
        display: { xs: 'none', md: 'block' },
      }}
    >
      <DocsNavList current={current} />
    </Box>
  );
};

export default DocsSidebar;
