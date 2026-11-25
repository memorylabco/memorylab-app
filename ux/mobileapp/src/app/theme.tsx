import { useState } from 'react';

import { ChoiceScreen } from '@/components/ChoiceScreen';
import { chooseTheme, themeNames, useThemeChoice, type ThemeChoice } from '@/themeChoice';

const choices = (Object.keys(themeNames) as ThemeChoice[]).map((value) => ({ value, label: themeNames[value] }));

export default function ThemeScreen() {
  const chosen = useThemeChoice();
  const [failed, setFailed] = useState(false);

  function choose(theme: ThemeChoice) {
    setFailed(false);
    chooseTheme(theme).catch(() => setFailed(true));
  }

  return (
    <ChoiceScreen
      title="Theme"
      text="System follows this phone’s light or dark setting. The choice is kept on this phone only."
      choices={choices}
      chosen={chosen ?? undefined}
      onChoose={choose}
      message={failed ? 'Memory Lab couldn’t keep this choice on the phone. Try again.' : undefined}
    />
  );
}
