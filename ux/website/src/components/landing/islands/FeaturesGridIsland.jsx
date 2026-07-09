import { ThemeProvider } from '@mui/material/styles';
import theme from '../../theme';
import FeaturesGrid from '../components/FeaturesGrid';

export default function FeaturesGridIsland() {
  return (
    <ThemeProvider theme={theme}>
      <FeaturesGrid />
    </ThemeProvider>
  );
}
