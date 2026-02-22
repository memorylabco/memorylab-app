import React, { useState, useEffect } from 'react';

import {
  Box,
  Typography,
  Container
} from '@mui/material';
import { styled } from '@mui/material/styles';
import CaptureSimulation from './components/CaptureSimulation';
import RevisionSimulation from './components/RevisionSimulation';
import FeatureCarousel from './components/FeatureCarousel';
import PricingCards from './components/PricingCards';
import ProblemSolutionVisual from './components/ProblemSolutionVisual';
import SecurityPromise from './components/SecurityPromise';
import Footer from './components/Footer';
import Header from './components/Header';
import RotatingHeading from './components/RotatingHeading';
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

  // Global notes state for both note simulation and revision simulation
  const [globalNotes, setGlobalNotes] = useState([
    {
      id: 'demo-1',
      userId: 'demo@memorylab.com',
      title: 'Learning Spanish',
      content: 'Key phrases for travel: "¿Dónde está el baño?" means "Where is the bathroom?" - essential for any traveler!',
      contentType: 0,
      aiEnriched: false,
      cloze: {
        title: 'Learning Spanish',
        text: '"¿Dónde está el baño?" means "{{Where is the bathroom?}}" - essential for any traveler!',
        answers: [
          "Where is the bathroom?"
        ]
      },
      reviewData: {
        easeFactor: 2.5,
        interval: 1,
        repetitions: 0,
        nextReviewDate: new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString(),
        lastReviewDate: null,
        createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString()
      }
    },
    {
      id: 'demo-2',
      userId: 'demo@memorylab.com',
      title: 'React Concepts',
      content: 'useState hook allows functional components to have state. It returns an array with the current state value and a setter function.',
      flashcard: {
        front: 'What does useState do in React?',
        back: 'useState lets a component store and update data that changes over time. When the state changes, React automatically re-renders the component to show the new data.',
        hint: "use it if the data changes should update the UI"
      },
      contentType: 0,
      aiEnriched: false,
      reviewData: {
        easeFactor: 2.5,
        interval: 2,
        repetitions: 0,
        nextReviewDate: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
        lastReviewDate: null,
        createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString()
      }
    },
    {
      id: 'demo-3',
      userId: 'demo@memorylab.com',
      title: 'Machine Learning',
      content: 'Neural networks are computing systems inspired by biological neural networks. They learn to perform tasks by considering examples without being programmed with task-specific rules.',
      contentType: 0,
      aiEnriched: false,
      reviewData: {
        easeFactor: 2.5,
        interval: 3,
        repetitions: 0,
        nextReviewDate: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
        lastReviewDate: null,
        createdAt: new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString()
      }
    }
  ]);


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

  // Note operation callbacks
  const handleAddNote = (newNote) => {
    const note = {
      id: `demo-${Date.now()}`,
      userId: 'demo@memorylab.com',
      title: newNote.title || '',
      content: newNote.content,
      contentType: 0,
      aiEnriched: false,
      reviewData: {
        easeFactor: 2.5,
        interval: 1,
        repetitions: 0,
        nextReviewDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        lastReviewDate: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    };
    setGlobalNotes(prev => [...prev, note]);
    return note;
  };

  const handleUpdateNote = (noteId, updates) => {
    setGlobalNotes(prev => prev.map(note =>
      note.id === noteId
        ? {
          ...note,
          ...updates,
          reviewData: {
            ...note.reviewData,
            updatedAt: new Date().toISOString()
          }
        }
        : note
    ));
  };

  const handleDeleteNote = (noteId) => {
    setGlobalNotes(prev => prev.filter(note => note.id !== noteId));
  };

  const handleSubmitRevision = (noteId) => {
    // Update global notes (changes next review time)
    setGlobalNotes(prev => prev.map(note =>
      note.id === noteId
        ? {
          ...note,
          reviewData: {
            ...note.reviewData,
            lastReviewDate: new Date().toISOString(),
            nextReviewDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), // 24 hours from now
            repetitions: note.reviewData.repetitions + 1,
            updatedAt: new Date().toISOString()
          }
        }
        : note
    ));
  };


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
            Capture notes in seconds, in a format designed for clarity and recall.
            <br />
            Memory Lab incorporates spaced repetition reminders, helping you retain knowledge and beat the forgetting curve.
          </SubHeading>

          {/* Login Section */}
          <Box sx={{ maxWidth: '400px', margin: '30px auto' }}>
            <LoginContainer />
          </Box>
        </WelcomeContainer>

        {/* Capture Notes Section */}
        <SectionContainer id="capture">
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
            <SectionHeading sx={{ mb: 0 }}>
              📝 Capture Notes
            </SectionHeading>
          </Box>

          <SectionSubHeading>
            Record ideas and insights quickly in a clear format that’s easy to understand and recall.
          </SectionSubHeading>

          {/* Demo Notes Section */}
          <Box sx={{
            maxWidth: '1200px',
            margin: '0 auto',
            marginTop: '40px',
            marginBottom: 2,
            border: '12px solid #000',
            borderRadius: '20px',
            overflow: 'hidden',
            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)'
          }}>
            <CaptureSimulation
              sampleNotes={globalNotes}
              onAddNote={handleAddNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
            />
          </Box>

          <Typography sx={{
            textAlign: 'center',
            color: 'text.secondary',
            fontSize: '1rem',
            marginTop: 2,
            marginBottom: 8,
            fontStyle: 'italic'
          }}>
            This is a demo playground showing a limited set of features.{' '}
            <Box
              component="a"
              href="/login"
              sx={{
                color: 'primary.main',
                textDecoration: 'none',
                fontStyle: 'normal',
                fontWeight: 500,
                '&:hover': {
                  textDecoration: 'underline'
                }
              }}
            >
              Log in
            </Box>
            {' '}to access the full platform.
          </Typography>
        </SectionContainer>

        {/* Reminders Section */}
        <SectionContainer>
          <SectionHeading>
            ⏰ Receive timely Reminders
          </SectionHeading>

          <SectionSubHeading>
            Our spaced repitition engine sends you reminders via email or in-app notifications, helping you review and revise what you've learned
          </SectionSubHeading>
        </SectionContainer>

        {/* Reflect and Revise Section */}
        <SectionContainer id="revise">
          <SectionHeading>
            🤔 Reflect and Revise
          </SectionHeading>

          <SectionSubHeading>
            Share feedback on how your revision went. Your feedback adjusts the reminder schedule for optimal learning.
          </SectionSubHeading>

          {/* Demo Revision Section */}
          <Box sx={{
            maxWidth: '400px',
            margin: '0 auto',
            marginTop: '40px',
            marginBottom: 8,
            border: '12px solid #000',
            borderRadius: '20px',
            overflow: 'hidden',
            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.3)'
          }}>
            <RevisionSimulation
              sampleNotes={globalNotes}
              onSubmitRevision={handleSubmitRevision}
            />
          </Box>
        </SectionContainer>

        {/* Powerful Tools Section */}
        <SectionContainer>
          <SectionHeading>
            🚀 Powerful tools to elevate your learning.
          </SectionHeading>

          <FeatureCarousel />
        </SectionContainer>

        {/* Plans Section */}
        <SectionContainer id="plans">
          <SectionHeading>
            Plans
          </SectionHeading>

          <SectionSubHeading>
            Try memory lab for free and upgrade when you're ready.
          </SectionSubHeading>

          <PricingCards />
        </SectionContainer>

        {/* Problem Solution Section */}
        <SectionContainer>
          <SectionHeading>
            Problem → Solution
          </SectionHeading>

          <ProblemSolutionVisual />
        </SectionContainer>

        {/* Security Promise Section */}
        <SectionContainer>
          <SecurityPromise />
        </SectionContainer>

        {/* Footer */}
        <Footer />
      </Box>
    </Box>
  );
};

export default LandingPage;