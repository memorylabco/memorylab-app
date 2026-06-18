import React, { useState, useEffect, useRef } from 'react';
import { Box, Typography } from '@mui/material';
import NoteGraph from '@shared/components/graph/NoteGraph';

const MOCK_NOTES = [
  { id: 'n1', title: 'Growth Mindset',      content: 'Fuels [[n2|Deliberate Practice]] and shapes [[n3|Metacognition]].' },
  { id: 'n2', title: 'Deliberate Practice', content: 'Requires [[n1|Growth Mindset]]. Leads to [[n4|Deep Work]] and [[n5|Flow State]].' },
  { id: 'n3', title: 'Metacognition',       content: 'Informed by [[n1|Growth Mindset]]. Improves [[n6|Active Recall]].' },
  { id: 'n4', title: 'Deep Work',           content: 'Built on [[n2|Deliberate Practice]]. Enables [[n5|Flow State]].' },
  { id: 'n5', title: 'Flow State',          content: 'Emerges from [[n2|Deliberate Practice]] and [[n4|Deep Work]].' },
  { id: 'n6', title: 'Active Recall',       content: 'Strengthened by [[n3|Metacognition]]. Pairs with [[n7|Spaced Repetition]].' },
  { id: 'n7', title: 'Spaced Repetition',   content: 'Amplifies [[n6|Active Recall]]. See also [[Productive Struggle]].' },
];

const BULLETS = [
  {
    label: 'Link ideas with [[wiki-links]]',
    body: 'Type [[note title]] inside any note to connect two concepts. Build chains of understanding, not isolated silos.',
  },
  {
    label: 'AI surfaces what\'s related',
    body: 'As you capture ideas, your AI companion searches your existing notes and suggests related concepts.',
  },
  {
    label: 'Watch your knowledge graph grow',
    body: 'The connections view reveals clusters, gaps, and how deeply you\'ve explored a topic — at a glance.',
  },
];

const ElaborativeLearningSection = () => {
  const [activated, setActivated] = useState(false);
  const [hovered, setHovered] = useState(false);
  const graphRef = useRef(null);

  useEffect(() => {
    if (!activated) return;
    const handleClickOutside = (e) => {
      if (graphRef.current && !graphRef.current.contains(e.target)) {
        setActivated(false);
        setHovered(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [activated]);

  return (
  <Box
    sx={{
      display: 'flex',
      flexDirection: { xs: 'column', md: 'row' },
      alignItems: 'stretch',
      gap: { xs: 4, md: 6 },
      mt: 6,
    }}
  >
    {/* Left: graph simulation */}
    <Box sx={{ flex: '1 1 50%', display: 'flex', flexDirection: 'column' }}>
      <Box
        ref={graphRef}
        sx={{
          position: 'relative',
          width: '100%',
          flex: 1,
          minHeight: { xs: 320, sm: 380, md: 420 },
          borderRadius: 2,
          border: '1px solid',
          borderColor: 'divider',
          overflow: 'hidden',
        }}
      >
        {/* Graph — pointer events disabled until activated */}
        <Box sx={{ position: 'absolute', inset: 0, pointerEvents: activated ? 'auto' : 'none' }}>
          <NoteGraph notes={MOCK_NOTES} hoverColor="#fba73b" />
        </Box>

        {/* Activation overlay — visible only on hover */}
        {!activated && (
          <Box
            onClick={() => setActivated(true)}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            sx={{
              position: 'absolute',
              inset: 0,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: hovered ? 'rgba(0,0,0,0.06)' : 'transparent',
              transition: 'background-color 0.2s ease',
            }}
          >
            {hovered && (
              <Box
                sx={{
                  bgcolor: 'rgba(255,255,255,0.92)',
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: '20px',
                  px: 2,
                  py: 0.75,
                }}
              >
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  Click to interact
                </Typography>
              </Box>
            )}
          </Box>
        )}
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1, textAlign: 'center' }}>
        {activated
          ? 'Hover to highlight connections, drag to reposition.'
          : 'Click the graph to interact.'}
      </Typography>
    </Box>

    {/* Right: bullets */}
    <Box sx={{ flex: '1 1 50%', textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {BULLETS.map(({ label, body }) => (
          <Box
            key={label}
            component="li"
            sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 2.5 }}
          >
            <Box
              sx={{
                mt: '5px',
                flexShrink: 0,
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: 'primary.main',
              }}
            />
            <Box>
              <Typography
                component="span"
                variant="h3"
                sx={{ color: '#333', display: 'block', mb: 0.5 }}
              >
                {label}
              </Typography>
              <Typography variant="body1" sx={{ color: '#666' }}>
                {body}
              </Typography>
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  </Box>
  );
};

export default ElaborativeLearningSection;
