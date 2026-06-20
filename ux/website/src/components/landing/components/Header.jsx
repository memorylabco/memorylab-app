import React, { useState } from 'react';
import { Box, Typography, IconButton } from '@mui/material';
import { styled } from '@mui/material/styles';
import SegmentRoundedIcon from '@mui/icons-material/SegmentRounded';
import LandingLogo from './LandingLogo';
import MobileNavDrawer from './MobileNavDrawer';
import LoginPromptModal from '@shared/components/modals/LoginPromptModal';
import SocialLoginButton from '@shared/components/buttons/SocialLoginButton';
import { LANDING_STYLES, getResponsiveButton } from '../styles/landingStyles';

const CONTENT_API = import.meta.env.PUBLIC_CONTENT_API || 'http://localhost:7072/api';

const HeaderContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: theme.spacing(2, 4),
  width: '100%',
  [theme.breakpoints.down('md')]: {
    padding: theme.spacing(1.5, 1.5),
  },
  [theme.breakpoints.down('sm')]: {
    padding: theme.spacing(1, 1),
  },
  [theme.breakpoints.down('xs')]: {
    padding: theme.spacing(1, 1),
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
  const [navOpen, setNavOpen] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState(false);
  const [emailLinkSent, setEmailLinkSent] = useState(false);
  const [error, setError] = useState(null);

  const handleEmailSubmit = async (email) => {
    setEmailLoading(true);
    setError(null);
    try {
      const response = await fetch(`${CONTENT_API}/authenticate/email-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, continueUrl: `${APP_URL}/login` }),
      });
      if (!response.ok) throw new Error('Failed to send sign-in link.');
      setEmailLinkSent(true);
    } catch (err) {
      setError(new Error('Could not send the login link. Please try again.'));
    } finally {
      setEmailLoading(false);
    }
  };

  const handleClose = () => {
    setModalOpen(false);
    setEmailLinkSent(false);
    setError(null);
  };

  return (
    <HeaderContainer sx={{ flexShrink: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        {/* Mobile nav toggle */}
        <IconButton
          onClick={() => setNavOpen(true)}
          aria-label="Open menu"
          sx={{ display: { xs: 'inline-flex', md: 'none' }, mr: 1 }}
        >
          <SegmentRoundedIcon color="primary" sx={{ transform: 'scaleX(-1)' }} />
        </IconButton>
        {/* Home link */}
        <Box component="a" href="/" sx={{ cursor: 'pointer', textDecoration: 'none' }}>
          <LandingLogo appName="memory lab" />
        </Box>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1.5, sm: 2, md: 4 } }}>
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
            display: { xs: 'none', md: 'inline' },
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

      <LoginPromptModal
        open={modalOpen}
        onClose={handleClose}
        onEmailSubmit={handleEmailSubmit}
        isEmailLoading={emailLoading}
        emailLinkSent={emailLinkSent}
        error={error}
        title="Sign up or Log in to unlock the full experience:"
      >
        <Box sx={{ display: 'flex', gap: 2 }}>
          <SocialLoginButton
            variant="google"
            shape="square"
            disabled={socialLoading || emailLoading}
            onClick={() => { setSocialLoading(true); window.location.href = `${APP_URL}/login?autoTrigger=google`; }}
          />
          <SocialLoginButton
            variant="apple"
            shape="square"
            disabled={socialLoading || emailLoading}
            onClick={() => { setSocialLoading(true); window.location.href = `${APP_URL}/login?autoTrigger=apple`; }}
          />
        </Box>
      </LoginPromptModal>

      <MobileNavDrawer open={navOpen} onClose={() => setNavOpen(false)} />
    </HeaderContainer>
  );
};

export default Header;
