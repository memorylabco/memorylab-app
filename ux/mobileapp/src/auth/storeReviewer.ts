import * as Crypto from 'expo-crypto';
import { useEffect, useState } from 'react';

import { isStoreReviewer } from '@memorylab/core';
import { authConfig } from './config';

const sha256 = (text: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);

/** Whether the address signs in with a password, which only the stores' review accounts do. */
export const usesPassword = (address: string) => isStoreReviewer(address, authConfig.storeReviewers, sha256).catch(() => false);

/** `usesPassword` of the address as it is typed, false until it is known. */
export function useUsesPassword(address: string): boolean {
  const [known, setKnown] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void usesPassword(address).then((uses) => {
      if (current) setKnown(uses ? address : null);
    });
    return () => {
      current = false;
    };
  }, [address]);
  return known === address;
}
