import { useState, useEffect, useCallback } from 'react';
import { User, Mail, Shield, Building2, Activity, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRestaurant } from '../context/RestaurantContext';
import API from '../lib/api';

interface ActivityEntry {
  _id: string;
  action: string;
  entityType: string;
  oldValue: string;
  newValue: string;
  timestamp: string;
}

export default function ProfilePage() {
  const { user } = useAuth();
  const { restaurant } = useRestaurant();

  // ── Admin activity log ───────────────────────────────────────
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [actLoading, setActLoading] = useState(false);
  const [actDays,    setActDays]    = useState(7);
  const [actPage,    setActPage]    = useState(1);
  const [actTotal,   setActTotal]   = useState(0);
  const ACT_LIMIT = 20;

  const loadActivity = useCallback(async () => {
    setActLoading(true);
    try {
      const res = await API.get('/admin/staff/admin-activity', {
        params: { days: actDays, page: actPage, limit: ACT_LIMIT },
      });
      setActivities(res.data.data || []);
      setActTotal(res.data.total || 0);
    } catch { /* non-blocking */ }
    finally { setActLoading(false); }
  }, [actDays, actPage]);

  useEffect(() => { loadActivity(); }, [loadActivity]);

  if (!user) return null;

  const actTotalPages = Math.max(1, Math.ceil(actTotal / ACT_LIMIT));

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Admin Profile</h1>
        <p className="text-secondary-500 dark:text-secondary-400 text-sm mt-0.5">Your account information</p>
      </div>

      <div className="card p-6 space-y-5">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-primary-500/20 flex items-center justify-center">
            <User className="w-8 h-8 text-primary-500" />
          </div>
          <div>
            <p className="text-lg font-bold text-secondary-900 dark:text-white">{user.name}</p>
            <p className="text-sm text-secondary-500 dark:text-secondary-400">{user.role || 'ADMIN'}</p>
          </div>
        </div>
        <div className="border-t border-secondary-200 dark:border-secondary-700" />
        <div className="space-y-4">
          <InfoRow icon={Mail}      label="Email"         value={user.email} />
          <InfoRow icon={Shield}    label="Role"          value={user.role || 'ADMIN'} />
          <InfoRow icon={Building2} label="Restaurant"    value={restaurant?.restaurantName || '—'} />
          <InfoRow icon={Building2} label="Restaurant ID" value={user.restaurantId} mono />
          {restaurant?.restaurantSlug && (
            <InfoRow icon={Building2} label="Public Slug" value={restaurant.restaurantSlug} mono />
          )}
        </div>
      </div>

      {/* ── Admin Activity Log ──────────────────────────────────── */}
      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-secondary-200 dark:border-secondary-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary-500" />
            <h2 className="font-semibold text-secondary-900 dark:text-white text-sm">Your Activity Log</h2>
          </div>
          <div className="flex items-center gap-1">
            {[7, 14, 30].map(d => (
              <button key={d} onClick={() => { setActDays(d); setActPage(1); }}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  actDays === d ? 'bg-primary-500 text-white' : 'bg-secondary-100 dark:bg-secondary-700 text-secondary-500'
                }`}>
                {d}d
              </button>
            ))}
          </div>
        </div>

        {actLoading ? (
          <div className="p-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-primary-500" /></div>
        ) : activities.length === 0 ? (
          <div className="p-8 text-center text-secondary-400 text-sm">No activity recorded in this period.</div>
        ) : (
          <div className="divide-y divide-secondary-100 dark:divide-secondary-700">
            {activities.map(a => (
              <div key={a._id} className="px-5 py-3 flex items-start gap-3">
                <div className="w-2 h-2 rounded-full bg-primary-400 mt-1.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-secondary-900 dark:text-white font-medium">{a.action}</p>
                  {(a.entityType || a.newValue) && (
                    <p className="text-xs text-secondary-500 mt-0.5 truncate">
                      {a.entityType}{a.newValue ? ` → ${a.newValue}` : ''}
                    </p>
                  )}
                </div>
                <span className="text-xs text-secondary-400 shrink-0">
                  {new Date(a.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}

        {actTotalPages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-secondary-100 dark:border-secondary-700 text-sm">
            <button onClick={() => setActPage(p => p - 1)} disabled={actPage <= 1}
              className="btn btn-secondary p-2 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
            <span className="text-xs text-secondary-500">Page {actPage} of {actTotalPages}</span>
            <button onClick={() => setActPage(p => p + 1)} disabled={actPage >= actTotalPages}
              className="btn btn-secondary p-2 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
          </div>
        )}
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value, mono }: { icon: any; label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-secondary-100 dark:bg-secondary-700 flex items-center justify-center shrink-0">
        <Icon className="w-4 h-4 text-secondary-500 dark:text-secondary-400" />
      </div>
      <div>
        <p className="text-xs text-secondary-500 dark:text-secondary-400">{label}</p>
        <p className={`text-sm font-medium text-secondary-900 dark:text-white ${mono ? 'font-mono' : ''}`}>{value}</p>
      </div>
    </div>
  );
}
