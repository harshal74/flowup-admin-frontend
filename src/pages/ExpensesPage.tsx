import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { EmptyState, ErrorState, FieldError, LoadingState, StatusBadge, inr } from '../components/common/StateViews';
import {
  PAYMENT_METHODS, addExpensePayment, apiError, createExpense, createExpenseCategory, createRecurring, getExpenseCategories,
  getReceiptUrl, listExpenses, listRecurring, newIdempotencyKey, removeExpenseReceipt, runRecurring, uploadExpenseReceipt,
  type ExpenseRow, type RecurringRule,
} from '../services/procurementApi';

const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'];
const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const label = (e: { category: string; customCategoryName?: string }) => (e.category === 'CUSTOM' ? e.customCategoryName || 'Custom' : e.category.replace(/_/g, ' '));

export interface ExpenseForm { category: string; customCategoryId: string; amount: string; expenseDate: string; description: string; paymentStatus: '' | 'UNPAID' | 'PARTIAL' | 'PAID'; paidAmount: string; paymentMethod: string }

export function validateExpense(f: ExpenseForm): Record<string, string> {
  const e: Record<string, string> = {};
  const amount = f.amount.trim() === '' ? NaN : Number(f.amount);
  if (!f.category) e.category = 'Choose a category';
  if (f.category === 'CUSTOM' && !f.customCategoryId) e.category = 'Choose a custom category';
  if (!(amount > 0)) e.amount = 'Amount must be greater than 0';
  if (!f.expenseDate) e.expenseDate = 'Choose the date this cost belongs to';
  if (f.paymentStatus === 'PARTIAL') {
    const paid = Number(f.paidAmount);
    if (!(paid > 0)) e.paidAmount = 'Enter the amount paid so far';
    else if (amount > 0 && paid >= amount) e.paidAmount = 'Partial payment must be less than the amount';
  }
  return e;
}

export function validateRecurring(f: { name: string; amount: string; interval: string; startDate: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = 'Name is required';
  if (!(Number(f.amount) > 0)) e.amount = 'Amount must be greater than 0';
  const n = Number(f.interval);
  if (!Number.isInteger(n) || n < 1 || n > 366) e.interval = 'Interval must be a whole number from 1 to 366';
  if (!f.startDate) e.startDate = 'Start date is required';
  return e;
}

export function ExpensesPage() {
  const [expenses, setExpenses] = useState<ExpenseRow[] | null>(null);
  const [rules, setRules] = useState<RecurringRule[] | null>(null);
  const [cats, setCats] = useState<{ fixed: string[]; custom: Array<{ _id: string; name: string; isActive: boolean }> }>({ fixed: [], custom: [] });
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<ExpenseForm>({ category: '', customCategoryId: '', amount: '', expenseDate: todayIst(), description: '', paymentStatus: '', paidAmount: '', paymentMethod: 'CASH' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [attemptKey, setAttemptKey] = useState(() => newIdempotencyKey('expense'));
  const [newCat, setNewCat] = useState('');
  const [payFor, setPayFor] = useState<ExpenseRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payError, setPayError] = useState<string | undefined>();
  const [payKey, setPayKey] = useState(() => newIdempotencyKey('exp-pay'));
  const [ruleForm, setRuleForm] = useState({ name: '', category: 'RENT', amount: '', frequency: 'MONTHLY', interval: '1', startDate: todayIst(), generatedPaymentStatus: 'UNPAID', paymentMethod: 'CASH' });
  const [ruleErrors, setRuleErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError(null);
    try {
      const [ex, rl, ct] = await Promise.all([listExpenses({ limit: 50 }), listRecurring(), getExpenseCategories()]);
      setExpenses(ex.data); setRules(rl); setCats(ct);
    } catch (err) {
      setError(apiError(err, 'Could not load expenses.').message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateExpense(form);
    setErrors(v);
    if (Object.keys(v).length) return;
    setSaving(true);
    try {
      const amount = Number(form.amount);
      await createExpense({
        idempotencyKey: attemptKey, category: form.category, amount, expenseDate: form.expenseDate,
        description: form.description.trim() || undefined,
        ...(form.category === 'CUSTOM' ? { customCategoryId: form.customCategoryId } : {}),
        ...(form.paymentStatus ? { paymentStatus: form.paymentStatus } : {}),
        ...(form.paymentStatus === 'PARTIAL' ? { paidAmount: Number(form.paidAmount) } : {}),
        ...(form.paymentStatus === 'PARTIAL' || form.paymentStatus === 'PAID' ? { paymentMethod: form.paymentMethod } : {}),
      });
      toast.success('Expense recorded');
      setForm((f) => ({ ...f, amount: '', description: '', paymentStatus: '', paidAmount: '' }));
      setAttemptKey(newIdempotencyKey('expense'));
      await load();
    } catch (err) {
      toast.error(apiError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payFor) return;
    const amount = Number(payAmount);
    const outstanding = payFor.amount - (payFor.paidAmount || 0);
    if (!(amount > 0)) { setPayError('Amount must be greater than 0'); return; }
    if (amount > outstanding) { setPayError(`Amount cannot exceed the outstanding ${inr(outstanding)}`); return; }
    setPayError(undefined);
    try {
      await addExpensePayment(payFor._id, { idempotencyKey: payKey, amount, method: 'UPI' });
      toast.success('Payment recorded');
      setPayFor(null); setPayAmount(''); setPayKey(newIdempotencyKey('exp-pay'));
      await load();
    } catch (err) {
      setPayError(apiError(err).message);
    }
  };

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCat.trim()) return;
    try { await createExpenseCategory(newCat.trim()); setNewCat(''); toast.success('Category added'); await load(); }
    catch (err) { toast.error(apiError(err).message); }
  };

  const attach = async (id: string, file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('Receipt must be 5 MB or smaller'); return; }
    try { await uploadExpenseReceipt(id, file); toast.success('Receipt saved'); await load(); }
    catch (err) { toast.error(apiError(err).message); }
  };
  const removeReceipt = async (id: string) => {
    if (!window.confirm('Remove this receipt image permanently?')) return;
    try { await removeExpenseReceipt(id); toast.success('Receipt removed'); await load(); }
    catch (err) { toast.error(apiError(err).message); }
  };
  const viewReceipt = async (id: string) => {
    try { window.open(await getReceiptUrl(id), '_blank', 'noopener,noreferrer'); }
    catch (err) { toast.error(apiError(err).message); }
  };

  const submitRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateRecurring(ruleForm);
    setRuleErrors(v);
    if (Object.keys(v).length) return;
    try {
      await createRecurring({
        name: ruleForm.name.trim(), category: ruleForm.category, amount: Number(ruleForm.amount), frequency: ruleForm.frequency,
        interval: Number(ruleForm.interval), startDate: ruleForm.startDate, generatedPaymentStatus: ruleForm.generatedPaymentStatus,
        ...(ruleForm.generatedPaymentStatus === 'PAID' ? { paymentMethod: ruleForm.paymentMethod } : {}),
      });
      toast.success('Recurring expense created');
      setRuleForm((r) => ({ ...r, name: '', amount: '' }));
      await load();
    } catch (err) { toast.error(apiError(err).message); }
  };

  const runNow = async () => {
    try {
      const r = await runRecurring();
      toast.success(r.generated ? `${r.generated} expense(s) generated${r.remaining ? ' — more are due; run again' : ''}` : 'Nothing due');
      await load();
    } catch (err) { toast.error(apiError(err).message); }
  };

  const allCategories = [...cats.fixed, ...(cats.custom.some((c) => c.isActive) ? ['CUSTOM'] : [])];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-secondary-900 dark:text-white">Expenses</h1>
        <p className="text-sm text-secondary-500">Costs are reported on the date they belong to, whenever they are paid.</p>
      </div>

      <form onSubmit={submit} className="card p-4 grid gap-4 sm:grid-cols-3" aria-label="Expense form">
        <div>
          <label className="label" htmlFor="ex-cat">Category</label>
          <select id="ex-cat" className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            <option value="">Select…</option>
            {allCategories.map((c) => <option key={c} value={c}>{c === 'CUSTOM' ? 'Custom category' : c.replace(/_/g, ' ')}</option>)}
          </select>
          <FieldError message={errors.category} />
        </div>
        {form.category === 'CUSTOM' && (
          <div>
            <label className="label" htmlFor="ex-custom">Custom category</label>
            <select id="ex-custom" className="input" value={form.customCategoryId} onChange={(e) => setForm({ ...form, customCategoryId: e.target.value })}>
              <option value="">Select…</option>
              {cats.custom.filter((c) => c.isActive).map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="ex-amount">Amount</label>
          <input id="ex-amount" className="input" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <FieldError message={errors.amount} />
        </div>
        <div>
          <label className="label" htmlFor="ex-date">Expense date</label>
          <input id="ex-date" type="date" className="input" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
          <FieldError message={errors.expenseDate} />
        </div>
        <div>
          <label className="label" htmlFor="ex-desc">Description</label>
          <input id="ex-desc" className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="ex-status">Payment</label>
          <select id="ex-status" className="input" value={form.paymentStatus} onChange={(e) => setForm({ ...form, paymentStatus: e.target.value as ExpenseForm['paymentStatus'] })}>
            <option value="">Already paid</option><option value="UNPAID">Unpaid</option><option value="PARTIAL">Partly paid</option><option value="PAID">Paid in full (record method)</option>
          </select>
        </div>
        {form.paymentStatus === 'PARTIAL' && (
          <div>
            <label className="label" htmlFor="ex-paid">Paid so far</label>
            <input id="ex-paid" className="input" inputMode="decimal" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} />
            <FieldError message={errors.paidAmount} />
          </div>
        )}
        <div className="sm:col-span-3 flex justify-end">
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Add expense'}</button>
        </div>
      </form>

      <div className="card p-4">
        <h2 className="font-semibold mb-3">Recent expenses</h2>
        {error ? <ErrorState message={error} onRetry={load} />
          : expenses === null ? <LoadingState label="Loading expenses…" />
          : expenses.length === 0 ? <EmptyState title="No expenses yet" />
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-secondary-500"><th className="py-2">Date</th><th>Category</th><th className="text-right">Amount</th><th>Payment</th><th /></tr></thead>
                <tbody>
                  {expenses.map((x) => (
                    <tr key={x._id} className="border-t border-secondary-200 dark:border-secondary-700">
                      <td className="py-2">{new Date(x.expenseDate).toLocaleDateString('en-IN')}</td>
                      <td>{label(x)}{x.description ? ` · ${x.description}` : ''}</td>
                      <td className="text-right">{inr(x.amount)}</td>
                      <td>{x.paymentStatus ? <StatusBadge status={x.paymentStatus} /> : <span className="badge badge-completed">PAID</span>}</td>
                      <td className="text-right space-x-2 whitespace-nowrap">
                        {x.paymentStatus && x.paymentStatus !== 'PAID' && <button className="btn btn-secondary" onClick={() => { setPayFor(x); setPayError(undefined); }}>Pay</button>}
                        <label className="btn btn-secondary cursor-pointer">Receipt
                          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Attach receipt for ${label(x)}`} onChange={(e) => attach(x._id, e.target.files?.[0])} />
                        </label>
                        {x.hasReceipt && <button className="btn btn-secondary" onClick={() => viewReceipt(x._id)}>View</button>}
                        {x.hasReceipt && <button className="btn btn-secondary" aria-label={`Remove receipt for ${label(x)}`} onClick={() => removeReceipt(x._id)}>Remove</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        {payFor && (
          <form onSubmit={submitPayment} className="mt-4 flex flex-wrap items-start gap-2" aria-label="Expense payment">
            <div>
              <input aria-label="Payment amount" className="input" inputMode="decimal" placeholder={`Outstanding ${inr(payFor.amount - (payFor.paidAmount || 0))}`} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
              <FieldError message={payError} />
            </div>
            <button type="submit" className="btn btn-primary">Add payment</button>
            <button type="button" className="btn btn-secondary" onClick={() => setPayFor(null)}>Cancel</button>
          </form>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={addCategory} className="card p-4 space-y-3" aria-label="Custom category form">
          <h2 className="font-semibold">Custom categories</h2>
          <div className="flex gap-2">
            <input aria-label="New category name" className="input" placeholder="e.g. Pest control" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
            <button type="submit" className="btn btn-primary">Add</button>
          </div>
          <ul className="text-sm text-secondary-600">{cats.custom.length === 0 ? <li>No custom categories yet.</li> : cats.custom.map((c) => <li key={c._id}>{c.name}{!c.isActive && ' (inactive)'}</li>)}</ul>
        </form>

        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Recurring expenses</h2>
            <button className="btn btn-secondary" onClick={runNow}>Generate due now</button>
          </div>
          <form onSubmit={submitRule} className="grid gap-2 sm:grid-cols-2" aria-label="Recurring expense form">
            <div>
              <input aria-label="Rule name" className="input" placeholder="Name" value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} />
              <FieldError message={ruleErrors.name} />
            </div>
            <div>
              <input aria-label="Rule amount" className="input" placeholder="Amount" inputMode="decimal" value={ruleForm.amount} onChange={(e) => setRuleForm({ ...ruleForm, amount: e.target.value })} />
              <FieldError message={ruleErrors.amount} />
            </div>
            <select aria-label="Rule category" className="input" value={ruleForm.category} onChange={(e) => setRuleForm({ ...ruleForm, category: e.target.value })}>
              {cats.fixed.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
            </select>
            <select aria-label="Frequency" className="input" value={ruleForm.frequency} onChange={(e) => setRuleForm({ ...ruleForm, frequency: e.target.value })}>
              {FREQUENCIES.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <div>
              <input aria-label="Every N" className="input" inputMode="numeric" value={ruleForm.interval} onChange={(e) => setRuleForm({ ...ruleForm, interval: e.target.value })} />
              <FieldError message={ruleErrors.interval} />
            </div>
            <input aria-label="Start date" type="date" className="input" value={ruleForm.startDate} onChange={(e) => setRuleForm({ ...ruleForm, startDate: e.target.value })} />
            <select aria-label="Generated payment status" className="input" value={ruleForm.generatedPaymentStatus} onChange={(e) => setRuleForm({ ...ruleForm, generatedPaymentStatus: e.target.value })}>
              <option value="UNPAID">Generate as unpaid</option><option value="PAID">Generate as paid</option>
            </select>
            {ruleForm.generatedPaymentStatus === 'PAID' && (
              <select aria-label="Rule payment method" className="input" value={ruleForm.paymentMethod} onChange={(e) => setRuleForm({ ...ruleForm, paymentMethod: e.target.value })}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            )}
            <button type="submit" className="btn btn-primary sm:col-span-2">Add recurring expense</button>
          </form>
          <ul className="text-sm divide-y divide-secondary-200 dark:divide-secondary-700">
            {rules === null ? <li><LoadingState /></li> : rules.length === 0 ? <li className="py-2 text-secondary-500">No recurring expenses.</li>
              : rules.map((r) => <li key={r._id} className="py-2">{r.name} · {inr(r.amount)} every {r.interval} {r.frequency.toLowerCase()} · from {new Date(r.startDate).toLocaleDateString('en-IN')}{!r.isActive && ' (inactive)'}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
