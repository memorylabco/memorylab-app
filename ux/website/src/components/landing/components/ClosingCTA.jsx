import React from 'react';
import { Box, Typography, Container } from '@mui/material';
import { styled } from '@mui/material/styles';
import { LANDING_STYLES, getResponsiveTypography } from '../styles/landingStyles';
import LoginContainer from './LoginContainer';
import { START_FREE } from '../../../guestAccounts';

const CTASection = styled(Box)(({ theme }) => ({
  backgroundColor: '#f5f5f5',
  width: '100%',
  textAlign: 'center',
  marginTop: theme.spacing(12),
  [theme.breakpoints.down('md')]: { marginTop: theme.spacing(8) },
  [theme.breakpoints.down('sm')]: { marginTop: theme.spacing(6) },
  [theme.breakpoints.down('xs')]: { marginTop: theme.spacing(4) },
}));

const CTAContent = styled(Container)(({ theme }) => ({
  maxWidth: LANDING_STYLES.MAIN_CONTAINER_WIDTH,
  paddingTop: theme.spacing(16),
  paddingBottom: theme.spacing(16),
  [theme.breakpoints.down('md')]: { paddingTop: theme.spacing(10), paddingBottom: theme.spacing(10) },
  [theme.breakpoints.down('sm')]: { paddingTop: theme.spacing(8), paddingBottom: theme.spacing(8) },
  [theme.breakpoints.down('xs')]: { paddingTop: theme.spacing(6), paddingBottom: theme.spacing(6) },
}));

const Heading = styled(Typography)(({ theme }) => ({
  ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.HEADING),
  fontWeight: LANDING_STYLES.TYPOGRAPHY.HEADING.fontWeight,
  marginBottom: theme.spacing(2),
  color: LANDING_STYLES.TYPOGRAPHY.HEADING.color,
}));

const SubHeading = styled(Typography)(({ theme }) => ({
  ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.SUBTITLE),
  color: LANDING_STYLES.TYPOGRAPHY.SUBTITLE.color,
  maxWidth: LANDING_STYLES.SUBTITLE_CONTENT_WIDTH,
  margin: '0 auto',
  marginBottom: theme.spacing(4),
}));

const ClosingCTA = () => (
  <CTASection>
    <CTAContent>
      <Heading>Learn deeper. Remember longer.</Heading>
      <SubHeading>{START_FREE}</SubHeading>
      <Box sx={{ maxWidth: '400px', margin: '0 auto' }}>
        <LoginContainer />
      </Box>
    </CTAContent>
  </CTASection>
);

export default ClosingCTA;
