import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from './theme';
import { NotificationProvider } from '@shared/components/notification/NotificationContext.jsx';
import { SyncStatusProvider } from '@shared/contexts/SyncStatusContext.jsx';
import { EncodePanelProvider } from '@shared/contexts/EncodePanelContext.jsx';
import { NoteModalProvider } from '@shared/contexts/NoteModalContext.jsx';
export default function ThemeWrapper({ children }) {
    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <NotificationProvider>
                <SyncStatusProvider>
                    <EncodePanelProvider>
                        <NoteModalProvider>
                            {children}
                        </NoteModalProvider>
                    </EncodePanelProvider>
                </SyncStatusProvider>
            </NotificationProvider>
        </ThemeProvider>
    );
}
