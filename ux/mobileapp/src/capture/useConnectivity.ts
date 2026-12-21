import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import { useEffect, useState } from 'react';

export type Connectivity = 'unknown' | 'online' | 'offline';

export const connectivityOf = (state: NetworkState): Connectivity =>
  state.isConnected === false || state.isInternetReachable === false
    ? 'offline'
    : state.isConnected
      ? 'online'
      : 'unknown';

export function useConnectivity(): Connectivity {
  const [connectivity, setConnectivity] = useState<Connectivity>('unknown');
  useEffect(() => {
    let initialReadIsLatest = true;
    const subscription = addNetworkStateListener((state) => {
      initialReadIsLatest = false;
      setConnectivity(connectivityOf(state));
    });
    getNetworkStateAsync().then(
      (state) => {
        if (initialReadIsLatest) setConnectivity(connectivityOf(state));
      },
      () => {},
    );
    return () => {
      initialReadIsLatest = false;
      subscription.remove();
    };
  }, []);
  return connectivity;
}
