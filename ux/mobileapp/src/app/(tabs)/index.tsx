import { LogoMark } from '@/components/icons';
import { PlaceholderScreen } from '@/components/Placeholder';

export default function HomeScreen() {
  return (
    <PlaceholderScreen
      brand={<LogoMark />}
      title="Memory Lab"
      message="Today's revision and your decks will show here."
    />
  );
}
