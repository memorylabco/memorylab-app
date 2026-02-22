import React, { useState, useRef } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  IconButton
} from '@mui/material';
import { styled } from '@mui/material/styles';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';

const FeatureCarousel = () => {
  const scrollContainerRef = useRef(null);
  const [showLeftArrow, setShowLeftArrow] = useState(true);
  const [showRightArrow, setShowRightArrow] = useState(true);
  const manualScrollingRef = useRef(false);
  const manualTimeoutRef = useRef(null);
  const isHoveredRef = useRef(false);

  const features = [
    {
      id: 1,
      title: 'Organize & enhance',
      description: 'Search, group and archive notes. Add rich text formatting to improve readability',
      comingSoon: false
    },
    {
      id: 2,
      title: 'Flashcard',
      description: 'Create flashcards instantly based on the notes you have created.',
      comingSoon: false
    },
    {
      id: 3,
      title: 'Cloze test',
      description: 'Generate cloze exercises to further strengthen memory.',
      comingSoon: false
    },
    {
      id: 4,
      title: 'Chrome Plugin',
      description: 'Capture notes while browsing the web',
      comingSoon: false
    },
    {
      id: 5,
      title: 'Quiz Questions',
      description: 'Auto generate Quiz questions based on your notes',
      comingSoon: true
    },
    {
      id: 6,
      title: 'Android & IOS app',
      description: 'Capture notes, receive reminders and revise all in the one app!',
      comingSoon: true
    }
  ];

  // Duplicate features for seamless looping
  const loopedFeatures = [...features, ...features, ...features];

  // Styled components
  const CarouselContainer = styled(Box)({
    position: 'relative',
    width: '100%',
    maxWidth: '1000px',
    margin: '0 auto',
    marginTop: '40px'
  });

  const ScrollContainer = styled(Box)({
    display: 'flex',
    gap: '20px',
    overflowX: 'auto',
    scrollBehavior: 'smooth',
    padding: '10px',
    maxWidth: '1200px',
    margin: '0 auto',
    '&::-webkit-scrollbar': {
      display: 'none'
    },
    msOverflowStyle: 'none',
    scrollbarWidth: 'none'
  });

  const FeatureCard = styled(Card)({
    minWidth: '280px',
    maxWidth: '280px',
    height: '320px',
    borderRadius: '12px',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
    transition: 'transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out',
    position: 'relative',
    '&:hover': {
      transform: 'translateY(-4px)',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.15)'
    }
  });

  const FeatureCardContent = styled(CardContent)({
    padding: '24px',
    paddingTop: '48px',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'flex-start'
  });

  const FeatureTitle = styled(Typography)({
    fontSize: '1.75rem',
    fontWeight: 600,
    color: '#333',
    marginBottom: '12px',
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  });

  const FeatureDescription = styled(Typography)({
    fontSize: '1.1rem',
    color: '#666',
    lineHeight: 1.5,
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif'
  });

  const ComingSoonLabel = styled(Box)({
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: '#e0e0e0',
    color: '#666',
    fontSize: '0.75rem',
    fontWeight: 600,
    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
    padding: '6px 12px',
    borderTopRightRadius: '12px',
    borderBottomLeftRadius: '8px',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.1)'
  });

  const ArrowButton = styled(IconButton)(({ position }) => ({
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    [position]: '-20px',
    backgroundColor: '#fff',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
    width: '40px',
    height: '40px',
    zIndex: 2,
    '&:hover': {
      backgroundColor: '#f5f5f5',
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.2)'
    },
    '& .MuiSvgIcon-root': {
      fontSize: '24px',
      color: '#333'
    }
  }));


  const handleManualScroll = (direction) => {
    if (!scrollContainerRef.current) return;

    // Clear any existing timeout
    if (manualTimeoutRef.current) {
      clearTimeout(manualTimeoutRef.current);
    }

    // Enable manual scrolling mode (no re-render)
    manualScrollingRef.current = true;

    // Perform manual scroll from current position
    const scrollAmount = direction === 'right' ? 300 : -300;
    scrollContainerRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });

    // Resume auto-scroll after manual scroll completes (only if not hovered)
    manualTimeoutRef.current = setTimeout(() => {
      if (!isHoveredRef.current) {
        manualScrollingRef.current = false;
      }
    }, 1000);
  };

  const handleMouseEnter = () => {
    isHoveredRef.current = true;
    // Don't trigger re-render - just pause auto-scroll at current position
  };

  const handleMouseLeave = () => {
    isHoveredRef.current = false;
    // Clear any existing manual scroll timeout
    if (manualTimeoutRef.current) {
      clearTimeout(manualTimeoutRef.current);
    }
    // Reset manual scrolling state so auto-scroll can resume from current position (no re-render)
    manualScrollingRef.current = false;
  };

  const scrollLeft = () => {
    handleManualScroll('left');
  };

  const scrollRight = () => {
    handleManualScroll('right');
  };

  React.useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (scrollContainer) {
      // Start at the middle section to allow seamless scrolling in both directions
      const cardWidth = 300;
      scrollContainer.scrollLeft = features.length * cardWidth;

      return () => { };
    }
  }, []);

  // Auto-scroll effect
  React.useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;

    const autoScroll = () => {
      // Only auto-scroll if not in manual mode and not hovered
      if (manualScrollingRef.current || isHoveredRef.current) return;

      // Scroll continuously to the right at normal speed
      scrollContainer.scrollBy({ left: 1, behavior: 'auto' });
    };

    const intervalId = setInterval(autoScroll, 50); // Every 50ms for smooth movement

    return () => {
      clearInterval(intervalId);
    };
  }, []); // No dependencies - runs once and uses refs for all checks

  return (
    <CarouselContainer
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {showLeftArrow && (
        <ArrowButton position="left" onClick={scrollLeft}>
          <ChevronLeft />
        </ArrowButton>
      )}

      {showRightArrow && (
        <ArrowButton position="right" onClick={scrollRight}>
          <ChevronRight />
        </ArrowButton>
      )}

      <ScrollContainer ref={scrollContainerRef}>
        {loopedFeatures.map((feature, index) => (
          <FeatureCard key={`${feature.id}-${index}`}>
            {feature.comingSoon && (
              <ComingSoonLabel>
                Coming Soon
              </ComingSoonLabel>
            )}
            <FeatureCardContent>
              <FeatureTitle>
                {feature.title}
              </FeatureTitle>
              <FeatureDescription>
                {feature.description}
              </FeatureDescription>
            </FeatureCardContent>
          </FeatureCard>
        ))}
      </ScrollContainer>
    </CarouselContainer>
  );
};

export default FeatureCarousel;