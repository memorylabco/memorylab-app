import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import GraphSimulationPanel from '../components/GraphSimulationPanel';

export default function KnowledgeGraphIsland() {
  return (
    <ThemeProvider theme={theme}>
      <GraphSimulationPanel />
    </ThemeProvider>
  );
}
