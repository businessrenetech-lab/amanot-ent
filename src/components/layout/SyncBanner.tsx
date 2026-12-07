import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getSyncStatus, retryPendingSaves, subscribeSyncStatus, type SyncStatus } from '../../api/sync';
import { useApp } from '../../context/AppContext';

/** Tells staff when changes have not reached the server, instead of failing silently. */
export const SyncBanner: React.FC = () => {
  const { logout } = useApp();
  const [status, setStatus] = useState<SyncStatus>(getSyncStatus());
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeSyncStatus(setStatus), []);

  // Retry by itself when the connection comes back.
  useEffect(() => {
    const onOnline = () => {
      if (getSyncStatus().pending.length && getSyncStatus().problem !== 'auth') void retryPendingSaves();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  if (!status.pending.length || !status.problem) return null;
  const count = status.pending.length;
  const what = `${count} change${count === 1 ? '' : 's'}`;
  const message =
    status.problem === 'auth'
      ? `Your login has expired, so ${what} were not saved to the server. Log in again to save them. They are kept on this device until then.`
      : status.problem === 'offline'
      ? `No connection. ${what} are not saved to the server yet. They will be sent when the connection is back.`
      : `The server did not accept ${what}. They are kept on this device. Try again, and tell the admin if this keeps happening.`;

  return (
    <div role="alert" className="sticky top-14 z-30 bg-amber-50 border-b border-amber-300 text-amber-950">
      <div className="mx-auto max-w-[1440px] px-4 py-2.5 flex flex-wrap items-center gap-3 text-sm">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
        <p className="flex-1 min-w-[240px]">{message}</p>
        {status.problem === 'auth' ? (
          <button onClick={logout} className="px-3 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold">
            Log in again
          </button>
        ) : (
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await retryPendingSaves();
              setBusy(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-950 disabled:opacity-60 text-white text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Saving…' : 'Try again'}
          </button>
        )}
      </div>
    </div>
  );
};
