import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';

const APP_URL = 'https://app.memorylab.co';

const Container = styled(Box)(({ theme }) => ({
  textAlign: 'center',
  padding: theme.spacing(4, 2),
  backgroundColor: '#fff',
  borderRadius: '16px',
  boxShadow: '0 4px 20px rgba(0, 0, 0, 0.08)',
  border: '1px solid #eaeaea',
}));

const ActionButton = styled(Button)(({ theme }) => ({
  backgroundColor: theme.palette.primary.main,
  color: '#fff',
  padding: '12px 32px',
  fontSize: '1.1rem',
  fontWeight: 600,
  borderRadius: '8px',
  textTransform: 'none',
  width: '100%',
  '&:hover': {
    backgroundColor: theme.palette.primary.dark,
  },
}));

const LoginContainer = () => {
  return (
    <Container>
      <Typography variant="h5" sx={{ mb: 2, fontWeight: 600, color: '#333' }}>
        Ready to start learning?
      </Typography>
      <Typography sx={{ mb: 4, color: '#666' }}>
        Join Memory Lab and accelerate your learning journey today.
      </Typography>
      <ActionButton component="a" href={`${APP_URL}/login`} sx={{ textDecoration: 'none' }}>
        Log in / Sign up
      </ActionButton>
    </Container>
  );
};

export default LoginContainer;

