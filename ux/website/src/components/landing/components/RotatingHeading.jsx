import { Typography, Box } from '@mui/material';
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
  return (
    <MainHeading>
      Capture, Understand, Revise,
      <br />
      Remember Forever.
    </MainHeading>
  );
};

export default RotatingHeading;
