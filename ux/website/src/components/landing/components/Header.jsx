import React, { useState } from 'react';
import { Box, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import LandingLogo from './LandingLogo';
import LoginModal from './LoginModal';
import { LANDING_STYLES, getResponsiveButton } from '../styles/landingStyles';

const HeaderContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: theme.spacing(2, 4),
  width: '100%',
  [theme.breakpoints.down('md')]: {
    padding: theme.spacing(1.5, 3),
  },
  [theme.breakpoints.down('sm')]: {
    padding: theme.spacing(1, 2),
  },
  [theme.breakpoints.down('xs')]: {
    padding: theme.spacing(1, 1.5),
  },
}));

const GetButton = styled('button')(({ theme }) => ({
  backgroundColor: theme.palette.primary.main,
  color: LANDING_STYLES.HEADER.PRIMARY_BUTTON.color,
  ...getResponsiveButton(theme, LANDING_STYLES.HEADER.PRIMARY_BUTTON),
  fontWeight: LANDING_STYLES.HEADER.PRIMARY_BUTTON.fontWeight,
  textTransform: LANDING_STYLES.HEADER.PRIMARY_BUTTON.textTransform,
  borderRadius: LANDING_STYLES.HEADER.PRIMARY_BUTTON.borderRadius,
  border: 'none',
  cursor: 'pointer',
  fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
  '&:hover': {
    backgroundColor: theme.palette.primary.dark,
  },
}));

const APP_URL = import.meta.env.PUBLIC_APP_URL || 'http://localhost:3000';

const Header = () => {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <HeaderContainer sx={{ flexShrink: 0 }}>
      {/* Home link */}
      <Box component="a" href="/" sx={{ cursor: 'pointer', textDecoration: 'none' }}>
        <LandingLogo appName="memory lab" />
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {/* Docs link */}
        <Typography
          component="a"
          href="/docs"
          sx={{
            color: 'text.primary',
            textDecoration: 'none',
            fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
            fontWeight: 500,
            fontSize: { xs: '0.9rem', sm: '0.95rem', md: '1rem', lg: '1.125rem' },
            cursor: 'pointer',
            display: { xs: 'none', sm: 'inline' },
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          Docs
        </Typography>
        {/* Log in link points to webapp login */}
        <Typography
          component="a"
          href={`${APP_URL}/login`}
          sx={{
            color: 'text.primary',
            textDecoration: 'none',
            fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
            fontWeight: 500,
            fontSize: { xs: '0.9rem', sm: '0.95rem', md: '1rem', lg: '1.125rem' },
            cursor: 'pointer',
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          Log in
        </Typography>
        {/* Get Memory Lab Free — opens login modal */}
        <GetButton onClick={() => setModalOpen(true)}>
          <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>Get memory lab free</Box>
          <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>Try free</Box>
        </GetButton>
      </Box>

      <LoginModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </HeaderContainer>
  );
};

export default Header;
