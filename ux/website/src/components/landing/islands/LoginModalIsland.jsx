import { useEffect, useState } from 'react';
import { ThemeProvider } from '@mui/material/styles';
import { Box } from '@mui/material';
import LoginPromptModal from '@shared/components/modals/LoginPromptModal';
import SocialLoginButton from '@shared/components/buttons/SocialLoginButton';
import theme from '../../theme';

const CONTENT_API = import.meta.env.PUBLIC_CONTENT_API || 'http://localhost:7072/api';
const APP_URL = import.meta.env.PUBLIC_APP_URL || 'http://localhost:3000';

// Modal-only island: the visible CTA buttons are static HTML in index.astro
// and open this modal by dispatching a window "open-login-modal" event.
export default function LoginModalIsland() {
    const [modalOpen, setModalOpen] = useState(false);
    const [emailLoading, setEmailLoading] = useState(false);
    const [socialLoading, setSocialLoading] = useState(false);
    const [emailLinkSent, setEmailLinkSent] = useState(false);
    const [error, setError] = useState(null);

    useEffect(() => {
        const open = () => setModalOpen(true);
        window.addEventListener('open-login-modal', open);
        return () => window.removeEventListener('open-login-modal', open);
    }, []);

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
        <ThemeProvider theme={theme}>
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
        </ThemeProvider>
    );
}
