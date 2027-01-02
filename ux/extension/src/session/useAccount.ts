import { useEffect, useState } from 'react';
import { idToken, watchAccount, type Account } from './session';

/** Who is signed in to the extension: null for nobody, and undefined until that is known. */
export function useAccount() {
  const [account, setAccount] = useState<Account | null>();
  useEffect(() => watchAccount(setAccount), []);
  useEffect(() => {
    // A session that has ended signs out here, rather than at the first save.
    idToken().catch(() => {});
  }, []);
  return account;
}
