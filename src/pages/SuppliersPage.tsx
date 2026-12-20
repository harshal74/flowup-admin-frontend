import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { EmptyState, ErrorState, FieldError, LoadingState, inr } from '../components/common/StateViews';
import { apiError, createSupplier, getSupplier, listSuppliers, updateSupplier, type Supplier } from '../services/procurementApi';

const EMPTY = { name: '', contactPerson: '', phone: '', email: '', gstin: '', address: '', notes: '' };

export function validateSupplier(f: typeof EMPTY): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = 'Supplier name is required';
  else if (f.name.trim().length > 120) e.name = 'Name must be at most 120 characters';
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Enter a valid email';
  return e;
}

export function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<Supplier | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setSuppliers(await listSuppliers({ search: search.trim() || undefined }));
    } catch (err) {
      setError(apiError(err, 'Could not load suppliers.').message);
    }
  }, [search]);

  useEffect(() => { load(); }, [load]);

  const startEdit = (s: Supplier) => {
    setEditing(s._id);
    setForm({ name: s.name, contactPerson: s.contactPerson || '', phone: s.phone || '', email: s.email || '', gstin: s.gstin || '', address: s.address || '', notes: s.notes || '' });
    setErrors({});
    setShowForm(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateSupplier(form);
    setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    try {
      if (editing) await updateSupplier(editing, form);
      else await createSupplier(form);
      toast.success(editing ? 'Supplier updated' : 'Supplier added');
      setForm(EMPTY); setEditing(null); setShowForm(false);
      await load();
    } catch (err) {
      const info = apiError(err);
      if (info.code === 'SUPPLIER_EXISTS') setErrors({ name: info.message });
      else toast.error(info.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (s: Supplier) => {
    try {
      await updateSupplier(s._id, { isActive: !s.isActive });
      toast.success(s.isActive ? 'Supplier deactivated' : 'Supplier activated');
      await load();
    } catch (err) {
      toast.error(apiError(err).message);
    }
  };

  const showBalance = async (s: Supplier) => {
    try { setSelected(await getSupplier(s._id)); } catch (err) { toast.error(apiError(err).message); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Suppliers</h1>
          <p className="text-sm text-secondary-500">Managed suppliers for purchases. One-off vendors can be typed in directly when buying.</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setForm(EMPTY); setErrors({}); setShowForm((v) => !v); }}>
          <Plus className="w-4 h-4" /> Add supplier
        </button>
      </div>

      {showForm && (
        <form onSubmit={submit} className="card p-4 grid gap-4 sm:grid-cols-2" aria-label="Supplier form">
          <div>
            <label className="label" htmlFor="sup-name">Name *</label>
            <input id="sup-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <FieldError message={errors.name} />
          </div>
          <div>
            <label className="label" htmlFor="sup-contact">Contact person</label>
            <input id="sup-contact" className="input" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="sup-phone">Phone</label>
            <input id="sup-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="sup-email">Email</label>
            <input id="sup-email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <FieldError message={errors.email} />
          </div>
          <div>
            <label className="label" htmlFor="sup-gstin">GSTIN</label>
            <input id="sup-gstin" className="input" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="sup-address">Address</label>
            <input id="sup-address" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="sm:col-span-2 flex gap-2 justify-end">
            <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add supplier'}</button>
          </div>
        </form>
      )}

      <div className="card p-4 space-y-4">
        <input className="input" placeholder="Search suppliers" aria-label="Search suppliers" value={search} onChange={(e) => setSearch(e.target.value)} />
        {error ? <ErrorState message={error} onRetry={load} />
          : suppliers === null ? <LoadingState label="Loading suppliers…" />
          : suppliers.length === 0 ? <EmptyState title="No suppliers yet" hint="Add a supplier, or type a vendor name when recording a purchase." />
          : (
            <ul className="divide-y divide-secondary-200 dark:divide-secondary-700">
              {suppliers.map((s) => (
                <li key={s._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-secondary-900 dark:text-white">{s.name} {!s.isActive && <span className="badge badge-cancelled ml-2">Inactive</span>}</p>
                    <p className="text-xs text-secondary-500">{[s.phone, s.email, s.gstin].filter(Boolean).join(' · ') || 'No contact details'}</p>
                  </div>
                  <div className="flex gap-2">
                    <button className="btn btn-secondary" onClick={() => showBalance(s)}>Balance</button>
                    <button className="btn btn-secondary" onClick={() => startEdit(s)}>Edit</button>
                    <button className="btn btn-secondary" onClick={() => toggleActive(s)}>{s.isActive ? 'Deactivate' : 'Activate'}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
      </div>

      {selected?.balance && (
        <div className="card p-4" aria-label="Supplier balance">
          <h2 className="font-semibold mb-2">{selected.name}</h2>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div><dt className="text-secondary-500">Purchases</dt><dd className="font-semibold">{selected.balance.purchaseCount}</dd></div>
            <div><dt className="text-secondary-500">Purchased</dt><dd className="font-semibold">{inr(selected.balance.totalPurchased)}</dd></div>
            <div><dt className="text-secondary-500">Paid</dt><dd className="font-semibold">{inr(selected.balance.totalPaid)}</dd></div>
            <div><dt className="text-secondary-500">Outstanding</dt><dd className="font-semibold text-danger-600">{inr(selected.balance.outstandingAmount)}</dd></div>
          </dl>
        </div>
      )}
    </div>
  );
}
