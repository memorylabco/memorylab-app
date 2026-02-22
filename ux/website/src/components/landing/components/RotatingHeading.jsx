import { useState, useEffect } from 'react';
import { Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { LANDING_STYLES, getResponsiveTypography } from '../styles/landingStyles';

const MainHeading = styled(Typography)(({ theme }) => ({
  ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.HEADING),
  fontWeight: LANDING_STYLES.TYPOGRAPHY.HEADING.fontWeight,
  marginBottom: theme.spacing(LANDING_STYLES.TITLE_BOTTOM_MARGIN),
  color: LANDING_STYLES.TYPOGRAPHY.HEADING.color,
  lineHeight: LANDING_STYLES.TYPOGRAPHY.HEADING.lineHeight,
}));

const RotatingHeading = () => {
  const headings = [
    { line1: 'Capture, Revise,', line2: 'Remember Forever' },
    { line1: 'Lock In Insights,', line2: 'Outsmart Forgetting' },
    { line1: 'Crafted for', line2: 'How Humans Learn' }
  ];

  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentIndex((prevIndex) => (prevIndex + 1) % headings.length);
    }, 5000); // Change every 5 seconds

    return () => clearInterval(interval);
  }, [headings.length]);

  return (
    <MainHeading>
      {headings[currentIndex].line1}
      <br />
      {headings[currentIndex].line2}
    </MainHeading>
  );
};

export default RotatingHeading;
