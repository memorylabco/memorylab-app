import { Box, Button, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import LandingLogo from './LandingLogo';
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

const TryButton = styled(Button)(({ theme }) => ({
  backgroundColor: theme.palette.primary.main,
  color: LANDING_STYLES.HEADER.PRIMARY_BUTTON.color,
  ...getResponsiveButton(theme, LANDING_STYLES.HEADER.PRIMARY_BUTTON),
  fontWeight: LANDING_STYLES.HEADER.PRIMARY_BUTTON.fontWeight,
  textTransform: LANDING_STYLES.HEADER.PRIMARY_BUTTON.textTransform,
  borderRadius: LANDING_STYLES.HEADER.PRIMARY_BUTTON.borderRadius,
  '&:hover': {
    backgroundColor: theme.palette.primary.dark,
  },
}));

// We assume the webapp is hosted at app.memorylab.co.
// We provide these links directly via href instead of React Router.
const APP_URL = 'https://app.memorylab.co';

const Header = () => {
  return (
    <HeaderContainer sx={{ flexShrink: 0 }}>
      {/* Home link */}
      <Box component="a" href="/" sx={{ cursor: 'pointer', textDecoration: 'none' }}>
        <LandingLogo appName="memory lab" />
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {/* Log in link points to webapp login */}
        <Typography
          component="a"
          href={`${APP_URL}/login`}
          sx={{
            color: 'text.primary',
            textDecoration: 'none',
            fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
            fontWeight: 500,
            fontSize: '1rem',
            cursor: 'pointer',
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          Log in
        </Typography>
        {/* Try as guest points to webapp auth endpoint (e.g. login with special query param or simply login)
            We'll point it to login for now, or just /login?guest=true */}
        <TryButton component="a" href={`${APP_URL}/login?guest=true`} sx={{ textDecoration: 'none' }}>
          Try as guest
        </TryButton>
      </Box>
    </HeaderContainer>
  );
};

export default Header;
