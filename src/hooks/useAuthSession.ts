import { useEffect, useMemo, useState } from 'react';
import type { ElectronBridge, PublicAuth, ServerInfo } from '../types';
import { NavidromeClient } from '../lib/navidrome';

/* Load the current login and keep it in step with the main process. */
export function useAuthSession(bridge: ElectronBridge) {
  const client = useMemo(() => new NavidromeClient(bridge), [bridge]);
  const [auth, setAuth] = useState<PublicAuth | null>(bridge.initialAuth);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(bridge.initialInfo);
  const [booting, setBooting] = useState(!bridge.initialAuth);

  useEffect(() => {
    let cancelled = false;

    const loadInfo = (nextAuth: PublicAuth | null, info: ServerInfo | null) => {
      if (!nextAuth) {
        setServerInfo(null);
        return;
      }
      if (info) {
        setServerInfo(info);
        return;
      }
      client
        .ping()
        .then((pingInfo) => {
          if (!cancelled) setServerInfo(pingInfo);
        })
        .catch(() => undefined);
    };

    if (!bridge.initialAuth) {
      bridge
        .restore()
        .then((result) => {
          if (cancelled) return;
          if (result && result.ok && result.auth) {
            setAuth(result.auth);
            loadInfo(result.auth, result.info);
          }
          setBooting(false);
        })
        .catch(() => {
          if (!cancelled) setBooting(false);
        });
    } else {
      loadInfo(bridge.initialAuth, bridge.initialInfo);
    }

    const off = bridge.onAuthChanged((payload) => {
      if (cancelled) return;
      setAuth(payload.auth);
      loadInfo(payload.auth, payload.info);
      setBooting(false);
    });

    return () => {
      cancelled = true;
      off();
    };
  }, [bridge, client]);

  return { auth, setAuth, serverInfo, setServerInfo, booting, client };
}
