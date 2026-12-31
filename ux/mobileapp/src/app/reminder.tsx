import { useState } from 'react';

import { firstOffered, ReminderStep } from '@/onboarding/ReminderStep';

/** The daily reminder on its own, for an account that completed onboarding before this phone offered it. */
export default function ReminderScreen() {
  const [time, setTime] = useState(firstOffered);
  return <ReminderStep time={time} onPickTime={setTime} />;
}
