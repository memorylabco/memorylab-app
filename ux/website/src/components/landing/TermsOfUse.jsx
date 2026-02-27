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

const TermsOfUse = () => {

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
              Terms of Use
            </Typography>
            <Typography variant="body2" sx={{ marginBottom: 1, marginTop: 4, color: '#666' }}>
              Effective: November 14, 2025
            </Typography>
            <Typography variant="body2" sx={{ marginBottom: 4, color: '#666' }}>
              Last updated: November 14, 2025
            </Typography>

            <Section>
              <SectionTitle variant="h1">1. Acceptance of Terms</SectionTitle>
              <Paragraph>
                By accessing or using Memory Lab ("the Service"), you agree to be bound by these Terms of Use ("Terms"). If you do not agree to these Terms, please do not use the Service.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">2. Description of Service</SectionTitle>
              <Paragraph>
                Memory Lab is a learning platform that helps users capture, organize, and review information using spaced repetition techniques. The Service includes web and browser extension applications, note-taking features, flashcards, and revision scheduling.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">3. User Accounts</SectionTitle>
              <Paragraph>
                <strong>Registration:</strong> You must create an account to use certain features of the Service. You agree to provide accurate, current, and complete information during registration.
              </Paragraph>
              <Paragraph>
                <strong>Account Security:</strong> You are responsible for maintaining the confidentiality of your account credentials and for all activities that occur under your account.
              </Paragraph>
              <Paragraph>
                <strong>Account Termination:</strong> We reserve the right to suspend or terminate your account if you violate these Terms or engage in fraudulent or illegal activities.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">4. User Content</SectionTitle>
              <Paragraph>
                <strong>Ownership:</strong> You retain ownership of all content you create and store in Memory Lab ("User Content"). By using the Service, you grant us a license to store, process, and display your User Content solely for the purpose of providing the Service.
              </Paragraph>
              <Paragraph>
                <strong>Responsibility:</strong> You are solely responsible for your User Content. You represent that you have all necessary rights to the content you upload and that your content does not violate any laws or third-party rights.
              </Paragraph>
              <Paragraph>
                <strong>Prohibited Content:</strong> You may not upload content that is illegal, harmful, threatening, abusive, harassing, defamatory, vulgar, obscene, or otherwise objectionable.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">5. Acceptable Use</SectionTitle>
              <Paragraph>
                You agree not to:
              </Paragraph>
              <Paragraph component="ul" sx={{ paddingLeft: 4 }}>
                <li>Use the Service for any illegal purpose or in violation of any laws</li>
                <li>Attempt to gain unauthorized access to the Service or other users' accounts</li>
                <li>Interfere with or disrupt the Service or servers</li>
                <li>Use automated systems to access the Service without authorization</li>
                <li>Reverse engineer, decompile, or disassemble any part of the Service</li>
                <li>Remove or modify any copyright, trademark, or proprietary notices</li>
                <li>Share your account credentials with others</li>
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">6. Intellectual Property</SectionTitle>
              <Paragraph>
                The Service and its original content (excluding User Content), features, and functionality are owned by Memory Lab and are protected by international copyright, trademark, patent, trade secret, and other intellectual property laws.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">7. Subscription and Payment</SectionTitle>
              <Paragraph>
                <strong>Free and Paid Plans:</strong> Memory Lab offers both free and paid subscription plans. Pricing and features are subject to change with notice.
              </Paragraph>
              <Paragraph>
                <strong>Billing:</strong> Paid subscriptions are billed in advance on a recurring basis. You authorize us to charge your payment method for the applicable subscription fees.
              </Paragraph>
              <Paragraph>
                <strong>Cancellation:</strong> You may cancel your subscription at any time. Upon cancellation, you will retain access until the end of your current billing period.
              </Paragraph>
              <Paragraph>
                <strong>Refunds:</strong> Subscription fees are generally non-refundable except as required by law or as otherwise stated in our refund policy.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">8. AI Features</SectionTitle>
              <Paragraph>
                Memory Lab may use artificial intelligence to enhance your learning experience, including note completion and content suggestions. AI-generated content is provided "as is" and should be reviewed for accuracy. We are not responsible for errors or inaccuracies in AI-generated content.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">9. Privacy</SectionTitle>
              <Paragraph>
                Your use of the Service is also governed by our Privacy Policy, which is incorporated into these Terms by reference. Please review our Privacy Policy to understand our data practices.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">10. Disclaimers</SectionTitle>
              <Paragraph>
                THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE" WITHOUT WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED. WE DO NOT WARRANT THAT THE SERVICE WILL BE UNINTERRUPTED, SECURE, OR ERROR-FREE.
              </Paragraph>
              <Paragraph>
                Memory Lab is a learning tool and should not be relied upon as a substitute for professional advice or education. We are not responsible for your learning outcomes or the accuracy of content you create.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">11. Limitation of Liability</SectionTitle>
              <Paragraph>
                TO THE MAXIMUM EXTENT PERMITTED BY LAW, MEMORY LAB SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR ANY LOSS OF PROFITS OR REVENUES, WHETHER INCURRED DIRECTLY OR INDIRECTLY, OR ANY LOSS OF DATA, USE, GOODWILL, OR OTHER INTANGIBLE LOSSES.
              </Paragraph>
              <Paragraph>
                IN NO EVENT SHALL OUR TOTAL LIABILITY EXCEED THE AMOUNT YOU PAID US IN THE TWELVE (12) MONTHS PRECEDING THE EVENT GIVING RISE TO THE CLAIM.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">12. Indemnification</SectionTitle>
              <Paragraph>
                You agree to indemnify and hold Memory Lab harmless from any claims, losses, damages, liabilities, and expenses (including legal fees) arising from your use of the Service, your User Content, or your violation of these Terms.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">13. Modifications to Terms</SectionTitle>
              <Paragraph>
                We reserve the right to modify these Terms at any time. We will notify you of material changes by posting the updated Terms on this page and updating the "Last updated" date. Your continued use of the Service after changes become effective constitutes acceptance of the modified Terms.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">14. Modifications to Service</SectionTitle>
              <Paragraph>
                We reserve the right to modify or discontinue the Service (or any part thereof) at any time, with or without notice. We shall not be liable to you or any third party for any modification, suspension, or discontinuance of the Service.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">15. Governing Law</SectionTitle>
              <Paragraph>
                These Terms shall be governed by and construed in accordance with the laws of the jurisdiction in which Memory Lab operates, without regard to its conflict of law provisions.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">16. Dispute Resolution</SectionTitle>
              <Paragraph>
                Any disputes arising out of or relating to these Terms or the Service shall be resolved through binding arbitration, except that either party may seek injunctive relief in court to protect intellectual property rights.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">17. Severability</SectionTitle>
              <Paragraph>
                If any provision of these Terms is found to be unenforceable or invalid, that provision shall be limited or eliminated to the minimum extent necessary, and the remaining provisions shall remain in full force and effect.
              </Paragraph>
            </Section>

            <Section>
              <SectionTitle variant="h1">18. Contact Information</SectionTitle>
              <Paragraph>
                If you have any questions about these Terms, please contact us at:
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

export default TermsOfUse;
