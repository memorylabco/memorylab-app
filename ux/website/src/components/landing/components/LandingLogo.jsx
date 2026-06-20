import React from 'react';
import { Box } from '@mui/material';
import { styled } from '@mui/material/styles';
import { LANDING_STYLES, getResponsiveTypography } from '../styles/landingStyles';

const Header = styled(Box)({
  display: 'flex',
  alignItems: 'center',
  gap: '0.8em',
});

const LogoImg = styled('img')(({ theme }) => ({
  height: '1.8em',
  width: '1.8em',
  objectFit: 'contain',
  display: 'block',
  [theme.breakpoints.down('md')]: {
    height: '1.6em',
    width: '1.6em',
  },
  [theme.breakpoints.down('sm')]: {
    height: '1.4em',
    width: '1.4em',
  },
}));

const Logo = styled('p')(({ theme }) => ({
  fontSize: '2em',
  fontWeight: 400,
  fontStyle: 'italic',
  color: theme.palette.primary.main,
  margin: '0',
  lineHeight: 1,
  [theme.breakpoints.down('sm')]: {
    display: 'none',
  },
  ...getResponsiveTypography(theme, LANDING_STYLES.HEADER.LOGO),
}));

const LandingLogo = ({ appName }) => {
  return (
    <Header>
      <LogoImg src="/img/logo.png" alt={appName} />
      <Logo>{appName}</Logo>
    </Header>
  );
};

export default LandingLogo;
