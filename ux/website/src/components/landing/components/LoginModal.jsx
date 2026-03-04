import React, { useState } from 'react';
import {
    Box,
    Typography,
    CircularProgress,
    Alert,
    TextField,
    Button,
    Dialog,
    DialogContent,
    IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CheckIcon from '@mui/icons-material/Check';
import SocialLoginButton from '@shared/components/buttons/SocialLoginButton';

const CONTENT_API = import.meta.env.PUBLIC_CONTENT_API || 'http://localhost:7072/api';
const APP_URL = import.meta.env.PUBLIC_APP_URL || 'http://localhost:3000';

export const DEFAULT_FEATURES = [
    'Sync notes across all devices',
    'Cloud backup & restore',
    'Revision reminders',
    'AI-powered learning',
    'And more...',
];

const Divider = ({ label }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', my: 2 }}>
        <Box sx={{ flex: 1, height: '1px', backgroundColor: 'divider' }} />
        <Typography
            variant="body2"
            sx={{ px: 2, color: 'text.secondary', fontSize: '13px', fontWeight: 400 }}
        >
            {label}
        </Typography>
        <Box sx={{ flex: 1, height: '1px', backgroundColor: 'divider' }} />
    </Box>
);

/**
 * LoginModal - Modal with email + social sign-in options.
 *
 * @param {boolean} props.open
 * @param {Function} props.onClose
 * @param {string[]} [props.features]
 */
const LoginModal = ({ open, onClose, features = DEFAULT_FEATURES }) => {
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [socialLoading, setSocialLoading] = useState(false);
    const [error, setError] = useState(null);
    const [linkSent, setLinkSent] = useState(false);

    const handleEmailSubmit = async (e) => {
        e.preventDefault();
        if (!email.trim()) return;

        setLoading(true);
        setError(null);

        try {
            const response = await fetch(`${CONTENT_API}/authenticate/email-link`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: email.trim(), continueUrl: `${APP_URL}/login` }),
            });

            if (!response.ok) throw new Error('Failed to send sign-in link.');
            setLinkSent(true);
        } catch (err) {
            console.error('Email sending error:', err);
            setError('Could not send the login link. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleRedirect = () => {
        setSocialLoading(true);
        window.location.href = `${APP_URL}/login?autoTrigger=google`;
    };

    const handleAppleRedirect = () => {
        setSocialLoading(true);
        window.location.href = `${APP_URL}/login?autoTrigger=apple`;
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            maxWidth="sm"
            fullWidth
            PaperProps={{
                sx: { borderRadius: 2, maxWidth: 600 },
            }}
        >
            <DialogContent sx={{ p: 4, position: 'relative' }}>
                {/* Close button */}
                <IconButton
                    onClick={onClose}
                    sx={{ position: 'absolute', right: 8, top: 8, color: 'text.secondary' }}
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
                        Sign up or Log in to unlock the full experience:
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

                {/* Email section */}
                <Divider label="Sign up or log in with" />
                {linkSent ? (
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
                            disabled={socialLoading || loading}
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
                            disabled={loading || socialLoading}
                            sx={{
                                maxWidth: 360,
                                height: 48,
                                textTransform: 'none',
                                fontWeight: 500,
                                fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                            }}
                            startIcon={loading ? <CircularProgress size={18} /> : null}
                        >
                            {loading ? 'Sending...' : 'Continue'}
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

                {/* Social login buttons */}
                <Divider label="or continue with" />
                <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2 }}>
                    <SocialLoginButton
                        variant="google"
                        shape="square"
                        disabled={socialLoading || loading}
                        onClick={handleGoogleRedirect}
                    />
                    <SocialLoginButton
                        variant="apple"
                        shape="square"
                        disabled={socialLoading || loading}
                        onClick={handleAppleRedirect}
                    />
                </Box>

                {socialLoading && (
                    <Typography
                        variant="body2"
                        sx={{
                            color: 'text.secondary',
                            mt: 2,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 1,
                        }}
                    >
                        <CircularProgress size={16} />
                        Opening sign-in window...
                    </Typography>
                )}

                {error && (
                    <Alert severity="error" sx={{ mt: 2, borderRadius: 2 }}>
                        {error}
                    </Alert>
                )}

                {/* Terms footer */}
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
                    <a href="/terms-of-use" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Terms of Use</a>
                    {' '}and{' '}
                    <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Privacy Policy</a>
                </Typography>
            </DialogContent>
        </Dialog>
    );
};

export default LoginModal;
