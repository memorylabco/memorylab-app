import { Box, Typography } from '@mui/material';

const ORGS = [
  { name: 'Microsoft', src: '/img/microsoft-logo.png' },
  { name: 'University of Melbourne', src: '/img/the-university-of-melbourne-logo.png' },
  { name: 'RMIT University', src: '/img/rmit-university-logo.png' },
  { name: 'Australian Catholic University', src: '/img/acu-logo.png' },
];

const SocialProof = () => {
  return (
    <Box sx={{ textAlign: 'center', py: 6 }}>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          fontWeight: 500,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          fontSize: '0.75rem',
          mb: 4,
        }}
      >
        Used by language learners, professionals, and students from
      </Typography>

      <Box sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: { xs: 4, md: 8 },
      }}>
        {ORGS.map(({ name, src }) => (
          <Box
            key={name}
            component="img"
            src={src}
            alt={name}
            title={name}
            sx={{
              height: { xs: 28, md: 36 },
              width: 'auto',
              maxWidth: 140,
              objectFit: 'contain',
              filter: 'grayscale(100%)',
              opacity: 0.55,
              transition: 'opacity 0.2s ease, filter 0.2s ease',
              '&:hover': {
                filter: 'grayscale(0%)',
                opacity: 1,
              },
            }}
          />
        ))}
      </Box>
    </Box>
  );
};

export default SocialProof;
