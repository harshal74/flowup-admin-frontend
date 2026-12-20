import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../services/procurementApi')>();
  return {
    ...actual, listExpenses: vi.fn(), listRecurring: vi.fn(), getExpenseCategories: vi.fn(), createExpense: vi.fn(),
    addExpensePayment: vi.fn(), createRecurring: vi.fn(), runRecurring: vi.fn(), createExpenseCategory: vi.fn(),
    uploadExpenseReceipt: vi.fn(), getReceiptUrl: vi.fn(),
  };
});
import * as api from '../services/procurementApi';
import { ExpensesPage, validateExpense, validateRecurring } from './ExpensesPage';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const base = { category: 'RENT', customCategoryId: '', amount: '1000', expenseDate: '2026-12-01', description: '', paymentStatus: '' as const, paidAmount: '', paymentMethod: 'CASH' };

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset());
  m.listExpenses.mockResolvedValue({ data: [], total: 0 });
  m.listRecurring.mockResolvedValue([]);
  m.getExpenseCategories.mockResolvedValue({ fixed: ['RENT', 'WATER'], custom: [{ _id: 'c1', name: 'Pest control', isActive: true }] });
});

describe('validators', () => {
  it('validateExpense', () => {
    expect(validateExpense(base)).toEqual({});
    expect(validateExpense({ ...base, amount: '0' }).amount).toBeTruthy();
    expect(validateExpense({ ...base, category: '' }).category).toBeTruthy();
    expect(validateExpense({ ...base, category: 'CUSTOM' }).category).toBeTruthy();
    expect(validateExpense({ ...base, paymentStatus: 'PARTIAL', paidAmount: '1000' }).paidAmount).toBeTruthy();
    expect(validateExpense({ ...base, paymentStatus: 'PARTIAL', paidAmount: '400' })).toEqual({});
  });
  it('validateRecurring', () => {
    const ok = { name: 'Rent', amount: '1000', interval: '1', startDate: '2026-12-01' };
    expect(validateRecurring(ok)).toEqual({});
    expect(validateRecurring({ ...ok, interval: '0' }).interval).toBeTruthy();
    expect(validateRecurring({ ...ok, interval: '1.5' }).interval).toBeTruthy();
    expect(validateRecurring({ ...ok, name: '' }).name).toBeTruthy();
  });
});

describe('ExpensesPage', () => {
  it('shows the empty state and the custom category in the category list', async () => {
    render(<ExpensesPage />);
    expect(await screen.findByText(/no expenses yet/i)).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /custom category/i })).toBeInTheDocument();
    expect(screen.getByText('Pest control')).toBeInTheDocument();
  });

  it('blocks an invalid expense, then sends one idempotency key for the submission', async () => {
    m.createExpense.mockResolvedValue({ _id: 'e1' });
    render(<ExpensesPage />);
    await screen.findByText(/no expenses yet/i);
    const form = screen.getByRole('form', { name: 'Expense form' });
    await userEvent.click(within(form).getByRole('button', { name: /add expense/i }));
    expect(await within(form).findByText(/choose a category/i)).toBeInTheDocument();
    expect(m.createExpense).not.toHaveBeenCalled();
    await userEvent.selectOptions(within(form).getByLabelText('Category'), 'RENT');
    await userEvent.type(within(form).getByLabelText('Amount'), '1000');
    await userEvent.selectOptions(within(form).getByLabelText('Payment'), 'UNPAID');
    await userEvent.click(within(form).getByRole('button', { name: /add expense/i }));
    await waitFor(() => expect(m.createExpense).toHaveBeenCalledTimes(1));
    expect(m.createExpense.mock.calls[0][0]).toMatchObject({ category: 'RENT', amount: 1000, paymentStatus: 'UNPAID', idempotencyKey: expect.any(String) });
  });

  it('refuses a payment above the outstanding amount, and records a valid partial one', async () => {
    m.listExpenses.mockResolvedValue({ data: [{ _id: 'e1', category: 'RENT', amount: 1000, expenseDate: '2026-12-01T00:00:00Z', paymentStatus: 'PARTIAL', paidAmount: 400 }], total: 1 });
    m.addExpensePayment.mockResolvedValue({});
    render(<ExpensesPage />);
    await userEvent.click(await screen.findByRole('button', { name: /^pay$/i }));
    const form = screen.getByRole('form', { name: /expense payment/i });
    await userEvent.type(within(form).getByLabelText(/payment amount/i), '700');
    await userEvent.click(within(form).getByRole('button', { name: /add payment/i }));
    expect(await within(form).findByText(/cannot exceed the outstanding/i)).toBeInTheDocument();
    expect(m.addExpensePayment).not.toHaveBeenCalled();
    await userEvent.clear(within(form).getByLabelText(/payment amount/i));
    await userEvent.type(within(form).getByLabelText(/payment amount/i), '600');
    await userEvent.click(within(form).getByRole('button', { name: /add payment/i }));
    await waitFor(() => expect(m.addExpensePayment).toHaveBeenCalledWith('e1', expect.objectContaining({ amount: 600, idempotencyKey: expect.any(String) })));
  });

  it('rejects an oversized receipt before uploading', async () => {
    m.listExpenses.mockResolvedValue({ data: [{ _id: 'e1', category: 'RENT', amount: 10, expenseDate: '2026-12-01T00:00:00Z' }], total: 1 });
    render(<ExpensesPage />);
    const input = await screen.findByLabelText(/attach receipt for rent/i);
    const big = new File([new Uint8Array(6 * 1024 * 1024)], 'big.png', { type: 'image/png' });
    await userEvent.upload(input, big);
    expect(m.uploadExpenseReceipt).not.toHaveBeenCalled();
  });

  it('shows an error with retry', async () => {
    m.listExpenses.mockReset();
    m.listExpenses.mockRejectedValueOnce({ response: { data: { message: 'Down' } } }).mockResolvedValueOnce({ data: [], total: 0 });
    render(<ExpensesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Down');
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText(/no expenses yet/i)).toBeInTheDocument();
  });
});
