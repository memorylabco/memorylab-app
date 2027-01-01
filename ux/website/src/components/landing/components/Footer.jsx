import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Link,
  Grid
} from '@mui/material';
import { styled } from '@mui/material/styles';
import LandingLogo from './LandingLogo';

const Footer = () => {
  const [isLandingPage, setIsLandingPage] = useState(true);

  useEffect(() => {
    setIsLandingPage(window.location.pathname === '/');
  }, []);


  // Styled components
  const FooterContainer = styled(Box)(({ theme }) => ({
    padding: '80px 0 80px',
    marginTop: '0',
    [theme.breakpoints.down('sm')]: {
      padding: '48px 0 48px',
    }
  }));

  const FooterContent = styled(Box)(({ theme }) => ({
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '0 24px',
    [theme.breakpoints.down('sm')]: {
      padding: '0 16px',
    }
  }));

  const FooterSection = styled(Box)(({ theme }) => ({
    marginBottom: theme.spacing(3),
  }));

  const SectionTitle = styled(Typography)(({ theme }) => ({
    fontSize: '1rem',
    fontWeight: 600,
    marginBottom: theme.spacing(3),
    color: '#333',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  }));

  const FooterLink = styled(Link)(({ theme }) => ({
    display: 'block',
    fontSize: '0.95rem',
    color: '#666',
    textDecoration: 'none',
    marginBottom: theme.spacing(3),
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    cursor: 'pointer',
    '&:hover': {
      color: theme.palette.primary.main,
      textDecoration: 'underline'
    }
  }));

  const CopyrightText = styled(Typography)(({ theme }) => ({
    fontSize: '0.9rem',
    color: '#999',
    marginTop: theme.spacing(2),
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  }));

  const LogoSection = styled(Box)(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
  }));

  const handleScrollToSection = (sectionId) => {
    if (isLandingPage) {
      const element = document.getElementById(sectionId);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      window.location.href = `/#${sectionId}`;
    }
  };

  return (
    <FooterContainer>
      <FooterContent>
        <Grid container spacing={6}>
          {/* Left Side - Logo and Copyright */}
          <Grid size={{ xs: 12, md: 4 }}>
            <LogoSection>
              <Box component="a" href="/" sx={{ cursor: 'pointer', textDecoration: 'none' }}>
                <LandingLogo appName="memory lab" />
              </Box>
              <CopyrightText>
                memorylab.co ©2026 | made with ❤️
              </CopyrightText>
            </LogoSection>
          </Grid>

          {/* Right Side - Product and Company */}
          <Grid size={{ xs: 12, md: 8 }}>
            <Grid container spacing={4}>
              {/* Product Section */}
              <Grid size={{ xs: 12, sm: 6 }}>
                <FooterSection>
                  <SectionTitle>Product</SectionTitle>
                  <FooterLink href="/docs">
                    Docs
                  </FooterLink>
                  <FooterLink onClick={() => handleScrollToSection('getting-started')}>
                    Getting Started
                  </FooterLink>
                  <FooterLink href={import.meta.env.PUBLIC_APP_URL || 'https://memorylab.co'}>
                    Login
                  </FooterLink>
                  <FooterLink href="https://chromewebstore.google.com/detail/memorylabco/ghocgpchgoimajkinghlhhjcmbbdoiom?hl=en-GB&utm_source=ext_sidebar" target="_blank" rel="noopener noreferrer">
                    Chrome Extension
                  </FooterLink>
                  <FooterLink href="/connectors">
                    Claude and ChatGPT
                  </FooterLink>
                </FooterSection>
              </Grid>

              {/* Company Section */}
              <Grid size={{ xs: 12, sm: 6 }}>
                <FooterSection>
                  <SectionTitle>Company</SectionTitle>
                  <FooterLink href="/support">
                    Support
                  </FooterLink>
                  <FooterLink href="mailto:info@memorylab.co">
                    Contact Us
                  </FooterLink>
                  <FooterLink href="/privacy-policy">
                    Privacy Policy
                  </FooterLink>
                  <FooterLink href="/terms-of-use">
                    Terms of Use
                  </FooterLink>
                </FooterSection>
              </Grid>
            </Grid>
          </Grid>
        </Grid>
      </FooterContent>
    </FooterContainer>
  );
};

export default Footer;