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

const GraphSimulationPanel = () => {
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
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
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
  );
};

export default GraphSimulationPanel;
