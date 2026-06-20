import React from 'react';
import { Box, Drawer, List, ListItemButton, ListItemText, Divider, IconButton } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DocsNavList from '../../docs/DocsNavList';

const MAIN_NAV = [
  { label: 'Home', href: '/' },
  { label: 'Docs', href: '/docs' },
];

const MobileNavDrawer = ({ open, onClose }) => {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
  const onDocsPage = pathname.startsWith('/docs');

  return (
    <Drawer anchor="left" open={open} onClose={onClose}>
      <Box sx={{ width: 260, pt: 1, px: 1 }} role="presentation">
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
          <IconButton onClick={onClose} aria-label="Close menu" size="small">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        <List dense disablePadding sx={{ mb: onDocsPage ? 2 : 0 }}>
          {MAIN_NAV.map((item) => (
            <ListItemButton
              key={item.href}
              component="a"
              href={item.href}
              selected={pathname === item.href}
              onClick={onClose}
              sx={{ borderRadius: 1 }}
            >
              <ListItemText
                primary={item.label}
                primaryTypographyProps={{ variant: 'body1', fontWeight: 500 }}
              />
            </ListItemButton>
          ))}
        </List>

        {onDocsPage && (
          <>
            <Divider sx={{ mb: 2 }} />
            <DocsNavList current={pathname} onNavigate={onClose} />
          </>
        )}
      </Box>
    </Drawer>
  );
};

export default MobileNavDrawer;
