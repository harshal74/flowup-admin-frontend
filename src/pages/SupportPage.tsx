import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LifeBuoy, Mail, Phone, Send, Loader2, ChevronDown, ChevronUp,
  CheckCircle2, AlertCircle, MessageSquare, Clock, RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import API from '../lib/api';
import { useAuth } from '../context/AuthContext';

// ── Types ──────────────────────────────────────────────────────────
interface PublicInfo {
  supportEmail:        string;
  supportPhone:        string;
  announcementText:    string;
  announcementEnabled: boolean;
}

interface SupportQuery {
  _id:           string;
  subject:       string;
  category:      string;
  message:       string;
  status:        'NEW' | 'IN_PROGRESS' | 'RESOLVED';
  adminResponse: string | null;
  respondedAt:   string | null;
  createdAt:     string;
}

interface QueryPagination {
  page: number; limit: number; total: number; totalPages: number;
}

const CATEGORIES = [
  { value: 'GENERAL',   label: 'General'   },
  { value: 'BILLING',   label: 'Billing'   },
  { value: 'TECHNICAL', label: 'Technical' },
  { value: 'ACCOUNT',   label: 'Account'   },
  { value: 'OTHER',     label: 'Other'     },
];

const STATUS_STYLES: Record<string, string> = {
  NEW:         'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  IN_PROGRESS: 'bg-warning-100 text-warning-700 dark:bg-warning-900/30 dark:text-warning-400',
  RESOLVED:    'bg-success-100 text-success-700 dark:bg-success-900/30 dark:text-success-400',
};
const STATUS_LABELS: Record<string, string> = {
  NEW: 'New', IN_PROGRESS: 'In Progress', RESOLVED: 'Resolved',
};

// Idempotency key: one per logical submission. Reused on retry, regenerated
// after success or when the content changes.
function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

export function SupportPage() {
  const { user } = useAuth();

  // ── Public info ───────────────────────────────────────────────
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(true);

  // ── Form state ────────────────────────────────────────────────
  const [senderName,  setSenderName]  = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [subject,     setSubject]     = useState('');
  const [category,    setCategory]    = useState('GENERAL');
  const [message,     setMessage]     = useState('');
  const [submitting,  setSubmitting]  = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  // ── My queries ────────────────────────────────────────────────
  const [queries,          setQueries]          = useState<SupportQuery[]>([]);
  const [queriesLoading,   setQueriesLoading]   = useState(true);
  const [pagination,       setPagination]       = useState<QueryPagination>({ page: 1, limit: 10, total: 0, totalPages: 0 });
  const [queryPage,        setQueryPage]        = useState(1);
  const [expandedQueryId,  setExpandedQueryId]  = useState<string | null>(null);
  const [historyError,     setHistoryError]     = useState(false);

  // ── Fetch public info ─────────────────────────────────────────
  useEffect(() => {
    API.get('/support/public-info')
      .then(res => setInfo(res.data.data))
      .catch(() => {/* silent — page still usable without info */})
      .finally(() => setInfoLoading(false));
  }, []);

  // ── Prefill from authenticated user ──────────────────────────
  useEffect(() => {
    if (user) {
      setSenderName(user.name  || '');
      setSenderEmail(user.email || '');
    }
  }, [user]);

  // ── Fetch my queries ──────────────────────────────────────────
  // Only the newest history request may update state (rapid paging/refresh).
  const historySeq = useRef(0);
  const fetchMyQueries = useCallback(async (page = 1) => {
    const seq = ++historySeq.current;
    setQueriesLoading(true);
    try {
      const res = await API.get(`/support/queries/mine?page=${page}&limit=10`);
      if (seq !== historySeq.current) return;
      setQueries(res.data.data || []);
      setPagination(res.data.pagination || { page: 1, limit: 10, total: 0, totalPages: 0 });
      setHistoryError(false);
    } catch {
      if (seq === historySeq.current) setHistoryError(true);
    } finally {
      if (seq === historySeq.current) setQueriesLoading(false);
    }
  }, []);

  // Reload page 1 of the history; avoids a second fetch when the page changes.
  const reloadHistoryFromStart = () => {
    if (queryPage === 1) fetchMyQueries(1);
    else setQueryPage(1); // the effect below fetches page 1
  };

  useEffect(() => { fetchMyQueries(queryPage); }, [queryPage, fetchMyQueries]);

  // ── Submit ────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!senderName.trim())  { toast.error('Name is required.');    return; }
    if (!senderEmail.trim()) { toast.error('Email is required.');   return; }
    if (!subject.trim())     { toast.error('Subject is required.'); return; }
    if (!message.trim())     { toast.error('Message is required.'); return; }

    setSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) idempotencyKeyRef.current = newIdempotencyKey();
      // Sender identity is derived by the server from the logged-in account.
      const res = await API.post('/support/queries', {
        idempotencyKey: idempotencyKeyRef.current,
        subject:        subject.trim(),
        category,
        message:        message.trim(),
      });
      idempotencyKeyRef.current = null; // success: next submission is a new query
      toast.success(
        res?.data?.duplicate
          ? 'This query was already submitted.'
          : 'Query submitted! Our team will respond shortly.'
      );
      setSubject('');
      setCategory('GENERAL');
      setMessage('');
      // Refresh history
      reloadHistoryFromStart();
    } catch (err: unknown) {
      const e = err as { response?: { status?: number; data?: { message?: string } } };
      // 409: key was used with different content; start a fresh submission.
      if (e.response?.status === 409) idempotencyKeyRef.current = null;
      const msg = e.response?.data?.message || 'Failed to submit query. Please try again.';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────
  return (
    <div className="max-w-3xl mx-auto space-y-6">

      {/* Page header */}
      <div>
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white flex items-center gap-2">
          <LifeBuoy className="w-6 h-6 text-primary-500" /> Contact & Support
        </h1>
        <p className="text-secondary-500 dark:text-secondary-400 text-sm mt-1">
          Get help from the FlowUp support team.
        </p>
      </div>

      {/* Announcement banner */}
      <AnimatePresence>
        {!infoLoading && info?.announcementEnabled && info.announcementText && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="card p-4 border-l-4 border-primary-500 bg-primary-50 dark:bg-primary-900/20"
          >
            <p className="text-sm font-medium text-primary-800 dark:text-primary-200">
              {info.announcementText}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Contact info */}
      {!infoLoading && (info?.supportEmail || info?.supportPhone) && (
        <div className="card p-5">
          <h2 className="text-base font-semibold text-secondary-900 dark:text-white mb-3">
            Reach Us Directly
          </h2>
          <div className="flex flex-col sm:flex-row gap-4">
            {info?.supportEmail && (
              <a
                href={`mailto:${info.supportEmail}`}
                className="flex items-center gap-2 text-sm text-primary-600 dark:text-primary-400 hover:underline"
              >
                <Mail className="w-4 h-4 shrink-0" />
                {info.supportEmail}
              </a>
            )}
            {info?.supportPhone && (
              <a
                href={`tel:${info.supportPhone}`}
                className="flex items-center gap-2 text-sm text-primary-600 dark:text-primary-400 hover:underline"
              >
                <Phone className="w-4 h-4 shrink-0" />
                {info.supportPhone}
              </a>
            )}
          </div>
        </div>
      )}

      {/* Submit query form */}
      <div className="card p-6">
        <h2 className="text-base font-semibold text-secondary-900 dark:text-white mb-4">
          Submit a Query
        </h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Your Name</label>
              <input
                type="text"
                value={senderName}
                readOnly
                className="input"
                placeholder="Your name"
                required
                disabled={submitting}
              />
            </div>
            <div>
              <label className="label">Your Email</label>
              <input
                type="email"
                value={senderEmail}
                readOnly
                className="input"
                placeholder="your@email.com"
                required
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Subject</label>
              <input
                type="text"
                value={subject}
                onChange={e => { setSubject(e.target.value); idempotencyKeyRef.current = null; }}
                className="input"
                placeholder="Brief description of your issue"
                maxLength={200}
                required
                disabled={submitting}
              />
            </div>
            <div>
              <label className="label">Category</label>
              <select
                value={category}
                onChange={e => { setCategory(e.target.value); idempotencyKeyRef.current = null; }}
                className="input"
                disabled={submitting}
              >
                {CATEGORIES.map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Message</label>
            <textarea
              value={message}
              onChange={e => { setMessage(e.target.value); idempotencyKeyRef.current = null; }}
              className="input min-h-[120px]"
              placeholder="Describe your issue in detail…"
              maxLength={4000}
              required
              disabled={submitting}
            />
            <p className="text-xs text-secondary-400 mt-1 text-right">
              {message.length}/4000
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary w-full sm:w-auto"
          >
            {submitting
              ? <><Loader2 className="w-4 h-4 animate-spin" /> Submitting…</>
              : <><Send className="w-4 h-4" /> Submit Query</>
            }
          </button>
        </form>
      </div>

      {/* My submitted queries */}
      <div className="card p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-secondary-900 dark:text-white">
            My Queries
          </h2>
          <button
            onClick={reloadHistoryFromStart}
            className="p-1.5 rounded-lg hover:bg-secondary-100 dark:hover:bg-secondary-700 text-secondary-500"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {queriesLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => <div key={i} className="skeleton h-16 w-full rounded-xl" />)}
          </div>
        ) : historyError && queries.length === 0 ? (
          <div className="text-center py-10">
            <AlertCircle className="w-10 h-10 mx-auto text-danger-400 mb-2" />
            <p className="text-secondary-500 dark:text-secondary-400 text-sm">
              Could not load your queries.
            </p>
            <button type="button" onClick={reloadHistoryFromStart} className="btn btn-secondary text-xs py-1 px-3 mt-3">
              Try again
            </button>
          </div>
        ) : queries.length === 0 ? (
          <div className="text-center py-10">
            <MessageSquare className="w-10 h-10 mx-auto text-secondary-300 dark:text-secondary-600 mb-2" />
            <p className="text-secondary-500 dark:text-secondary-400 text-sm">
              No queries submitted yet.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {queries.map(q => (
              <div key={q._id} className="border border-secondary-200 dark:border-secondary-700 rounded-xl overflow-hidden">
                {/* Row header */}
                <button
                  type="button"
                  onClick={() => setExpandedQueryId(prev => prev === q._id ? null : q._id)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3
                             hover:bg-secondary-50 dark:hover:bg-secondary-700/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 text-left">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${STATUS_STYLES[q.status]}`}>
                      {STATUS_LABELS[q.status]}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-secondary-900 dark:text-white truncate">
                        {q.subject}
                      </p>
                      <p className="text-xs text-secondary-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(q.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric', month: 'short', year: 'numeric',
                        })}
                        <span className="ml-2 bg-secondary-100 dark:bg-secondary-700 px-1.5 py-0.5 rounded text-secondary-500">
                          {q.category}
                        </span>
                      </p>
                    </div>
                  </div>
                  {expandedQueryId === q._id
                    ? <ChevronUp className="w-4 h-4 text-secondary-400 shrink-0" />
                    : <ChevronDown className="w-4 h-4 text-secondary-400 shrink-0" />
                  }
                </button>

                {/* Expanded detail */}
                <AnimatePresence>
                  {expandedQueryId === q._id && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 space-y-3 border-t border-secondary-200 dark:border-secondary-700 pt-3">
                        <div>
                          <p className="text-xs font-semibold text-secondary-500 uppercase tracking-wide mb-1">
                            Your Message
                          </p>
                          <p className="text-sm text-secondary-700 dark:text-secondary-300 whitespace-pre-wrap">
                            {q.message}
                          </p>
                        </div>

                        {q.adminResponse && (
                          <div className="bg-primary-50 dark:bg-primary-900/20 rounded-lg p-3">
                            <p className="text-xs font-semibold text-primary-600 dark:text-primary-400 uppercase tracking-wide mb-1 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Support Response
                            </p>
                            <p className="text-sm text-secondary-800 dark:text-secondary-200 whitespace-pre-wrap">
                              {q.adminResponse}
                            </p>
                            {q.respondedAt && (
                              <p className="text-xs text-secondary-400 mt-1">
                                {new Date(q.respondedAt).toLocaleDateString('en-IN', {
                                  day: 'numeric', month: 'short', year: 'numeric',
                                })}
                              </p>
                            )}
                          </div>
                        )}

                        {!q.adminResponse && q.status !== 'RESOLVED' && (
                          <p className="text-xs text-secondary-400 flex items-center gap-1">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Awaiting support team response.
                          </p>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}

            {/* Pagination */}
            {pagination.totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  disabled={queryPage <= 1}
                  onClick={() => setQueryPage(p => Math.max(1, p - 1))}
                  className="btn btn-secondary text-xs py-1 px-3 disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-xs text-secondary-500">
                  {queryPage} / {pagination.totalPages}
                </span>
                <button
                  disabled={queryPage >= pagination.totalPages}
                  onClick={() => setQueryPage(p => Math.min(pagination.totalPages, p + 1))}
                  className="btn btn-secondary text-xs py-1 px-3 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
