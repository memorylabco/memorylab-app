import {
  Box,
  Typography,
  Card,
  CardContent,
  IconButton,
  Chip,
} from '@mui/material';
import AddCircleOutlineOutlinedIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import AssistantOutlinedIcon from '@mui/icons-material/AssistantOutlined';
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined';
import RepeatOutlinedIcon from '@mui/icons-material/RepeatOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';

const FEATURES = [
  {
    id: 'local-first',
    icon: <CloudOffOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Local-First & Offline',
    tagline: 'Your data, always available',
    comingSoon: false,
  },
  {
    id: 'ai-understanding',
    icon: <AssistantOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'AI Companion',
    tagline: 'An agent built for deep learning',
    comingSoon: false,
    url: 'https://www.memorylab.co/docs/ai-companion',
  },
  {
    id: 'spaced-repetition',
    icon: <RepeatOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Spaced Repetition',
    tagline: 'Scientifically timed reminders',
    comingSoon: false,
    url: '/docs/spaced-repetition',
  },
  {
    id: 'exercises',
    icon: <StyleOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Exercises',
    tagline: 'Flashcards, cloze, and quizzes',
    comingSoon: false,
    url: '/docs/flashcards',
  },
  {
    id: 'topics',
    icon: <AccountTreeOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Knowledge Base',
    tagline: 'Organise your learning',
    comingSoon: false,
    url: '/docs/topics',
  },
  {
    id: 'progress-tracking',
    icon: <TrendingUpOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Progress Tracking',
    tagline: 'See how your learning compounds',
    comingSoon: false,
    url: '/docs/progress',
  },
  {
    id: 'anki',
    icon: <SyncOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Anki Integration',
    tagline: 'Works with your existing workflow',
    comingSoon: true,
  },
  {
    id: 'guided-learning',
    icon: <MenuBookOutlinedIcon sx={{ fontSize: '2rem' }} />,
    title: 'Guided Learning',
    tagline: 'Learn with me — through your documents',
    comingSoon: true,
  },
];

const FeaturesGrid = () => {
  return (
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
            disabled={!feature.url}
            component={feature.url ? 'a' : 'button'}
            href={feature.url}
            target={feature.url ? '_blank' : undefined}
            rel={feature.url ? 'noopener noreferrer' : undefined}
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
  );
};

export default FeaturesGrid;
