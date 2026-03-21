import { useState } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  IconButton,
  Dialog,
  DialogContent,
  Chip,
} from '@mui/material';
import AddCircleOutlineOutlinedIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import CloseIcon from '@mui/icons-material/Close';
import AssistantOutlinedIcon from '@mui/icons-material/AssistantOutlined';
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined';
import RepeatOutlinedIcon from '@mui/icons-material/RepeatOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import HelpCenterOutlinedIcon from '@mui/icons-material/HelpCenterOutlined';
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';

const FEATURES = [
  {
    id: 'local-first',
    icon: <CloudOffOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Local-First & Offline',
    tagline: 'Your data, always available',
    description: 'Your data is stored directly on your device — no account needed to get started. Works fully offline and syncs automatically when you\'re back online. Your notes stay yours.',
    comingSoon: false,
  },
  {
    id: 'ai-understanding',
    icon: <AssistantOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'AI-Assisted Understanding',
    tagline: 'An agent built for deep learning',
    description: 'Our AI agent is equipped with encoding tools and skills designed to help you genuinely understand what you\'re learning — not just memorise it. Ask questions, break down complex ideas, and build lasting comprehension.',
    comingSoon: false,
  },
  {
    id: 'spaced-repetition',
    icon: <RepeatOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Spaced Repetition',
    tagline: 'Scientifically timed reminders',
    description: 'The SM-2 algorithm schedules each note for review at the exact moment before you\'d forget it. Rate your recall and the schedule adapts automatically.',
    comingSoon: false,
    image: '/img/forgetting-curve.png',
  },
  {
    id: 'exercises',
    icon: <StyleOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Exercises',
    tagline: 'Flashcards, cloze, and quizzes',
    description: 'Create flashcards, cloze (fill-in-the-blank), and auto-generated quiz questions from your notes. Combine active recall with spaced repetition for maximum retention.',
    comingSoon: false,
  },
  {
    id: 'topics',
    icon: <AccountTreeOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Knowledge Base',
    tagline: 'Organise your learning',
    description: 'Structure notes into topics, subtopics, and rich-text pages. Build a personal knowledge base that grows with you.',
    comingSoon: false,
  },
  {
    id: 'chrome-extension',
    icon: <ExtensionOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Chrome Extension',
    tagline: 'Capture from anywhere',
    description: 'Install the browser extension to capture notes, highlights, and insights while browsing — without leaving the page.',
    comingSoon: false,
    image: '/img/extension.png',
  },
  {
    id: 'anki',
    icon: <SyncOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Anki Integration',
    tagline: 'Works with your existing workflow',
    description: 'Export notes and exercises to Anki via AnkiConnect, or sync directly. Use memory lab alongside your existing Anki workflow without starting from scratch.',
    comingSoon: true,
  },
  {
    id: 'guided-learning',
    icon: <MenuBookOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Guided Learning',
    tagline: 'Learn with me — through your documents',
    description: 'Upload documents or sources and let memory lab guide you through them — similar to study modes in ChatGPT or Copilot, but with a "learn with me" approach that actively builds your understanding as you go.',
    comingSoon: true,
  },
];

const VideoPlaceholder = () => (
  <Box sx={{
    width: '100%',
    paddingTop: '56.25%',
    position: 'relative',
    borderRadius: '8px',
    overflow: 'hidden',
    backgroundColor: '#f0f0f0',
    mb: 3,
  }}>
    <Box sx={{
      position: 'absolute',
      inset: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: 'text.secondary',
    }}>
      <Typography variant="body2" sx={{ opacity: 0.5 }}>Video coming soon</Typography>
    </Box>
  </Box>
);

const FeaturesGrid = () => {
  const [selected, setSelected] = useState(null);

  return (
    <>
      <Box sx={{
        display: 'grid',
        gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: '1fr 1fr 1fr 1fr' },
        gridAutoRows: '1fr',
        gap: 3,
        mt: 5,
      }}>
        {FEATURES.map((feature) => (
          <Card
            key={feature.id}
            elevation={0}
            sx={{
              borderRadius: '12px',
              border: '1px solid',
              borderColor: 'divider',
              position: 'relative',
              textAlign: 'left',
              height: '100%',
              transition: 'box-shadow 0.2s ease, transform 0.2s ease',
              '&:hover': {
                boxShadow: '0 6px 24px rgba(0,0,0,0.1)',
                transform: 'translateY(-2px)',
              },
            }}
          >
            {feature.comingSoon && (
              <Chip
                label="Coming soon"
                size="small"
                sx={{
                  position: 'absolute',
                  top: 12,
                  right: 12,
                  fontSize: '0.65rem',
                  height: 20,
                  backgroundColor: '#f0f0f0',
                  color: 'text.secondary',
                }}
              />
            )}
            <CardContent sx={{ px: 3, pt: 4, pb: '80px !important' }}>
              <Box sx={{ color: 'primary.main', mb: 2 }}>
                {feature.icon}
              </Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.75 }}>
                {feature.title}
              </Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.8rem', lineHeight: 1.5 }}>
                {feature.tagline}
              </Typography>
            </CardContent>

            <IconButton
              size="medium"
              onClick={() => setSelected(feature)}
              sx={{
                position: 'absolute',
                bottom: 10,
                right: 10,
                color: 'primary.main',
                opacity: 0.7,
                '&:hover': { opacity: 1 },
              }}
            >
              <AddCircleOutlineOutlinedIcon sx={{ fontSize: '1.8rem' }} />
            </IconButton>
          </Card>
        ))}
      </Box>

      <Dialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        maxWidth="sm"
        fullWidth
      >
        {selected && (
          <DialogContent sx={{ p: 6 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 3 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{ color: 'primary.main' }}>{selected.icon}</Box>
                <Box>
                  <Typography variant="h2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                    {selected.title}
                  </Typography>
                  <Typography variant="body1" sx={{ color: 'text.secondary' }}>
                    {selected.tagline}
                  </Typography>
                </Box>
              </Box>
              <IconButton size="small" onClick={() => setSelected(null)}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </Box>

            {selected.image ? (
              <Box
                component="img"
                src={selected.image}
                alt={selected.title}
                sx={{ width: '100%', borderRadius: '8px', mb: 3, display: 'block' }}
              />
            ) : (
              <VideoPlaceholder />
            )}

            <Typography variant="body1" sx={{ color: 'text.secondary', lineHeight: 1.7 }}>
              {selected.description}
            </Typography>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
};

export default FeaturesGrid;
