import React from 'react';
import { Box, Typography } from '@mui/material';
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
        Encrypted. Protected.
        <br />
        Always accessible.
      </Title>

      <Description>
        Your notes are protected with end-to-end encryption during transit and securely stored at rest, ensuring your knowledge, ideas, and insights stay private, safe, and accessible at all times.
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
    </SecurityContainer>
  );
};

export default SecurityPromise;
