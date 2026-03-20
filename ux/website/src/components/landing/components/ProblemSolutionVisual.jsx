import React from 'react';
import {
  Box,
  Typography
} from '@mui/material';
import { styled } from '@mui/material/styles';

const ProblemSolutionVisual = () => {
  // Styled components
  const VisualContainer = styled(Box)({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    marginTop: '40px',
    gap: '32px'
  });

  const ProblemSolutionBox = styled(Box)({
    display: 'flex',
    gap: '64px',
    alignItems: 'flex-start',
    justifyContent: 'center',
    flexWrap: 'wrap',
    maxWidth: '1000px',
    width: '100%'
  });

  const ContentSection = styled(Box)({
    flex: '1',
    minWidth: '300px',
    maxWidth: '400px'
  });

  const SectionTitle = styled(Typography)({
    fontSize: '2rem',
    fontWeight: 700,
    color: '#333',
    marginBottom: '16px',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  });

  const SectionDescription = styled(Typography)({
    fontSize: '1.1rem',
    color: '#666',
    lineHeight: 1.6,
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  });

  const ChartContainer = styled(Box)({
    width: '100%',
    maxWidth: '800px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center'
  });

  const ChartImage = styled('img')({
    width: '100%',
    maxWidth: '800px',
    height: 'auto',
    borderRadius: '16px',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.1)'
  });

  return (
    <VisualContainer>
      <ProblemSolutionBox>
        <ContentSection>
          <SectionTitle>Problem</SectionTitle>
          <SectionDescription>
            We all forget most of what we learn. Within days, important ideas slip away, wasted time and effort.
          </SectionDescription>
        </ContentSection>
        
        <ContentSection>
          <SectionTitle>Solution</SectionTitle>
          <SectionDescription>
            memory lab makes it effortless to capture key notes and delivers them back to you just when you're about to forget so your learning sticks.
          </SectionDescription>
        </ContentSection>
      </ProblemSolutionBox>
      
      <ChartContainer>
        <ChartImage 
          src="/img/forgetting-curve.png" 
          alt="The Forgetting Curve vs. Spaced Repetition - showing how spaced repetition strengthens memory retention over time"
        />
      </ChartContainer>
    </VisualContainer>
  );
};

export default ProblemSolutionVisual;