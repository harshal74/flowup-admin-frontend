import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../services/procurementApi')>();
  return {
    ...actual, listPurchases: vi.fn(), listSuppliers: vi.fn(), listMaterials: vi.fn(), createPurchase: vi.fn(),
    getPurchase: vi.fn(), addPurchasePayment: vi.fn(),
  };
});
import * as api from '../services/procurementApi';
import { PurchasesPage, validatePurchase, type PurchaseForm } from './PurchasesPage';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const purchase = (over = {}) => ({
  _id: 'p1', supplierId: null, supplierName: 'Local Market', purchaseDate: '2026-12-01T00:00:00Z', items: [], subtotal: 100, taxAmount: 0,
  totalAmount: 100, paidAmount: 0, outstandingAmount: 100, paymentStatus: 'UNPAID', ...over,
});
const form = (over: Partial<PurchaseForm> = {}): PurchaseForm => ({
  supplierId: '', supplierName: 'V', invoiceNumber: '', taxAmount: '', paidAmount: '', paymentMethod: 'CASH',
  lines: [{ rawMaterialId: 'm1', quantity: '10', unit: '', unitPrice: '5' }], ...over,
});

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset());
  m.listPurchases.mockResolvedValue({ data: [], total: 0, pageOutstandingAmount: 0 });
  m.listSuppliers.mockResolvedValue([]);
  m.listMaterials.mockResolvedValue([{ _id: 'm1', name: 'Flour', unit: 'g', baseUnit: 'g', currentQuantity: 0 }]);
});

describe('validatePurchase', () => {
  it('accepts a valid purchase', () => expect(validatePurchase(form())).toEqual({}));
  it('requires a supplier or vendor name', () => expect(validatePurchase(form({ supplierName: '' })).supplier).toBeTruthy());
  it('rejects zero / negative quantity and price and a missing material', () => {
    const e = validatePurchase(form({ lines: [{ rawMaterialId: '', quantity: '0', unit: '', unitPrice: '-1' }] }));
    expect(e.line0material).toBeTruthy(); expect(e.line0quantity).toBeTruthy(); expect(e.line0price).toBeTruthy();
  });
  it('rejects a payment above the total (incl. tax) but accepts an exact one', () => {
    expect(validatePurchase(form({ taxAmount: '10', paidAmount: '61' })).paid).toBeTruthy();
    expect(validatePurchase(form({ taxAmount: '10', paidAmount: '60' })).paid).toBeUndefined();
  });
});

describe('PurchasesPage', () => {
  it('shows loading, empty, and error states', async () => {
    render(<PurchasesPage />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(await screen.findByText(/no purchases yet/i)).toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    m.listPurchases.mockReset();
    m.listPurchases.mockRejectedValueOnce({ response: { data: { message: 'Boom' } } }).mockResolvedValueOnce({ data: [purchase()], total: 1, pageOutstandingAmount: 100 });
    render(<PurchasesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Local Market')).toBeInTheDocument();
    expect(screen.getByText('UNPAID')).toBeInTheDocument();
  });

  it('blocks submission with validation errors and reuses ONE idempotency key when a failed save is retried', async () => {
    m.createPurchase.mockRejectedValueOnce({ response: { data: { message: 'Temporary failure' } } }).mockResolvedValueOnce({ purchase: purchase(), duplicate: false });
    render(<PurchasesPage />);
    await screen.findByText(/no purchases yet/i);
    await userEvent.click(screen.getByRole('button', { name: /new purchase/i }));
    const f = await screen.findByRole('form', { name: /purchase form/i });
    const submit = within(f).getByRole('button', { name: /record purchase/i });

    await userEvent.click(submit);                       // nothing filled in
    expect(await within(f).findByText(/choose a supplier or type a vendor name/i)).toBeInTheDocument();
    expect(m.createPurchase).not.toHaveBeenCalled();

    await userEvent.type(within(f).getByLabelText(/vendor name/i), 'Local Market');
    await userEvent.selectOptions(within(f).getByLabelText('Material 1'), 'm1');
    await userEvent.type(within(f).getByLabelText('Quantity 1'), '10');
    await userEvent.type(within(f).getByLabelText('Unit price 1'), '5');
    await userEvent.click(submit);                       // first attempt fails
    await waitFor(() => expect(m.createPurchase).toHaveBeenCalledTimes(1));
    await userEvent.click(within(f).getByRole('button', { name: /record purchase/i }));   // retry
    await waitFor(() => expect(m.createPurchase).toHaveBeenCalledTimes(2));

    const [first, second] = m.createPurchase.mock.calls.map((c) => c[0]);
    expect(first.idempotencyKey).toBe(second.idempotencyKey);
    expect(second).toMatchObject({ supplierName: 'Local Market', items: [{ rawMaterialId: 'm1', quantity: 10, unitPrice: 5 }] });
  });

  it('records a partial payment, refusing more than the outstanding balance', async () => {
    m.listPurchases.mockResolvedValue({ data: [purchase()], total: 1, pageOutstandingAmount: 100 });
    m.getPurchase.mockResolvedValue({ ...purchase(), payments: [] });
    m.addPurchasePayment.mockResolvedValue({ payment: {}, purchase: purchase({ paidAmount: 40, outstandingAmount: 60, paymentStatus: 'PARTIAL' }) });
    render(<PurchasesPage />);
    await userEvent.click(await screen.findByRole('button', { name: /open/i }));
    const pay = await screen.findByRole('form', { name: /add payment/i });
    await userEvent.type(within(pay).getByLabelText(/payment amount/i), '150');
    await userEvent.click(within(pay).getByRole('button', { name: /add payment/i }));
    expect(await within(pay).findByText(/cannot exceed the outstanding/i)).toBeInTheDocument();
    expect(m.addPurchasePayment).not.toHaveBeenCalled();

    await userEvent.clear(within(pay).getByLabelText(/payment amount/i));
    await userEvent.type(within(pay).getByLabelText(/payment amount/i), '40');
    await userEvent.click(within(pay).getByRole('button', { name: /add payment/i }));
    await waitFor(() => expect(m.addPurchasePayment).toHaveBeenCalledWith('p1', expect.objectContaining({ amount: 40, method: 'UPI', idempotencyKey: expect.any(String) })));
  });
});
