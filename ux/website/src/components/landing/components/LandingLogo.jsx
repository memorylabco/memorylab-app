import React from 'react';
import { Box } from '@mui/material';
import { styled } from '@mui/material/styles';
import { LANDING_STYLES, getResponsiveTypography } from '../styles/landingStyles';

const Header = styled(Box)({
  display: 'flex',
  alignItems: 'center',
});

const Logo = styled('p')(({ theme }) => ({
  fontSize: '2em',
  fontWeight: '300',
  fontStyle: 'italic',
  color: 'rgb(251, 167, 59)',
  margin: '0',
  ...getResponsiveTypography(theme, LANDING_STYLES.HEADER.LOGO),
}));

const LandingLogo = ({ appName }) => {
  return (
    <Header>
      <Logo>{appName}</Logo>
    </Header>
  );
};

export default LandingLogo;
