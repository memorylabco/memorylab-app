import React, { useState } from 'react';
import {
    Box,
    Typography,
    CircularProgress,
    Alert,
    TextField,
    Button
} from '@mui/material';
import SocialLoginButton from '@shared/components/buttons/SocialLoginButton';
import LogoContainer from '@shared/components/auth/LogoContainer';

const CONTENT_API = import.meta.env.PUBLIC_CONTENT_API || 'http://localhost:3000/api';
const APP_URL = import.meta.env.PUBLIC_APP_URL || 'http://localhost:5173';

const LoginContainer = ({
    appName = "Memory Lab",
    tagline = "Log in to continue your learning journey",
    containerSx = {},
    cardSx = {}
}) => {
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [socialLoading, setSocialLoading] = useState(false);
    const [error, setError] = useState(null);
    const [linkSent, setLinkSent] = useState(false);

    const handleEmailSubmit = async (e) => {
        e.preventDefault();
        if (!email) return;

        setLoading(true);
        setError(null);

        try {
            const response = await fetch(`${CONTENT_API}/authenticate/email-link`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                // The return URL should be the main webapp, not the website
                body: JSON.stringify({ email, continueUrl: `${APP_URL}/login` }),
            });

            if (!response.ok) {
                throw new Error('Failed to send sign-in link.');
            }

            setLinkSent(true);
            // We don't save the email to localStorage here on the website.
            // Firebase will ask the user to confirm it when they click the link on the webapp.
        } catch (err) {
            console.error('Email sending error:', err);
            setError('Could not send the login link. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleRedirect = () => {
        setSocialLoading(true);
        // We use the extensionAuth route to auto-trigger the OAuth flow
        // The return URL is encoded in the state param
        const stateUrl = `${APP_URL}/login`;
        window.location.href = `${APP_URL}/auth?extensionAuth=true&provider=google&websiteAuth=true`;
    };

    const handleAppleRedirect = () => {
        setSocialLoading(true);
        const stateUrl = `${APP_URL}/login`;
        window.location.href = `${APP_URL}/auth?extensionAuth=true&provider=apple&websiteAuth=true`;
    };

    const renderDivider = (label) => (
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

    return (
        <Box>
            <Box sx={{ textAlign: 'center', py: 0 }}>
                {linkSent ? (
                    <Box sx={{ textAlign: 'center' }}>
                        <Alert severity="success" sx={{ mb: 2, borderRadius: 2, textAlign: 'left' }}>
                            Check your inbox! We've sent a sign-in link to {email}.
                        </Alert>
                        <Typography
                            variant="body2"
                            component="span"
                            onClick={() => {
                                setLinkSent(false);
                                setEmail('');
                            }}
                            sx={{
                                color: 'primary.main',
                                cursor: 'pointer',
                                fontSize: '13px',
                                fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                                '&:hover': { textDecoration: 'underline' }
                            }}
                        >
                            Use a different email
                        </Typography>
                    </Box>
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
                            }}
                        />
                        <Button
                            type="submit"
                            variant="contained"
                            fullWidth
                            disabled={loading || socialLoading}
                            sx={{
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
                            You will receive an email link to log in
                        </Typography>
                    </Box>
                )}

                {renderDivider('or continue with')}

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

                {socialLoading && !loading && (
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
            </Box>
        </Box>
    );
};

export default LoginContainer;
