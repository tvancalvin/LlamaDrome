import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastTone = 'info' | 'error' | 'success';

export interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, tone: ToastTone = 'info') => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, message, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  return { toast, showToast };
}
