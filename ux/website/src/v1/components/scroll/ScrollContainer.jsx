import { useRef, useState, useCallback } from 'react';
import { Box } from '@mui/material';
import BackToTopButton from '../ui/BackToTopButton';

/**
 * ScrollContainer Component
 *
 * A reusable container component that implements the custom scrollbar styling
 * across all UX clients.
 *
 * @param {React.ReactNode} props.children - Content to be scrolled
 * @param {Object} props.sx - Additional Material-UI sx styles
 * @param {string} props.className - Additional CSS classes
 * @param {Function} props.onScroll - Scroll event handler
 * @param {React.Ref} props.scrollRef - Ref to the scroll container
 * @param {string} props.direction - Scroll direction: 'vertical' | 'horizontal' | 'both'
 * @param {boolean} props.smooth - Enable smooth scrolling
 * @param {Object} props.style - Inline styles for non-MUI usage
 * @param {boolean} props.showBackToTop - Show a back-to-top button when scrolled down
 */
const ScrollContainer = ({
  children,
  sx = {},
  className = '',
  onScroll,
  scrollRef,
  direction = 'vertical',
  smooth = true,
  style = {},
  showBackToTop = false,
  ...props
}) => {
  const internalRef = useRef(null);
  const [showButton, setShowButton] = useState(false);

  // Merge external scrollRef with internal ref
  const setRef = useCallback((node) => {
    internalRef.current = node;
    if (!scrollRef) return;
    if (typeof scrollRef === 'function') {
      scrollRef(node);
    } else {
      scrollRef.current = node;
    }
  }, [scrollRef]);

  const handleScroll = useCallback((e) => {
    setShowButton((internalRef.current?.scrollTop ?? 0) > 200);
    onScroll?.(e);
  }, [onScroll]);

  const handleScrollToTop = useCallback(() => {
    internalRef.current?.scrollTo({ top: 0 });
  }, []);

  // Modern scrollbar styles
  const scrollbarStyles = {
    '&::-webkit-scrollbar': {
      width: '6px',
      height: '6px',
    },
    '&::-webkit-scrollbar-track': {
      background: (theme) => theme?.palette?.mode === 'dark'
        ? 'rgba(255, 255, 255, 0.05)'
        : 'rgba(0, 0, 0, 0.05)',
      borderRadius: '3px',
    },
    '&::-webkit-scrollbar-thumb': {
      background: 'rgba(128, 128, 128, 0.4)',
      borderRadius: '3px',
      transition: 'background 0.2s ease',
    },
    '&::-webkit-scrollbar-thumb:hover': {
      background: 'rgba(128, 128, 128, 0.6)',
    },
    '&::-webkit-scrollbar-thumb:active': {
      background: 'rgba(128, 128, 128, 0.8)',
    },
    scrollbarWidth: 'thin',
    scrollbarColor: (theme) => theme?.palette?.mode === 'dark'
      ? 'rgba(128, 128, 128, 0.4) rgba(255, 255, 255, 0.05)'
      : 'rgba(128, 128, 128, 0.4) rgba(0, 0, 0, 0.05)',
  };

  // Overflow styles based on direction
  const overflowStyles = {
    vertical: { overflowY: 'auto', overflowX: 'hidden', overflowAnchor: 'none' },
    horizontal: { overflowX: 'auto', overflowY: 'hidden' },
    both: { overflow: 'auto', overflowAnchor: 'none' }
  };

  // Scroll behavior
  const scrollBehavior = smooth ? { scrollBehavior: 'smooth' } : {};

  if (showBackToTop) {
    // Outer Box: owns sizing (sx) + positioning context for the button.
    // Inner Box: fills the outer box and handles scrolling.
    // This ensures `bottom: 16` on BackToTopButton is relative to the
    // visible viewport of the scroll area, not the full scroll height.
    return (
      <Box sx={{ position: 'relative', ...sx }} style={style} className={className}>
        <Box
          ref={setRef}
          onScroll={handleScroll}
          sx={{
            position: 'absolute',
            inset: 0,
            ...overflowStyles[direction],
            ...scrollBehavior,
            ...scrollbarStyles,
          }}
          {...props}
        >
          {children}
        </Box>
        <BackToTopButton show={showButton} onClick={handleScrollToTop} position="absolute" />
      </Box>
    );
  }

  // Standard single-element scroll container
  return (
    <Box
      ref={scrollRef}
      onScroll={onScroll}
      className={className}
      sx={{
        ...overflowStyles[direction],
        ...scrollBehavior,
        ...scrollbarStyles,
        ...sx,
      }}
      style={style}
      {...props}
    >
      {children}
    </Box>
  );
};

export default ScrollContainer;
