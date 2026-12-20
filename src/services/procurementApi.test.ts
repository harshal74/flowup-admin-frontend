import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
import API from '../lib/api';
import * as svc from './procurementApi';

const api = API as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn> };

beforeEach(() => { api.get.mockReset(); api.post.mockReset(); api.patch.mockReset(); });

describe('apiError', () => {
  it('prefers the server message and code', () => {
    const e = svc.apiError({ response: { status: 409, data: { message: 'Already decided', code: 'DECISION_ALREADY_MADE' } } });
    expect(e).toEqual({ message: 'Already decided', code: 'DECISION_ALREADY_MADE', status: 409 });
  });
  it('reports a network error when there is no response', () => {
    expect(svc.apiError({ message: 'Network Error' }).message).toMatch(/network/i);
  });
  it('falls back to a generic message', () => {
    expect(svc.apiError({ response: { status: 500, data: {} } }, 'Fallback').message).toBe('Fallback');
  });
});

describe('newIdempotencyKey', () => {
  it('is unique, URL-safe and within the backend limit', () => {
    const keys = new Set(Array.from({ length: 50 }, () => svc.newIdempotencyKey('purchase')));
    expect(keys.size).toBe(50);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
  });
});

describe('endpoints', () => {
  it('suppliers: list passes search/active, create/update hit the right URLs', async () => {
    api.get.mockResolvedValue({ data: { data: [{ _id: '1' }] } });
    expect(await svc.listSuppliers({ search: 'fre', active: true })).toEqual([{ _id: '1' }]);
    expect(api.get).toHaveBeenCalledWith('/suppliers', { params: { search: 'fre', active: 'true' } });
    api.post.mockResolvedValue({ data: { data: { _id: '2' } } });
    await svc.createSupplier({ name: 'X' });
    expect(api.post).toHaveBeenCalledWith('/suppliers', { name: 'X' });
    api.patch.mockResolvedValue({ data: { data: { _id: '2' } } });
    await svc.updateSupplier('2', { isActive: false });
    expect(api.patch).toHaveBeenCalledWith('/suppliers/2', { isActive: false });
  });

  it('purchases: sends the idempotency key and reports duplicates', async () => {
    api.post.mockResolvedValue({ data: { data: { _id: 'p1' }, duplicate: true } });
    const res = await svc.createPurchase({ idempotencyKey: 'k-12345678', supplierName: 'V', items: [{ rawMaterialId: 'm', quantity: 1, unitPrice: 2 }] });
    expect(res).toEqual({ purchase: { _id: 'p1' }, duplicate: true });
    expect(api.post.mock.calls[0][0]).toBe('/purchases');
    expect(api.post.mock.calls[0][1].idempotencyKey).toBe('k-12345678');
    api.post.mockResolvedValue({ data: { data: { payment: {}, purchase: {} } } });
    await svc.addPurchasePayment('p1', { idempotencyKey: 'pay-12345678', amount: 5, method: 'UPI' });
    expect(api.post.mock.calls[1][0]).toBe('/purchases/p1/payments');
  });

  it('cancellation decisions, wastage and reports use the backend paths', async () => {
    api.get.mockResolvedValue({ data: { data: [] } });
    await svc.listPendingCancellations();
    expect(api.get).toHaveBeenCalledWith('/cancellation-decisions');
    api.post.mockResolvedValue({ data: { success: true } });
    await svc.submitCancellationDecision('o1', { idempotencyKey: 'dec-12345678', restore: [] });
    expect(api.post).toHaveBeenCalledWith('/cancellation-decisions/o1/decision', { idempotencyKey: 'dec-12345678', restore: [] });
    api.post.mockResolvedValue({ data: { data: { _id: 'w' }, duplicate: false } });
    await svc.createWastage({ idempotencyKey: 'w-123456789', reason: 'SPOILED', items: [] });
    expect(api.post.mock.calls[api.post.mock.calls.length - 1][0]).toBe('/wastage');
    api.get.mockResolvedValue({ data: { data: { ok: 1 } } });
    await svc.getReport('inventory-valuation', 'month');
    expect(api.get).toHaveBeenLastCalledWith('/financials/reports/inventory-valuation', { params: { range: 'month' } });
  });

  it('receipts are uploaded as multipart and read through a signed URL', async () => {
    api.post.mockResolvedValue({ data: { success: true } });
    await svc.uploadExpenseReceipt('e1', new File(['x'], 'r.png', { type: 'image/png' }));
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe('/financials/expenses/e1/receipt');
    expect(body).toBeInstanceOf(FormData);
    api.get.mockResolvedValue({ data: { data: { url: 'https://signed.example/x?X-Amz-Signature=1' } } });
    expect(await svc.getReceiptUrl('e1')).toContain('X-Amz-Signature');
  });
});
