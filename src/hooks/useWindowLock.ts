import { useCallback, useEffect, useRef, useState } from 'react';
import type { ElectronBridge } from '../types';

/* Keep one lock state for the Player and Equalizer title bars. */
export function useWindowLock(bridge: ElectronBridge) {
  const [locked, setLocked] = useState(bridge.windowLocked);
  const [seamBelow, setSeamBelow] = useState(bridge.windowSeamBelow);
  const lockedRef = useRef(bridge.windowLocked);

  const applyLocked = useCallback((value: boolean) => {
    lockedRef.current = value;
    setLocked(value);
  }, []);

  useEffect(() => {
    let cancelled = false;
    applyLocked(bridge.windowLocked);
    setSeamBelow(bridge.windowSeamBelow);
    const off = bridge.onWindowLockChange((value) => applyLocked(Boolean(value)));
    const offSeam = bridge.onWindowLockSeamChange((value) => setSeamBelow(Boolean(value)));
    bridge
      .getWindowLocked()
      .then((value) => {
        if (!cancelled) applyLocked(Boolean(value));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      off();
      offSeam();
    };
  }, [applyLocked, bridge]);

  const toggle = useCallback(() => {
    const next = !lockedRef.current;
    applyLocked(next);
    bridge
      .setWindowLocked(next)
      .then((value) => applyLocked(Boolean(value)))
      .catch(() => applyLocked(!next));
  }, [applyLocked, bridge]);

  return { locked, toggle, seamBelow };
}
