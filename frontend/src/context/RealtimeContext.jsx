import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';

const RealtimeContext = createContext(null);

export function RealtimeProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [connected, setConnected] = useState(false);
  const [events, setEvents] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState([]);
  const listenersRef = useRef(new Set());

  const subscribe = useCallback((fn) => {
    listenersRef.current.add(fn);
    return () => listenersRef.current.delete(fn);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const markAllRead = useCallback(() => {
    setUnreadCount(0);
  }, []);

  const clearEvents = useCallback(() => {
    setEvents([]);
    setUnreadCount(0);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setConnected(false);
      setEvents([]);
      setUnreadCount(0);
      setToasts([]);
      return;
    }

    const token = localStorage.getItem('edumind_token');
    if (!token) return;

    const baseUrl = import.meta.env.VITE_API_URL || '/api';
    const streamUrl = `${baseUrl}/events/stream?token=${encodeURIComponent(token)}`;
    const source = new EventSource(streamUrl);

    source.addEventListener('connected', (e) => {
      setConnected(true);
      try {
        const payload = JSON.parse(e.data);
        if (Array.isArray(payload.recentEvents)) {
          setEvents(payload.recentEvents);
        }
      } catch {
        // Ignore malformed handshake
      }
    });

    source.addEventListener('school_event', (e) => {
      try {
        const event = JSON.parse(e.data);
        setEvents((prev) => [event, ...prev].slice(0, 50));
        setUnreadCount((prev) => prev + 1);
        setToasts((prev) => [event, ...prev].slice(0, 4));

        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== event.id));
        }, 5000);

        for (const fn of listenersRef.current) {
          try {
            fn(event);
          } catch {
            // Isolate subscriber errors
          }
        }
      } catch {
        // Ignore malformed event
      }
    });

    source.onerror = () => {
      setConnected(false);
    };

    return () => {
      source.close();
      setConnected(false);
    };
  }, [isAuthenticated]);

  return (
    <RealtimeContext.Provider
      value={{
        connected,
        events,
        unreadCount,
        toasts,
        subscribe,
        markAllRead,
        clearEvents,
        dismissToast,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
