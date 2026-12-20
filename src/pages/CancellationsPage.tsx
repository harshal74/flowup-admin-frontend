import { useCallback, useEffect, useState } from 'react';
import { CancellationDecisionModal } from '../components/common/CancellationDecisionModal';
import { EmptyState, ErrorState, LoadingState, inr } from '../components/common/StateViews';
import { apiError, listPendingCancellations, type PendingCancellation } from '../services/procurementApi';

/** Orders cancelled after preparation that still need a stock-restoration decision. */
export function CancellationsPage() {
  const [orders, setOrders] = useState<PendingCancellation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<PendingCancellation | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setOrders(await listPendingCancellations()); }
    catch (err) { setError(apiError(err, 'Could not load pending decisions.').message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const handleDecided = useCallback(() => { setActive(null); load(); }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Cancellation decisions</h1>
        <p className="text-sm text-secondary-500">Orders cancelled after preparation. Decide which ingredients go back to stock; the rest is recorded as wastage.</p>
      </div>
      <div className="card p-4">
        {error ? <ErrorState message={error} onRetry={load} />
          : orders === null ? <LoadingState label="Loading pending decisions…" />
          : orders.length === 0 ? <EmptyState title="No pending decisions" hint="Cancelled orders appear here when stock needs a decision." />
          : (
            <ul className="divide-y divide-secondary-200 dark:divide-secondary-700">
              {orders.map((o) => (
                <li key={o._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">#{o.orderNumber} · {inr(o.totalAmount)}</p>
                    <p className="text-xs text-secondary-500">{o.orderType}{o.tableNumber ? ` · Table ${o.tableNumber}` : ''} · {o.itemCount} item{o.itemCount === 1 ? '' : 's'} · cancelled {new Date(o.cancelledAt).toLocaleString('en-IN')}{o.cancellationReason ? ` · ${o.cancellationReason}` : ''}</p>
                  </div>
                  <button className="btn btn-primary" onClick={() => setActive(o)}>Decide</button>
                </li>
              ))}
            </ul>
          )}
      </div>
      {active && (
        <CancellationDecisionModal orderId={active._id} orderNumber={active.orderNumber} onDefer={() => setActive(null)} onDecided={handleDecided} />
      )}
    </div>
  );
}
