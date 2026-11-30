import NetInfo from "@react-native-community/netinfo";
import { useEffect, useState } from "react";

/**
 * Live connectivity flag for the offline banner + error views.
 * Starts optimistic (online) so nothing flashes an offline state before
 * NetInfo reports; only an explicit `isConnected === false` counts as
 * offline (reachability probes can be slow/null and must not cry wolf).
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false);
    });
    return unsubscribe;
  }, []);

  return online;
}
