import React, { useEffect } from 'react';

import {
  Box,
  Typography,
  Container
} from '@mui/material';
import { styled } from '@mui/material/styles';
import FeaturesGrid from './components/FeaturesGrid';
import PricingCards from './components/PricingCards';
import SecurityPromise from './components/SecurityPromise';
import Footer from './components/Footer';
import Header from './components/Header';
import RotatingHeading from './components/RotatingHeading';
import YouTubePlayer from './components/YouTubePlayer';
import SocialProof from './components/SocialProof';
import LoginContainer from './components/LoginContainer';
import { LANDING_STYLES, getResponsiveTypography, getResponsiveSpacing } from './styles/landingStyles';

const LandingPage = () => {

  // Handle hash navigation when landing page loads
  useEffect(() => {
    const hash = window.location.hash;
    if (hash) {
      const sectionId = hash.replace('#', '');
      // Use setTimeout to ensure the element is rendered
      setTimeout(() => {
        const element = document.getElementById(sectionId);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    }
  }, []);

  // Styled components
  const WelcomeContainer = styled(Container)(({ theme }) => ({
    textAlign: 'center',
    ...getResponsiveSpacing(theme, LANDING_STYLES.RESPONSIVE_SPACING.HEADER_TOP_MARGIN),
    maxWidth: LANDING_STYLES.MAIN_CONTAINER_WIDTH,
  }));

  const SubHeading = styled(Typography)(({ theme }) => ({
    ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.SUBTITLE),
    color: LANDING_STYLES.TYPOGRAPHY.SUBTITLE.color,
    marginBottom: theme.spacing(LANDING_STYLES.LARGE_BOTTOM_MARGIN),
    lineHeight: LANDING_STYLES.TYPOGRAPHY.SUBTITLE.lineHeight,
    maxWidth: LANDING_STYLES.SUBTITLE_CONTENT_WIDTH,
    margin: '0 auto',
  }));

  const SectionContainer = styled(Container)(({ theme }) => ({
    textAlign: 'center',
    ...getResponsiveSpacing(theme, LANDING_STYLES.RESPONSIVE_SPACING.SECTION_SPACING),
    maxWidth: LANDING_STYLES.MAIN_CONTAINER_WIDTH,
  }));

  const SectionHeading = styled(Typography)(({ theme }) => ({
    ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.HEADING),
    fontWeight: LANDING_STYLES.TYPOGRAPHY.HEADING.fontWeight,
    marginBottom: theme.spacing(2),
    color: LANDING_STYLES.TYPOGRAPHY.HEADING.color,
  }));

  const SectionSubHeading = styled(Typography)(({ theme }) => ({
    ...getResponsiveTypography(theme, LANDING_STYLES.TYPOGRAPHY.SUBTITLE),
    color: LANDING_STYLES.TYPOGRAPHY.SUBTITLE.color,
    marginBottom: theme.spacing(LANDING_STYLES.LARGE_BOTTOM_MARGIN),
    maxWidth: LANDING_STYLES.SUBTITLE_CONTENT_WIDTH,
    margin: '0 auto'
  }));

  return (
    <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'hidden' }}>
      {/* Header - Fixed at top */}
      <Header />

      {/* Scrollable Content */}
      <Box sx={{
        flex: 1,
        overflowY: 'auto',
        overflowX: 'hidden',
        // Fix for mobile webkit overflow issues
        WebkitOverflowScrolling: 'touch'
      }}>
        {/* Welcome Section */}
        <WelcomeContainer id="getting-started">
          <RotatingHeading />

          <SubHeading>
            Capture notes in seconds, understand concepts with your AI study companion, and revise with spaced repetition and recall exercises — memory lab helps you retain knowledge and beat the forgetting curve.
          </SubHeading>

          {/* Login Section */}
          <Box sx={{ maxWidth: '400px', margin: '30px auto' }}>
            <LoginContainer />
          </Box>
        </WelcomeContainer>

        {/* Product Video Section */}
        <Box id="demo" sx={{ maxWidth: '1200px', margin: '96px auto 80px', px: { xs: 2, md: 6 } }}>
          <YouTubePlayer />
        </Box>

        {/* Social Proof Section */}
        <SectionContainer>
          <SocialProof />
        </SectionContainer>

        {/* Features Section */}
        <SectionContainer>
          <SectionHeading>
            Everything you need to learn deeply.
          </SectionHeading>
          <SectionSubHeading>
            AI-powered tools, offline-first architecture, and proven learning science — designed to help you learn.
          </SectionSubHeading>

          <FeaturesGrid />
        </SectionContainer>

        {/* Plans Section — temporarily hidden, revisit later */}
        {/* <SectionContainer id="plans">
          <SectionHeading>
            Plans
          </SectionHeading>

          <SectionSubHeading>
            Try memory lab for free and upgrade when you're ready.
          </SectionSubHeading>

          <PricingCards />
        </SectionContainer> */}

        {/* Security Promise Section */}
        <SectionContainer>
          <SecurityPromise />
        </SectionContainer>

        {/* Closing CTA Section */}
        <SectionContainer sx={{ backgroundColor: '#f5f5f5', maxWidth: '100% !important', py: 10 }}>
          <SectionHeading>
            Learn deeper. Remember longer.
          </SectionHeading>
          <SectionSubHeading sx={{ mb: 4 }}>
            Start for free — no account needed.
          </SectionSubHeading>
          <Box sx={{ maxWidth: '400px', margin: '0 auto' }}>
            <LoginContainer />
          </Box>
        </SectionContainer>

        {/* Footer */}
        <Footer />
      </Box>
    </Box>
  );
};

export default LandingPage;