import React from 'react';
import { Box, Button, Typography } from '@mui/material';

const GoogleIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);

const AppleIcon = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" />
  </svg>
);

const focusColor = (variant) => variant === 'google' ? '#4285f440' : '#007aff40';

const baseSx = {
  backgroundColor: '#fff',
  color: '#1f1f1f',
  border: '1px solid #dadce0',
  textTransform: 'none',
  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.1)',
  transition: 'all 0.2s ease-in-out',
  '&:hover': {
    backgroundColor: '#f8f9fa',
    border: '1px solid #c4c7c5',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.15)',
    transform: 'translateY(-1px)',
  },
  '&:active': {
    transform: 'translateY(0)',
    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.1)',
  },
  '&:disabled': {
    backgroundColor: '#f1f3f4',
    color: '#80868b',
    border: '1px solid #f1f3f4',
    transform: 'none',
    boxShadow: 'none',
    cursor: 'not-allowed',
  },
};

/**
 * Platform-agnostic Social Login Button Component
 *
 * @param {Object} props
 * @param {string} props.variant - Button variant ('google' or 'apple')
 * @param {string} [props.shape] - Button shape ('wide' or 'square')
 * @param {function} props.onClick - Click handler
 * @param {boolean} props.disabled - Whether button is disabled
 * @param {boolean} props.loading - Whether button is in loading state
 */
const SocialLoginButton = ({
  variant,
  shape = 'wide',
  onClick,
  disabled = false,
  loading = false
}) => {
  const icon = variant === 'google' ? <GoogleIcon size={shape === 'square' ? 28 : 20} /> : <AppleIcon size={shape === 'square' ? 28 : 22} />;
  const label = variant === 'google' ? 'Google' : 'Apple';

  if (shape === 'square') {
    return (
      <Button
        onClick={onClick}
        disabled={disabled || loading}
        disableRipple
        sx={{
          ...baseSx,
          borderRadius: '12px',
          padding: '12px',
          width: '80px',
          minWidth: '80px',
          height: '80px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          '&:focus': {
            backgroundColor: '#f8f9fa',
            outline: 'none',
            boxShadow: `0 0 0 2px ${focusColor(variant)}`,
          },
        }}
      >
        {icon}
        <Typography
          sx={{
            fontSize: '13px',
            fontWeight: 500,
            fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
            color: 'inherit',
          }}
        >
          {label}
        </Typography>
      </Button>
    );
  }

  return (
    <Box sx={{
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: '12px',
      minHeight: '48px',
    }}>
      <Button
        onClick={onClick}
        disabled={disabled || loading}
        startIcon={<Box sx={{ mr: 1.5, display: 'flex' }}>{icon}</Box>}
        disableRipple
        sx={{
          ...baseSx,
          borderRadius: '8px',
          padding: '12px 24px',
          fontSize: '14px',
          fontWeight: '500',
          minWidth: '280px',
          height: '48px',
          fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
          '&:focus': {
            backgroundColor: '#f8f9fa',
            outline: 'none',
            boxShadow: `0 0 0 2px ${focusColor(variant)}`,
          },
        }}
      >
        Continue with {label}
      </Button>
    </Box>
  );
};

export default SocialLoginButton;
