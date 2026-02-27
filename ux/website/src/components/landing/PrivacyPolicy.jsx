import React from 'react';
import {
  Box,
  Container,
  Typography,
  Paper
} from '@mui/material';
import { styled } from '@mui/material/styles';
import Header from './components/Header';
import Footer from './components/Footer';

const PrivacyPolicy = () => {

  const ContentContainer = styled(Container)(({ theme }) => ({
    maxWidth: '800px',
    padding: theme.spacing(4),
    [theme.breakpoints.down('sm')]: {
      padding: theme.spacing(2),
    },
  }));

  const Section = styled(Box)(({ theme }) => ({
    marginBottom: theme.spacing(4),
  }));

  const SectionTitle = styled(Typography)(({ theme }) => ({
    fontWeight: 600,
    marginTop: theme.spacing(6),
    marginBottom: theme.spacing(6),
    color: '#333',
  }));

  const Paragraph = styled(Typography)(({ theme }) => ({
    marginBottom: theme.spacing(2),
    lineHeight: 1.8,
    color: '#555',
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
        WebkitOverflowScrolling: 'touch'
      }}>
        <ContentContainer>
          <Paper elevation={0} sx={{ padding: 4, borderRadius: 2 }}>
            <Typography variant="title1" sx={{ marginBottom: 2, color: '#222' }}>
              Privacy Policy
            </Typography>
            <Typography variant="body2" sx={{ marginBottom: 1, marginTop: 4, color: '#666' }}>
              Effective: November 14, 2025
            </Typography>
            <Typography variant="body2" sx={{ marginBottom: 4, color: '#666' }}>
              Last updated: November 14, 2025
            </Typography>

            <Paragraph>
              This Privacy Policy describes how Memory Lab ("Memory Lab", "we", "us", or "our") collects, uses, and protects personal information when you use our website, browser extension, applications, and related services ("Services").
            </Paragraph>
            <Paragraph>
              For the purposes of applicable privacy and data protection laws, the data controller is Jacy Gao, operating as a sole trader under the name Memory Lab, based in Australia.
            </Paragraph>
            <Paragraph>
              Memory Lab is designed as a learning and revision companion. This Privacy Policy applies to all users globally except where local privacy laws require a separate region-specific policy.
            </Paragraph>

            <Section>
              <SectionTitle variant="h1">1. Information We Collect</SectionTitle>

              <Typography variant="h2" sx={{ marginTop: 3, marginBottom: 3 }}>
                1.1. Personal Information You Provide
              </Typography>

              <Paragraph variant="h3">
                Account Information
              </Paragraph>
              <Paragraph>
                When you create an account, we collect:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4, marginBottom: 2 }}>
                <li>Email address (used for account login and revision reminders)</li>
                <li>Display name (used solely for in-app personalisation)</li>
              </Paragraph>
              <Paragraph>
                We use Google Firebase Authentication for both social login and email/password accounts. We do not store or have access to your password.
              </Paragraph>

              <Paragraph variant="h3">
                User Content
              </Paragraph>
              <Paragraph>
                Content you add to the Service (notes, flashcards, cloze items, or other study materials) may include Personal Information if you choose to include it. This content is stored to provide the Service.
              </Paragraph>

              <Paragraph variant="h3">
                Communication Information
              </Paragraph>
              <Paragraph>
                If you contact us (support requests, feedback, bug reports), we may collect your email and the content of the message.
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 3, marginBottom: 3 }}>
                1.2. Information Collected Automatically
              </Typography>

              <Paragraph variant="h3">
                Technical and Usage Information
              </Paragraph>
              <Paragraph>
                We collect limited technical data to operate and improve the Service, such as:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4, marginBottom: 2 }}>
                <li>Device type</li>
                <li>Browser type and version</li>
                <li>General interaction data (e.g., when you create notes or start a revision session)</li>
                <li>IP address (for security and anti-abuse purposes)</li>
              </Paragraph>

              <Paragraph variant="h3">
                Cookies
              </Paragraph>
              <Paragraph>
                Memory Lab does not currently use cookies. If cookies are introduced in the future, this policy will be updated.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">2. How We Use Your Information</SectionTitle>
              <Paragraph>
                We use your Personal Information for the following purposes:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4 }}>
                <li>To provide, operate, and maintain the Services, including saving your content and delivering revision reminders</li>
                <li>To authenticate you and keep your account secure</li>
                <li>To send revision emails and necessary service notifications</li>
                <li>To improve the Service, including analytics on feature usage (non-identifying)</li>
                <li>To personalise your experience (e.g., using your display name)</li>
                <li>To ensure security, detect misuse, or prevent fraud</li>
                <li>To comply with laws and regulations, and respond to lawful requests</li>
                <li>To perform backups and maintain service continuity</li>
              </Paragraph>
              <Paragraph>
                We do not sell personal information. We do not use your content for training AI models or any secondary purpose.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">3. How We Share Personal Information</SectionTitle>
              <Paragraph>
                We do not sell or trade your personal information. We only share data in the limited circumstances described below:
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 2, marginBottom: 1, color: '#444' }}>
                3.1 Service Providers
              </Typography>
              <Paragraph>
                We share personal information with trusted third-party vendors who assist us in operating the Service, including:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4, marginBottom: 2 }}>
                <li>Google Firebase (authentication and secure user account management)</li>
                <li>Microsoft Azure (cloud infrastructure and data hosting)</li>
                <li>Email delivery providers (for sending revision reminders and account-related notifications)</li>
              </Paragraph>
              <Paragraph>
                These providers process your information only to perform services on our behalf and are bound by confidentiality, data protection, and security obligations.
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 2, marginBottom: 1, color: '#444' }}>
                3.2 Legal Requirements
              </Typography>
              <Paragraph>
                We may disclose personal information if required to:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4, marginBottom: 2 }}>
                <li>Comply with applicable laws, regulations, or legal processes</li>
                <li>Protect our rights, property, or safety</li>
                <li>Investigate fraud, misuse, or security incidents</li>
                <li>Protect the safety of users or the public</li>
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 2, marginBottom: 1, color: '#444' }}>
                3.3 Business Transfers
              </Typography>
              <Paragraph>
                If Memory Lab undergoes a business transition—such as a merger, acquisition, asset sale, or restructuring—personal information may be transferred as part of that transaction. Any such transfer will remain subject to this Privacy Policy or a policy offering equivalent protections.
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 2, marginBottom: 1, color: '#444' }}>
                3.4 With Your Consent
              </Typography>
              <Paragraph>
                We may share your information for any purpose not listed above only with your explicit consent.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">4. Data Storage and Security</SectionTitle>
              <Paragraph>
                All personal data is stored and processed using Microsoft Azure Cloud Services, currently hosted in Australia (Australia Southeast region).
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 2, marginBottom: 1, color: '#444' }}>
                4.1 International Transfers & GDPR Safeguards
              </Typography>
              <Paragraph>
                Because we use global cloud providers, some processing may involve transfers outside the European Union. Microsoft and Google comply with the EU General Data Protection Regulation (GDPR) through:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4, marginBottom: 2 }}>
                <li>Standard Contractual Clauses (SCCs)</li>
                <li>EU–US Data Privacy Framework</li>
                <li>Microsoft's Data Protection Addendum (DPA)</li>
                <li>Google's Data Processing and Security Terms</li>
              </Paragraph>
              <Paragraph>
                These frameworks provide legally recognized safeguards for international transfers.
              </Paragraph>

              <Typography variant="h2" sx={{ marginTop: 2, marginBottom: 1, color: '#444' }}>
                4.2 Security Measures
              </Typography>
              <Paragraph>
                We take appropriate technical and organizational measures to protect your data, including:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4, marginBottom: 2 }}>
                <li>Encryption of data in transit and at rest</li>
                <li>Strict access controls and authentication measures</li>
                <li>Use of reputable infrastructure providers (Azure and Firebase)</li>
                <li>Monitoring for security and operational integrity</li>
              </Paragraph>
              <Paragraph>
                While no method of storage or transmission is 100% secure, we strive to maintain industry-standard protections.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">5. Your Rights</SectionTitle>
              <Paragraph>
                Depending on your location, you may have the right to:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4 }}>
                <li>Access your Personal Information</li>
                <li>Correct inaccurate Personal Information</li>
                <li>Delete your data (including full account deletion)</li>
                <li>Export your data</li>
                <li>Restrict or object to certain processing</li>
                <li>Withdraw consent (where applicable)</li>
                <li>Lodge a complaint with your local data protection authority</li>
              </Paragraph>
              <Paragraph>
                You can request these rights by contacting: <Typography component="a" href="mailto:info@memorylab.co" sx={{ color: 'primary.main', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>info@memorylab.co</Typography>
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">6. Data Retention</SectionTitle>
              <Paragraph>
                We retain personal data only as long as your account remains active. If you delete your account:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4 }}>
                <li>Your personal information and notes will be permanently deleted from active systems within a reasonable timeframe</li>
                <li>Residual data in encrypted backups will be removed according to Azure's automated backup lifecycle</li>
                <li>Data may be retained longer only where required by law</li>
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">7. Children's Privacy</SectionTitle>
              <Paragraph>
                Memory Lab is not intended for individuals under 13 years old, and we do not knowingly collect data from children under this age.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">8. Changes to This Policy</SectionTitle>
              <Paragraph>
                We may update this Privacy Policy from time to time. The latest version will always be available on our website, and significant changes will be communicated to users via email or in-app notice.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">9. Contact Us</SectionTitle>
              <Paragraph>
                If you have any questions or concerns about this Privacy Policy, please contact us at:
              </Paragraph>
              <Paragraph>
                📧 <Typography component="a" href="mailto:info@memorylab.co" sx={{ color: 'primary.main', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>info@memorylab.co</Typography>
              </Paragraph>
              <Paragraph>
                🌐 <Typography component="a" href="https://memorylab.co" target="_blank" rel="noopener noreferrer" sx={{ color: 'primary.main', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>https://memorylab.co</Typography>
              </Paragraph>
            </Section>
          </Paper>
        </ContentContainer>

        {/* Footer */}
        <Footer />
      </Box>
    </Box>
  );
};

export default PrivacyPolicy;
