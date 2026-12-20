import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../../services/procurementApi')>();
  return { ...actual, createPurchaseReturn: vi.fn(), reversePurchasePayment: vi.fn(), amendPurchase: vi.fn() };
});
import * as api from '../../services/procurementApi';
import { PurchaseCorrections, validateReason, validateReturn } from './PurchaseCorrections';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const PURCHASE = {
  _id: 'p1', supplierId: null, supplierName: 'V', purchaseDate: '2026-12-01T00:00:00Z', subtotal: 100, taxAmount: 0, totalAmount: 100,
  paidAmount: 100, outstandingAmount: 0, paymentStatus: 'PAID' as const, returnedAmount: 0, supplierCreditDue: 0,
  items: [{ _id: 'l1', rawMaterialId: 'm1', materialName: 'Flour', quantity: 100, unit: null, unitPrice: 1, baseQuantity: 100, baseUnit: 'g', returnedBaseQuantity: 40 }],
  payments: [
    { _id: 'pay1', amount: 60, method: 'UPI', paidAt: '2026-12-01T00:00:00Z' },
    { _id: 'pay2', amount: 40, method: 'CASH', paidAt: '2026-12-01T00:00:00Z', reversed: true },
  ],
};

beforeEach(() => { Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset()); });

describe('validators', () => {
  it('validateReturn needs an item, a positive quantity and a reason', () => {
    expect(validateReturn(PURCHASE, '', '', '')).toMatchObject({ line: expect.any(String), quantity: expect.any(String), reason: expect.any(String) });
    expect(validateReturn(PURCHASE, 'l1', '-1', 'bad goods').quantity).toBeTruthy();
    expect(validateReturn(PURCHASE, 'l1', '5', 'bad goods')).toEqual({});
  });
  it('validateReason', () => { expect(validateReason('ab')).toBeTruthy(); expect(validateReason('Duplicate')).toBeUndefined(); });
});

describe('PurchaseCorrections', () => {
  it('shows the returnable quantity, flags supplier credit without assuming a refund, and hides reversed payments from reversal', () => {
    render(<PurchaseCorrections purchase={{ ...PURCHASE, returnedAmount: 40, supplierCreditDue: 40 }} onChanged={vi.fn()} />);
    expect(screen.getByRole('option', { name: /Flour · 60 g returnable/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/supplier owes you/i);
    expect(screen.getByRole('status')).toHaveTextContent(/refund is not assumed/i);
    expect(screen.getAllByRole('button', { name: /^Reverse$/ })).toHaveLength(1);   // pay2 is already reversed
  });

  it('refuses an invalid return, then keeps ONE key across a failed attempt and its retry', async () => {
    const onChanged = vi.fn();
    m.createPurchaseReturn.mockRejectedValueOnce({ response: { data: { message: 'Temporary failure' } } }).mockResolvedValueOnce({ purchaseReturn: { totalCredit: 10 }, purchase: PURCHASE, duplicate: false });
    render(<PurchaseCorrections purchase={PURCHASE} onChanged={onChanged} />);
    const form = screen.getByRole('form', { name: /return goods/i });
    await userEvent.click(within(form).getByRole('button', { name: /record return/i }));
    expect(await within(form).findByText(/choose the item/i)).toBeInTheDocument();
    expect(m.createPurchaseReturn).not.toHaveBeenCalled();

    await userEvent.selectOptions(within(form).getByLabelText('Item to return'), 'l1');
    await userEvent.type(within(form).getByLabelText('Return quantity'), '10');
    await userEvent.type(within(form).getByLabelText('Return reason'), 'Damaged on arrival');
    await userEvent.click(within(form).getByRole('button', { name: /record return/i }));
    expect(await within(form).findByText('Temporary failure')).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: /record return/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());

    const [, a] = m.createPurchaseReturn.mock.calls[0];
    const [, b] = m.createPurchaseReturn.mock.calls[1];
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
    expect(b).toMatchObject({ reason: 'Damaged on arrival', lines: [{ purchaseLineId: 'l1', quantity: 10 }] });
  });

  it('reverses a payment only with a reason', async () => {
    m.reversePurchasePayment.mockResolvedValue({ purchase: PURCHASE });
    const onChanged = vi.fn();
    render(<PurchaseCorrections purchase={PURCHASE} onChanged={onChanged} />);
    await userEvent.click(screen.getByRole('button', { name: /^Reverse$/ }));
    const form = screen.getByRole('form', { name: /reverse payment/i });
    await userEvent.click(within(form).getByRole('button', { name: /confirm reversal/i }));
    expect(await within(form).findByText(/reason is required/i)).toBeInTheDocument();
    expect(m.reversePurchasePayment).not.toHaveBeenCalled();
    await userEvent.type(within(form).getByLabelText('Reversal reason'), 'Entered twice');
    await userEvent.click(within(form).getByRole('button', { name: /confirm reversal/i }));
    await waitFor(() => expect(m.reversePurchasePayment).toHaveBeenCalledWith('pay1', expect.objectContaining({ reason: 'Entered twice', idempotencyKey: expect.any(String) })));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('shows a server error for a duplicate reversal without closing the form', async () => {
    m.reversePurchasePayment.mockRejectedValue({ response: { status: 409, data: { code: 'ALREADY_REVERSED', message: 'This payment was already reversed.' } } });
    render(<PurchaseCorrections purchase={PURCHASE} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /^Reverse$/ }));
    const form = screen.getByRole('form', { name: /reverse payment/i });
    await userEvent.type(within(form).getByLabelText('Reversal reason'), 'Entered twice');
    await userEvent.click(within(form).getByRole('button', { name: /confirm reversal/i }));
    expect(await within(form).findByText(/already reversed/i)).toBeInTheDocument();
  });

  it('amends the invoice number with a reason', async () => {
    m.amendPurchase.mockResolvedValue({});
    render(<PurchaseCorrections purchase={PURCHASE} onChanged={vi.fn()} />);
    const form = screen.getByRole('form', { name: /amend invoice number/i });
    await userEvent.type(within(form).getByLabelText('New invoice number'), 'INV-9');
    await userEvent.click(within(form).getByRole('button', { name: /^amend$/i }));
    expect(await within(form).findByText(/reason is required/i)).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText('Amendment reason'), 'Typo');
    await userEvent.click(within(form).getByRole('button', { name: /^amend$/i }));
    await waitFor(() => expect(m.amendPurchase).toHaveBeenCalledWith('p1', expect.objectContaining({ field: 'invoiceNumber', value: 'INV-9', reason: 'Typo' })));
  });
});
