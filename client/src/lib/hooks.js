import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getSocket } from './socket.js';

// Fetch helper with loading / error / reload. `fn` receives an AbortSignal.
export function useApi(fn, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const fnRef = useRef(fn);
  useLayoutEffect(() => {
    fnRef.current = fn;
  });
  const ctrlRef = useRef(null);

  const load = useCallback(async ({ quiet = false } = {}) => {
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fnRef.current(ctrl.signal);
      if (!ctrl.signal.aborted) setState({ data, loading: false, error: null });
    } catch (error) {
      if (error.name !== 'AbortError' && !ctrl.signal.aborted) setState((s) => ({ ...s, loading: false, error }));
    }
  }, []);

  useEffect(() => {
    load();
    return () => ctrlRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { ...state, reload: load, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

// Subscribe to one or more socket events. REST stays the source of truth: handlers usually refetch.
export function useSocketEvent(events, handler) {
  const ref = useRef(handler);
  useLayoutEffect(() => {
    ref.current = handler;
  });
  const key = Array.isArray(events) ? events.join('|') : events;
  useEffect(() => {
    const socket = getSocket();
    const list = key.split('|');
    const fn = (payload) => ref.current(payload);
    list.forEach((e) => socket.on(e, fn));
    // After a reconnect we may have missed events, so refetch.
    const onReconnect = () => ref.current({ reconnect: true });
    socket.io.on('reconnect', onReconnect);
    return () => {
      list.forEach((e) => socket.off(e, fn));
      socket.io.off('reconnect', onReconnect);
    };
  }, [key]);
}

// Debounce refetches when many events arrive at once.
export function useDebounced(fn, ms = 300) {
  const t = useRef();
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args) => {
    clearTimeout(t.current);
    t.current = setTimeout(() => ref.current(...args), ms);
  }, [ms]);
}

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
