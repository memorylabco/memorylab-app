import React from 'react';
import { Box, Typography, Button } from '@mui/material';
import { styled } from '@mui/material/styles';
import LockTwoToneIcon from '@mui/icons-material/LockTwoTone';
import ShieldTwoToneIcon from '@mui/icons-material/ShieldTwoTone';
import CloudDoneTwoToneIcon from '@mui/icons-material/CloudDoneTwoTone';
import { LANDING_STYLES, getResponsiveTypography } from '../styles/landingStyles';

const SecurityContainer = styled(Box)(({ theme }) => ({
  textAlign: 'center',
  margin: '0 auto',
}));

const IconsWrapper = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'center',
  gap: theme.spacing(6),
  marginTop: theme.spacing(4),
}));

const IconBox = styled(Box)(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  '& svg': {
    fontSize: '128px',
    color: 'rgb(251, 167, 59)',
    [theme.breakpoints.down('md')]: {
      fontSize: '96px',
    },
    [theme.breakpoints.down('sm')]: {
      fontSize: '64px',
    },
  },
}));

const Title = styled(Typography)(({ theme }) => ({
  ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.HEADING),
  fontWeight: LANDING_STYLES.TYPOGRAPHY.HEADING.fontWeight,
  marginBottom: theme.spacing(2),
  color: LANDING_STYLES.TYPOGRAPHY.HEADING.color,
}));

const Description = styled(Typography)(({ theme }) => ({
  ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.SUBTITLE),
  color: LANDING_STYLES.TYPOGRAPHY.SUBTITLE.color,
  lineHeight: LANDING_STYLES.TYPOGRAPHY.SUBTITLE.lineHeight,
  maxWidth: LANDING_STYLES.SUBTITLE_CONTENT_WIDTH,
  margin: '0 auto',
}));

const SecurityPromise = () => {
  return (
    <SecurityContainer>
      <Title>
        Your data, backed up and secure.
      </Title>

      <Description>
        When you log in, your notes are automatically backed up to the cloud — keeping everything in sync across all your browsers and devices. Your data is encrypted in transit and securely stored at rest, so your knowledge stays private and accessible only to you.
      </Description>

      <IconsWrapper>
        <IconBox>
          <LockTwoToneIcon />
        </IconBox>
        <IconBox>
          <ShieldTwoToneIcon />
        </IconBox>
        <IconBox>
          <CloudDoneTwoToneIcon />
        </IconBox>
      </IconsWrapper>

      <Button
        variant="outlined"
        href="/privacy-policy"
        size="medium"
        sx={{
          mt: 5,
          textTransform: 'none',
          borderRadius: 2,
          fontWeight: 500,
          borderColor: 'divider',
          color: 'text.secondary',
          '&:hover': {
            borderColor: 'primary.main',
            backgroundColor: 'action.hover',
          },
        }}
      >
        Read our Privacy Policy
      </Button>
    </SecurityContainer>
  );
};

export default SecurityPromise;
