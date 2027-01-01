import React, { useState } from 'react';
import { Box, Button } from '@mui/material';
import LoginPromptModal from '@v1/components/modals/LoginPromptModal';
import SocialLoginButton from '@v1/components/buttons/SocialLoginButton';
import { hasGuestAccounts } from '../../../guestAccounts';

const CONTENT_API = import.meta.env.PUBLIC_CONTENT_API || 'http://localhost:7072/api';
const APP_URL = import.meta.env.PUBLIC_APP_URL || 'http://localhost:3000';

const LoginContainer = ({
    appName = "memory lab",
    containerSx = {},
}) => {
    const [modalOpen, setModalOpen] = useState(false);
    const [emailLoading, setEmailLoading] = useState(false);
    const [socialLoading, setSocialLoading] = useState(false);
    const [emailLinkSent, setEmailLinkSent] = useState(false);
    const [error, setError] = useState(null);

    const handleGuestLogin = () => {
        window.location.href = `${APP_URL}/login?autoTrigger=guest`;
    };

    const handleEmailSubmit = async (email) => {
        setEmailLoading(true);
        setError(null);
        try {
            const response = await fetch(`${CONTENT_API}/authenticate/email-link`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, continueUrl: `${APP_URL}/login` }),
            });
            if (!response.ok) throw new Error('Failed to send sign-in link.');
            setEmailLinkSent(true);
        } catch (err) {
            setError(new Error('Could not send the login link. Please try again.'));
        } finally {
            setEmailLoading(false);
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

    const handleClose = () => {
        setModalOpen(false);
        setEmailLinkSent(false);
        setError(null);
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, ...containerSx }}>
            {/* Primary CTA */}
            <Button
                variant="contained"
                size="large"
                onClick={() => setModalOpen(true)}
                sx={{
                    width: '100%',
                    maxWidth: 320,
                    height: 56,
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: '1.125rem',
                    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                    borderRadius: 2,
                }}
            >
                Get {appName} free
            </Button>

            {/* Secondary CTA */}
            {hasGuestAccounts && (
                <Button
                    variant="outlined"
                    size="large"
                    onClick={handleGuestLogin}
                    sx={{
                        width: '100%',
                        maxWidth: 320,
                        height: 56,
                        textTransform: 'none',
                        fontWeight: 500,
                        fontSize: '1.075rem',
                        fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                        borderRadius: 2,
                        borderColor: 'divider',
                        color: 'text.secondary',
                        '&:hover': {
                            borderColor: 'primary.main',
                            backgroundColor: 'action.hover',
                        },
                    }}
                >
                    Try as a guest
                </Button>
            )}

            <LoginPromptModal
                open={modalOpen}
                onClose={handleClose}
                onEmailSubmit={handleEmailSubmit}
                isEmailLoading={emailLoading}
                emailLinkSent={emailLinkSent}
                error={error}
                title="Sign up or Log in to unlock the full experience:"
            >
                <Box sx={{ display: 'flex', gap: 2 }}>
                    <SocialLoginButton
                        variant="google"
                        shape="square"
                        disabled={socialLoading || emailLoading}
                        onClick={handleGoogleRedirect}
                    />
                    <SocialLoginButton
                        variant="apple"
                        shape="square"
                        disabled={socialLoading || emailLoading}
                        onClick={handleAppleRedirect}
                    />
                </Box>
            </LoginPromptModal>
        </Box>
    );
};

export default LoginContainer;
