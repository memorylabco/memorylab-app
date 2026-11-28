import { ToggleGroup } from '../components/ToggleGroup';
import { useTheme, type ThemeChoice } from './ThemeProvider';

const options = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const satisfies readonly { value: ThemeChoice; label: string }[];

export function ThemeToggle() {
  const { choice, choose } = useTheme();
  return <ToggleGroup aria-label="Theme" options={options} value={choice} onValueChange={choose} />;
}
