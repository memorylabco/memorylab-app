import { useEffect, useState } from 'react';
import { askToSignIn } from '../session/signIn';

/** Notes that the person agrees to what saving sends. */
export const agree = () => chrome.storage.local.set({ agreed: true });

/** For the next person, who is asked again. */
export const forgetAgreement = () => chrome.storage.local.remove(['agreed']);

export async function agreeAndSignIn() {
  await agree();
  await askToSignIn();
}

/** Whether the person has agreed, and undefined until that is known. */
export function useAgreed() {
  const [agreed, setAgreed] = useState<boolean>();
  useEffect(() => {
    const tell = () => void chrome.storage.local.get<{ agreed?: boolean }>(['agreed']).then((stored) => setAgreed(!!stored.agreed));
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.agreed) tell();
    };
    chrome.storage.onChanged.addListener(changed);
    tell();
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);
  return agreed;
}
