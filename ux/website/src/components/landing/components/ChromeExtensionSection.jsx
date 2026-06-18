import React from 'react';
import { Box, Typography, Button } from '@mui/material';

const CHROME_STORE_URL = 'https://chromewebstore.google.com/detail/memorylabco/ghocgpchgoimajkinghlhhjcmbbdoiom?hl=en-GB&utm_source=ext_sidebar';

const BULLETS = [
  {
    label: 'Capture without switching tabs',
    body: 'The side panel lets you save a note without leaving the page you\'re reading.',
  },
  {
    label: 'Highlight to capture',
    body: 'Select any text on a page, right-click, and choose "Save to MemoryLab". Your AI companion turns it into a revision note instantly.',
  },
  {
    label: 'Enters your review schedule immediately',
    body: 'Every note captured feeds directly into spaced repetition, no manual sorting needed.',
  },
];

const ChromeExtensionSection = () => {
  return (
  <Box
    sx={{
      display: 'flex',
      flexDirection: { xs: 'column', md: 'row' },
      alignItems: { xs: 'stretch', md: 'center' },
      gap: { xs: 4, md: 6 },
      mt: 6,
    }}
  >
    {/* Left: bullets */}
    <Box sx={{ flex: '1 1 50%', textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {BULLETS.map(({ label, body }) => (
          <Box
            key={label}
            component="li"
            sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 2.5 }}
          >
            <Box
              sx={{
                mt: '5px',
                flexShrink: 0,
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: 'primary.main',
              }}
            />
            <Box>
              <Typography
                component="span"
                variant="h3"
                sx={{ color: '#333', display: 'block', mb: 0.5 }}
              >
                {label}
              </Typography>
              <Typography variant="body1" sx={{ color: '#666' }}>
                {body}
              </Typography>
            </Box>
          </Box>
        ))}
      </Box>
    </Box>

    {/* Right: extension icon + CTA */}
    <Box sx={{ flex: '1 1 50%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      {/* Extension icon badge */}
      <Box
        component="a"
        href={CHROME_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        sx={{
          width: 200,
          height: 200,
          borderRadius: '40px',
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: '#fff',
          boxShadow: '0 4px 24px rgba(0,0,0,0.07)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          mb: 3,
          cursor: 'pointer',
          textDecoration: 'none',
          transition: 'box-shadow 0.2s, transform 0.2s',
          '&:hover': {
            boxShadow: '0 6px 28px rgba(0,0,0,0.12)',
            transform: 'translateY(-2px)',
          },
        }}
      >
        <Box component="img" src="/img/logo.png" alt="Memory Lab" sx={{ width: 150, height: 150, objectFit: 'contain' }} />
      </Box>

      <Button
        component="a"
        href={CHROME_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        variant="contained"
        sx={{
          mt: 2,
          height: 48,
          width: '100%',
          maxWidth: 280,
          textTransform: 'none',
          fontSize: '1rem',
          fontWeight: 500,
          borderRadius: 2,
        }}
      >
        Add to Chrome — it's free
      </Button>
    </Box>
  </Box>
  );
};

export default ChromeExtensionSection;
