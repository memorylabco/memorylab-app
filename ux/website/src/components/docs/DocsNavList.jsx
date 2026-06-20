import React from 'react';
import { Box, Typography, List, ListItemButton, ListItemText } from '@mui/material';
import { DOCS_NAV } from './docsNav';

export const DOCS_NAV_SECTIONS = [
  {
    section: 'Overview',
    items: [{ label: 'Introduction', href: '/docs' }],
  },
  ...DOCS_NAV,
];

const NavItems = ({ items, current, onNavigate }) => (
  <List dense disablePadding>
    {items.map((item) => {
      const active = current === item.href;
      return (
        <ListItemButton
          key={item.href}
          component="a"
          href={item.href}
          selected={active}
          onClick={onNavigate}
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

const DocsNavList = ({ current, onNavigate }) => (
  <>
    {DOCS_NAV_SECTIONS.map((group) => (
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

        {group.items && <NavItems items={group.items} current={current} onNavigate={onNavigate} />}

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
            <NavItems items={sub.items} current={current} onNavigate={onNavigate} />
          </Box>
        ))}
      </Box>
    ))}
  </>
);

export default DocsNavList;
