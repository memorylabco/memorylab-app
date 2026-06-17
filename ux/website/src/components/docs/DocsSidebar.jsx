import React from 'react';
import { Box, Typography, List, ListItemButton, ListItemText } from '@mui/material';

const NAV = [
  {
    section: 'Capture',
    items: [
      { label: 'Create Note', href: '/docs/create-note' },
      { label: 'Linking Notes', href: '/docs/linking-notes' },
    ],
  },
  {
    section: 'Revise',
    items: [
      { label: 'Revision', href: '/docs/revise' },
      { label: 'Algorithm', href: '/docs/spaced-repetition' },
    ],
  },
  {
    section: 'Organize',
    items: [
      { label: 'Topics', href: '/docs/library/topic' },
      { label: 'Decks', href: '/docs/library/deck' },
      { label: 'Tags', href: '/docs/library/tags' },
    ],
  },
  {
    section: 'Tools',
    items: [
      { label: 'Progress Chart', href: '/docs' },
      { label: 'Connections', href: '/docs/connections' },
    ],
  },
];

const NavItems = ({ items, current }) => (
  <List dense disablePadding>
    {items.map((item) => {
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
);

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

          {group.items && <NavItems items={group.items} current={current} />}

          {group.subsections && group.subsections.map((sub) => (
            <Box key={sub.label} sx={{ mt: 1 }}>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.disabled',
                  px: 1,
                  display: 'block',
                  mb: 0.25,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                }}
              >
                {sub.label}
              </Typography>
              <NavItems items={sub.items} current={current} />
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  );
};

export default DocsSidebar;
