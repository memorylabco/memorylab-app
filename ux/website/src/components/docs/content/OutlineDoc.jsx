import React from 'react';
import { Box, Typography, Card, CardContent } from '@mui/material';
import { DOCS_NAV } from '../docsNav';

const OutlineDoc = () => (
  <Box component="article">
    <Typography variant="h1" gutterBottom>
      Documentation
    </Typography>
    <Typography variant="body1" color="text.secondary" sx={{ mb: 5 }}>
      Learn how memory lab works.
    </Typography>

    {DOCS_NAV.map((group) => (
      <Box key={group.section} sx={{ mb: 5 }}>
        <Typography variant="h2" gutterBottom>
          {group.section}
        </Typography>
        <Box sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
          gap: 2,
        }}>
          {group.items.map((item) => (
            <Card key={item.href} elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px' }}>
              <CardContent
                component="a"
                href={item.href}
                sx={{ display: 'block', textDecoration: 'none', color: 'inherit' }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.5 }}>
                  {item.label}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {item.description}
                </Typography>
              </CardContent>
            </Card>
          ))}
        </Box>
      </Box>
    ))}
  </Box>
);

export default OutlineDoc;
