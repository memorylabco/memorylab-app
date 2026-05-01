import React from 'react';
import { Box, Typography, List, ListItemButton, ListItemText } from '@mui/material';

const NAV = [
  {
    section: 'Dashboard',
    items: [
      { label: 'Learning Progress Chart', href: '/docs' },
    ],
  },
  {
    section: 'Notes',
    items: [
      { label: 'Linking Notes', href: '/docs/linking-notes' },
    ],
  },
];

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
      {NAV.map((group) => (
        <Box key={group.section} sx={{ mb: 3 }}>
          <Typography
            variant="overline"
            sx={{
              color: 'text.secondary',
              px: 1,
              display: 'block',
              mb: 0.5,
            }}
          >
            {group.section}
          </Typography>
          <List dense disablePadding>
            {group.items.map((item) => {
              const active = current === item.href;
              return (
                <ListItemButton
                  key={item.href}
                  component="a"
                  href={item.href}
                  selected={active}
                  sx={{
                    borderRadius: 1,
                    py: 0.5,
                    '&.Mui-selected': {
                      bgcolor: 'primary.lighter',
                      color: 'primary.dark',
                    },
                    '&.Mui-selected:hover': {
                      bgcolor: 'primary.lighter',
                    },
                  }}
                >
                  <ListItemText
                    primary={item.label}
                    primaryTypographyProps={{ variant: 'body2' }}
                  />
                </ListItemButton>
              );
            })}
          </List>
        </Box>
      ))}
    </Box>
  );
};

export default DocsSidebar;
