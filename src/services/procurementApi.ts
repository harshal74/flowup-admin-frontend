/**
 * API client for suppliers, purchases, wastage, cancellation decisions,
 * expenses and financial reports (backend Phase 2). Every call goes through the
 * shared axios instance (`lib/api`), which adds the admin token. The backend
 * enforces authorization; nothing here is trusted for access control.
 */
import API from '../lib/api';

export interface ApiErrorInfo { message: string; code?: string; status?: number }

/** Normalise an axios error into a message the UI can show. */
export function apiError(err: unknown, fallback = 'Something went wrong. Please try again.'): ApiErrorInfo {
  const e = err as { response?: { status?: number; data?: { message?: string; code?: string } }; message?: string };
  return {
    message: e?.response?.data?.message || (e?.message && !e.response ? 'Network error. Check your connection.' : fallback),
    code: e?.response?.data?.code,
    status: e?.response?.status,
  };
}

/** A fresh idempotency key for one logical submission (reuse it when retrying that submission). */
export function newIdempotencyKey(prefix = 'req'): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now()}${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${rand}`.slice(0, 128);
}

// ── Types ───────────────────────────────────────────────────────
export interface Supplier {
  _id: string; name: string; contactPerson?: string; phone?: string; email?: string;
  address?: string; gstin?: string; notes?: string; isActive: boolean;
  balance?: { purchaseCount: number; totalPurchased: number; totalPaid: number; outstandingAmount: number };
}
export interface PurchaseLine {
  _id?: string; returnedBaseQuantity?: number;
  rawMaterialId: string; materialName?: string; quantity: number; unit: string | null;
  unitPrice: number; baseQuantity?: number; baseUnit?: string; lineTotal?: number;
}
export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export interface Purchase {
  _id: string; supplierId: string | null; supplierName: string; invoiceNumber?: string; purchaseDate: string;
  items: PurchaseLine[]; subtotal: number; taxAmount: number; totalAmount: number;
  paidAmount: number; outstandingAmount: number; paymentStatus: PaymentStatus;
  returnedAmount?: number; supplierCreditDue?: number;
  payments?: Payment[];
  returns?: Array<{ _id: string; totalCredit: number; reason: string; returnedAt: string }>;
  reversals?: Array<{ _id: string; amount: number; reason: string; reversedAt: string }>;
  amendments?: Array<{ _id: string; field: string; oldValue: string; newValue: string; reason: string }>;
}
export interface Payment { _id: string; amount: number; method: string; paidAt: string; reference?: string; reversed?: boolean }
export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'CHEQUE', 'OTHER'] as const;
export const WASTAGE_REASONS = ['SPOILED', 'REMADE', 'EXPIRED', 'END_OF_DAY', 'OTHER'] as const;

export interface WastageLine { rawMaterialId: string; quantity: number; unit?: string; reason?: string; notes?: string }
export interface WastageEntry {
  _id: string; wastageDate: string; reason: string; totalCost: number; hasUnconfirmedCost: boolean;
  items: Array<{ materialName?: string; baseQuantity: number; baseUnit?: string; reason: string; totalCost: number | null; stockEffect: string }>;
}
export interface RawMaterialLite { _id: string; name: string; unit: string; baseUnit: string; currentQuantity: number; isActive?: boolean }

export interface CancellationLine {
  rawMaterialId: string; materialName: string; baseUnit: string; orderItemIndex: number; itemName: string;
  maxRestorable: number; unitCost: number | null;
}
export interface PendingCancellation {
  _id: string; orderNumber: string; orderType: string; tableNumber: number | null; totalAmount: number;
  cancelledAt: string; cancellationReason: string; itemCount: number;
}

export interface ExpenseRow {
  _id: string; category: string; customCategoryName?: string; amount: number; expenseDate: string;
  description?: string; paymentStatus?: PaymentStatus; paidAmount?: number; hasReceipt?: boolean;
}
export interface RecurringRule {
  _id: string; name: string; category: string; amount: number; frequency: string; interval: number;
  startDate: string; endDate: string | null; generatedPaymentStatus: string; isActive: boolean;
}

// ── Suppliers ───────────────────────────────────────────────────
export const listSuppliers = async (params: { search?: string; active?: boolean } = {}): Promise<Supplier[]> => {
  const query: Record<string, string> = {};
  if (params.search) query.search = params.search;
  if (params.active !== undefined) query.active = String(params.active);
  return (await API.get('/suppliers', { params: query })).data.data;
};
export const createSupplier = async (body: Partial<Supplier>): Promise<Supplier> => (await API.post('/suppliers', body)).data.data;
export const updateSupplier = async (id: string, body: Partial<Supplier>): Promise<Supplier> => (await API.patch(`/suppliers/${id}`, body)).data.data;
export const getSupplier = async (id: string): Promise<Supplier> => (await API.get(`/suppliers/${id}`)).data.data;

// ── Purchases ───────────────────────────────────────────────────
export interface CreatePurchaseInput {
  idempotencyKey: string; supplierId?: string; supplierName?: string; invoiceNumber?: string; purchaseDate?: string;
  taxAmount?: number; notes?: string; paidAmount?: number; paymentMethod?: string;
  items: Array<{ rawMaterialId: string; quantity: number; unit?: string; unitPrice: number }>;
}
export const listPurchases = async (params: { supplierId?: string; paymentStatus?: string; page?: number } = {}) =>
  (await API.get('/purchases', { params })).data as { data: Purchase[]; total: number; pageOutstandingAmount: number };
export const getPurchase = async (id: string): Promise<Purchase> => (await API.get(`/purchases/${id}`)).data.data;
export const createPurchase = async (body: CreatePurchaseInput): Promise<{ purchase: Purchase; duplicate: boolean }> => {
  const res = await API.post('/purchases', body);
  return { purchase: res.data.data, duplicate: !!res.data.duplicate };
};
export const addPurchasePayment = async (id: string, body: { idempotencyKey: string; amount: number; method: string; reference?: string }) =>
  (await API.post(`/purchases/${id}/payments`, body)).data.data as { payment: Payment; purchase: Purchase };

// ── Purchase corrections (restaurant admin only; never edit history) ──
export const createPurchaseReturn = async (
  purchaseId: string,
  body: { idempotencyKey: string; reason: string; lines: Array<{ purchaseLineId: string; quantity: number; unit?: string }> }
) => (await API.post(`/purchases/${purchaseId}/returns`, body)).data.data as { purchaseReturn: { totalCredit: number }; purchase: Purchase; duplicate: boolean };
export const reversePurchasePayment = async (paymentId: string, body: { idempotencyKey: string; reason: string }) =>
  (await API.post(`/purchases/payments/${paymentId}/reversals`, body)).data.data as { purchase: Purchase };
export const amendPurchase = async (purchaseId: string, body: { idempotencyKey: string; field: 'invoiceNumber' | 'notes'; value: string; reason: string }) =>
  (await API.post(`/purchases/${purchaseId}/amendments`, body)).data.data;

// ── Stock reconciliation (read-only report + explicit approval) ──
export interface MismatchRow { _id: string; name: string; baseUnit: string; currentQuantity: number; ledgerSum: number; difference: number }
export const approveStockCorrection = async (
  materialId: string,
  body: { idempotencyKey: string; reviewedStock: number; reviewedLedgerSum: number; approvedQuantity: number; unit?: string; reason: string }
) => (await API.post(`/financials/reports/inventory-mismatch/${materialId}/corrections`, body)).data.data;
export const removeExpenseReceipt = async (id: string) => (await API.delete(`/financials/expenses/${id}/receipt`)).data;

// ── Inventory (read) ────────────────────────────────────────────
export const listMaterials = async (): Promise<RawMaterialLite[]> => (await API.get('/inventory', { params: { active: 'true' } })).data.data;
export const getCostReview = async () => (await API.get('/inventory/cost-review')).data.data as Array<{ _id: string; name: string; unit: string; baseUnit: string; currentQuantity: number; purchasePrice: number; reasons: string[] }>;
export const setMaterialCost = async (id: string, cost: number, costUnit?: string) => (await API.post(`/inventory/${id}/cost`, { cost, costUnit })).data.data;

// ── Wastage ─────────────────────────────────────────────────────
export const createWastage = async (body: { idempotencyKey: string; reason: string; notes?: string; items: WastageLine[] }) => {
  const res = await API.post('/wastage', body);
  return { wastage: res.data.data as WastageEntry, duplicate: !!res.data.duplicate };
};
export const listWastage = async (params: { reason?: string; page?: number } = {}) =>
  (await API.get('/wastage', { params })).data as { data: WastageEntry[]; total: number };

// ── Cancellation decisions (restaurant admin only) ──────────────
export const listPendingCancellations = async (): Promise<PendingCancellation[]> => (await API.get('/cancellation-decisions')).data.data;
export const getCancellationDetail = async (orderId: string) =>
  (await API.get(`/cancellation-decisions/${orderId}`)).data.data as { decided: boolean; lines?: CancellationLine[]; order?: { orderNumber: string } };
export const submitCancellationDecision = async (
  orderId: string,
  body: { idempotencyKey: string; notes?: string; restore: Array<{ rawMaterialId: string; orderItemIndex: number; quantity: number; untouchedConfirmed: true }> }
) => (await API.post(`/cancellation-decisions/${orderId}/decision`, body)).data;

// ── Expenses ────────────────────────────────────────────────────
export const listExpenses = async (params: Record<string, string | number> = {}) =>
  (await API.get('/financials/expenses', { params })).data as { data: ExpenseRow[]; total: number };
export const createExpense = async (body: Record<string, unknown>) => (await API.post('/financials/expenses', body)).data.data as ExpenseRow;
export const addExpensePayment = async (id: string, body: { idempotencyKey: string; amount: number; method: string }) =>
  (await API.post(`/financials/expenses/${id}/payments`, body)).data.data;
export const getExpenseCategories = async () => (await API.get('/financials/expense-categories')).data.data as { fixed: string[]; custom: Array<{ _id: string; name: string; isActive: boolean }> };
export const createExpenseCategory = async (name: string) => (await API.post('/financials/expense-categories', { name })).data.data;
export const listRecurring = async (): Promise<RecurringRule[]> => (await API.get('/financials/recurring-expenses')).data.data;
export const createRecurring = async (body: Record<string, unknown>) => (await API.post('/financials/recurring-expenses', body)).data.data as RecurringRule;
export const runRecurring = async () => (await API.post('/financials/recurring-expenses/run')).data.data as { generated: number; remaining: number };
export const uploadExpenseReceipt = async (id: string, file: File) => {
  const form = new FormData();
  form.append('image', file);
  return (await API.post(`/financials/expenses/${id}/receipt`, form)).data;
};
export const getReceiptUrl = async (id: string): Promise<string> => (await API.get(`/financials/expenses/${id}/receipt-url`)).data.data.url;

// ── Reports ─────────────────────────────────────────────────────
export const getReport = async <T = unknown>(name: string, range = 'month'): Promise<T> =>
  (await API.get(`/financials/reports/${name}`, { params: { range } })).data.data as T;
export const getSummary = async (range = 'month') => (await API.get('/financials/summary', { params: { range } })).data.data;
export const getFinancialSettings = async () => (await API.get('/financials/settings')).data.data as { inputTaxCreditEnabled: boolean };
export const updateFinancialSettings = async (inputTaxCreditEnabled: boolean) => (await API.patch('/financials/settings', { inputTaxCreditEnabled })).data.data;
