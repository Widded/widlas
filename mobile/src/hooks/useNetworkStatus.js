import { useEffect, useState } from 'react';
import * as Network from 'expo-network';

// Ağ yoksa veya internet erişilemezse true. Bilinmeyen (undefined) durumunu çevrimiçi say.
export default function useNetworkStatus() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;

    const apply = (state) => {
      if (!active || !state) return;
      const connected = state.isConnected !== false;
      const reachable = state.isInternetReachable !== false;
      setOffline(!(connected && reachable));
    };

    Network.getNetworkStateAsync().then(apply).catch(() => {});
    const sub = Network.addNetworkStateListener(apply);
    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  return offline;
}
