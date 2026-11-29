import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  Box,
  Typography,
  Button,
  TextField,
  CircularProgress,
  Alert,
  IconButton
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CheckIcon from '@mui/icons-material/Check';
import PageLoader from '../loading/PageLoader.jsx';

const DEFAULT_FEATURES = [
  'Sync notes across all devices',
  'Cloud backup & restore',
  'Revision reminders',
  'AI-powered learning',
  'And more...'
];

const Divider = ({ label }) => (
  <Box sx={{
    display: 'flex',
    alignItems: 'center',
    my: 2,
  }}>
    <Box sx={{ flex: 1, height: '1px', backgroundColor: 'divider' }} />
    <Typography
      variant="body2"
      sx={{
        px: 2,
        color: 'text.secondary',
        fontSize: '13px',
        fontWeight: 400,
      }}
    >
      {label}
    </Typography>
    <Box sx={{ flex: 1, height: '1px', backgroundColor: 'divider' }} />
  </Box>
);

/**
 * LoginPromptModal - Shared modal prompting guest users to sign in.
 *
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is open
 * @param {Function} props.onClose - Callback when modal closes
 * @param {Function} [props.onEmailSubmit] - Callback with email for passwordless sign-in
 * @param {boolean} [props.isEmailLoading] - Loading state for email submission
 * @param {boolean} [props.emailLinkSent] - Whether email link was sent successfully
 * @param {Error} [props.error] - Error to display
 * @param {string[]} [props.features] - List of features to display
 * @param {React.ReactNode} [props.children] - Social login buttons
 */
const LoginPromptModal = ({
  open = false,
  onClose,
  onEmailSubmit,
  isEmailLoading = false,
  emailLinkSent = false,
  error = null,
  features = DEFAULT_FEATURES,
  title = "You're using a guest account. Sign up to unlock the full experience:",
  isLoading = false,
  loadingMessage,
  children
}) => {
  const [email, setEmail] = useState('');

  const handleEmailSubmit = (e) => {
    e.preventDefault();
    if (email.trim()) {
      onEmailSubmit?.(email.trim());
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: 2,
          maxWidth: 600
        }
      }}
    >
      <DialogContent sx={{ p: 4, position: 'relative' }}>
        {isLoading && loadingMessage ? (
          <>
            <IconButton
              onClick={onClose}
              sx={{ position: 'absolute', right: 8, top: 8, color: 'text.secondary' }}
            >
              <CloseIcon />
            </IconButton>
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', py: 6, gap: 3 }}>
              <CircularProgress />
              <Typography variant="body2" color="text.secondary" textAlign="center">
                {loadingMessage}
              </Typography>
            </Box>
          </>
        ) : (
        <>
        <PageLoader loading={isLoading} position="absolute" zIndex={10} />
        <IconButton
          onClick={onClose}
          sx={{
            position: 'absolute',
            right: 8,
            top: 8,
            color: 'text.secondary'
          }}
        >
          <CloseIcon />
        </IconButton>

        {/* Feature list */}
        <Box sx={{ mb: 3 }}>
          <Typography
            variant="body1"
            sx={{
              color: 'text.primary',
              fontWeight: 600,
              mb: 2,
              fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
            }}
          >
            {title}
          </Typography>
          <Box sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            gap: 0.5,
          }}>
            {features.map((feature, index) => (
              <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
                <CheckIcon sx={{ color: 'primary.main', fontSize: 20, flexShrink: 0 }} />
                <Typography variant="body1" sx={{ color: 'text.secondary' }}>
                  {feature}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>

        {/* Email link section */}
        {onEmailSubmit && (
          <>
            <Divider label="Sign up or log in with" />
            {emailLinkSent ? (
              <Alert severity="success" sx={{ borderRadius: 2 }}>
                Check your inbox! We've sent you a link to sign in.
              </Alert>
            ) : (
              <Box
                component="form"
                onSubmit={handleEmailSubmit}
                sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, alignItems: 'center' }}
              >
                <TextField
                  fullWidth
                  type="email"
                  placeholder="Enter your email address..."
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  disabled={isLoading || isEmailLoading}
                  sx={{
                    '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': {
                      borderColor: 'primary.main',
                    },
                    maxWidth: 360,
                  }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  fullWidth
                  disabled={isLoading || isEmailLoading}
                  sx={{
                    maxWidth: 360,
                    height: 48,
                    textTransform: 'none',
                    fontWeight: 500,
                    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                  }}
                  startIcon={isEmailLoading ? <CircularProgress size={18} /> : null}
                >
                  {isEmailLoading ? 'Sending...' : 'Continue'}
                </Button>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                  }}
                >
                  You will receive an email link to sign up or log in
                </Typography>
              </Box>
            )}
          </>
        )}

        {/* Social login buttons */}
        {children && (
          <>
            <Divider label="or continue with" />
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {children}
            </Box>
          </>
        )}

        {error && (
          <Alert
            severity="error"
            sx={{ mt: 2, borderRadius: 2 }}
          >
            {error.message || 'Login failed. Please try again.'}
          </Alert>
        )}

        <Typography
          variant="caption"
          sx={{
            display: 'block',
            color: 'text.secondary',
            mt: 3,
            textAlign: 'center',
            fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
            fontSize: '11px',
            lineHeight: 1.5,
          }}
        >
          By continuing, you acknowledge that you understand and agree to the{' '}
          <a href="https://www.memorylab.co/terms-of-use" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Terms of Use</a>
          {' '}and{' '}
          <a href="https://www.memorylab.co/privacy-policy" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Privacy Policy</a>
        </Typography>
        </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default LoginPromptModal;
