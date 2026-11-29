import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from '../../theme';
import { NotificationProvider } from '@v1/components/notification/NotificationContext.jsx';
import { SyncStatusProvider } from '@v1/contexts/SyncStatusContext.jsx';
import { EncodePanelProvider } from '@v1/contexts/EncodePanelContext.jsx';
import { NoteModalProvider } from '@v1/contexts/NoteModalContext.jsx';
import RevisionSimulationPanel from '../components/RevisionSimulationPanel';

export default function RevisionIsland() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <NotificationProvider>
        <SyncStatusProvider>
          <EncodePanelProvider>
            <NoteModalProvider>
              <RevisionSimulationPanel />
            </NoteModalProvider>
          </EncodePanelProvider>
        </SyncStatusProvider>
      </NotificationProvider>
    </ThemeProvider>
  );
}
