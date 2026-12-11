import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { useApi, useSocketEvent } from '../lib/hooks.js';

export default function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const { data, reload } = useApi((signal) => api.get('/notifications?limit=15', { signal }), []);
  const ref = useRef(null);

  useSocketEvent('notification:new', (n) => {
    reload({ quiet: true });
    if (n?.title) {
      setToast(n);
      setTimeout(() => setToast(null), 6000);
    }
  });

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, []);

  const unread = data?.unreadCount ?? 0;
  const markAll = async () => {
    await api.post('/notifications/read-all');
    reload({ quiet: true });
  };
  const markOne = async (n) => {
    if (!n.readAt) {
      await api.patch(`/notifications/${n.id}/read`);
      reload({ quiet: true });
    }
  };

  return (
    <div className="notif" ref={ref}>
      <button type="button" className="icon-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)} aria-label={`Notifications, ${unread} unread`}>
        🔔{unread > 0 && <span className="count">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="row between">
            <strong>Notifications</strong>
            {unread > 0 && (
              <button type="button" className="link-btn" onClick={markAll}>
                Mark all read
              </button>
            )}
          </div>
          {!data?.items?.length ? (
            <p className="muted">No notifications yet.</p>
          ) : (
            <ul>
              {data.items.map((n) => (
                <li key={n.id} className={n.readAt ? '' : 'unread'}>
                  <button type="button" onClick={() => markOne(n)}>
                    <span className="sr-only">{n.readAt ? '' : 'Unread: '}</span>
                    <strong>{n.title}</strong>
                    {n.body && <span className="small">{n.body}</span>}
                    <span className="muted small">{timeAgo(n.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          🔔 {toast.title}
        </div>
      )}
    </div>
  );
}
