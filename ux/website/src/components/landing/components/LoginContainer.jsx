import React, { useState } from 'react';
import { Box, Button } from '@mui/material';
import LoginModal from './LoginModal';

const APP_URL = import.meta.env.PUBLIC_APP_URL || 'http://localhost:3000';

const LoginContainer = ({
    appName = "memory lab",
    tagline = "Log in to continue your learning journey",
    containerSx = {},
    cardSx = {}
}) => {
    const [modalOpen, setModalOpen] = useState(false);

    const handleGuestLogin = () => {
        window.location.href = `${APP_URL}/login?autoTrigger=guest`;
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
                    height: 52,
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: '1rem',
                    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                    borderRadius: 2,
                }}
            >
                Get {appName} free
            </Button>

            {/* Secondary CTA */}
            <Button
                variant="outlined"
                size="large"
                onClick={handleGuestLogin}
                sx={{
                    width: '100%',
                    maxWidth: 320,
                    height: 52,
                    textTransform: 'none',
                    fontWeight: 500,
                    fontSize: '0.95rem',
                    fontFamily: '"Open Sans", "Helvetica", "Arial", sans-serif',
                    borderRadius: 2,
                    borderColor: 'divider',
                    color: 'text.secondary',
                    '&:hover': {
                        borderColor: 'text.secondary',
                        backgroundColor: 'action.hover',
                    },
                }}
            >
                Try without signing in
            </Button>

            <LoginModal open={modalOpen} onClose={() => setModalOpen(false)} />
        </Box>
    );
};

export default LoginContainer;
