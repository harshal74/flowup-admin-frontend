import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../services/procurementApi')>();
  return { ...actual, listSuppliers: vi.fn(), createSupplier: vi.fn(), updateSupplier: vi.fn(), getSupplier: vi.fn() };
});
import * as api from '../services/procurementApi';
import { SuppliersPage, validateSupplier } from './SuppliersPage';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const supplier = (over = {}) => ({ _id: 's1', name: 'Fresh Farms', phone: '999', isActive: true, ...over });

beforeEach(() => { Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset()); });

describe('validateSupplier', () => {
  it('requires a name and a valid email', () => {
    expect(validateSupplier({ name: ' ', contactPerson: '', phone: '', email: '', gstin: '', address: '', notes: '' }).name).toBeTruthy();
    expect(validateSupplier({ name: 'A', contactPerson: '', phone: '', email: 'nope', gstin: '', address: '', notes: '' }).email).toBeTruthy();
    expect(validateSupplier({ name: 'A', contactPerson: '', phone: '', email: 'a@b.co', gstin: '', address: '', notes: '' })).toEqual({});
  });
});

describe('SuppliersPage', () => {
  it('shows a loading state, then the suppliers', async () => {
    m.listSuppliers.mockResolvedValue([supplier()]);
    render(<SuppliersPage />);
    expect(screen.getByRole('status')).toHaveTextContent(/loading suppliers/i);
    expect(await screen.findByText('Fresh Farms')).toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    m.listSuppliers.mockResolvedValue([]);
    render(<SuppliersPage />);
    expect(await screen.findByText(/no suppliers yet/i)).toBeInTheDocument();
  });

  it('shows an error with a working retry', async () => {
    m.listSuppliers.mockRejectedValueOnce({ response: { data: { message: 'Server down' } } }).mockResolvedValueOnce([supplier()]);
    render(<SuppliersPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down');
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Fresh Farms')).toBeInTheDocument();
  });

  it('validates before calling the API', async () => {
    m.listSuppliers.mockResolvedValue([]);
    render(<SuppliersPage />);
    await screen.findByText(/no suppliers yet/i);
    await userEvent.click(screen.getByRole('button', { name: /add supplier/i }));
    const form = screen.getByRole('form', { name: /supplier form/i });
    await userEvent.click(form.querySelector('button[type="submit"]') as HTMLElement);
    expect(await screen.findByText(/supplier name is required/i)).toBeInTheDocument();
    expect(m.createSupplier).not.toHaveBeenCalled();
  });

  it('creates a supplier and refreshes the list; maps a duplicate-name error to the field', async () => {
    m.listSuppliers.mockResolvedValueOnce([]).mockResolvedValue([supplier()]);
    m.createSupplier.mockResolvedValue(supplier());
    render(<SuppliersPage />);
    await screen.findByText(/no suppliers yet/i);
    await userEvent.click(screen.getByRole('button', { name: /add supplier/i }));
    await userEvent.type(screen.getByLabelText(/^name/i), 'Fresh Farms');
    const form = screen.getByRole('form', { name: /supplier form/i });
    await userEvent.click(form.querySelector('button[type="submit"]') as HTMLElement);
    await waitFor(() => expect(m.createSupplier).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fresh Farms' })));
    expect(await screen.findByText('Fresh Farms')).toBeInTheDocument();

    m.createSupplier.mockRejectedValue({ response: { status: 409, data: { code: 'SUPPLIER_EXISTS', message: 'A supplier with this name already exists' } } });
    await userEvent.click(screen.getByRole('button', { name: /add supplier/i }));
    await userEvent.type(screen.getByLabelText(/^name/i), 'Fresh Farms');
    await userEvent.click(screen.getByRole('form', { name: /supplier form/i }).querySelector('button[type="submit"]') as HTMLElement);
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
  });

  it('deactivates a supplier and shows its outstanding balance', async () => {
    m.listSuppliers.mockResolvedValue([supplier()]);
    m.updateSupplier.mockResolvedValue(supplier({ isActive: false }));
    m.getSupplier.mockResolvedValue({ ...supplier(), balance: { purchaseCount: 2, totalPurchased: 150, totalPaid: 25, outstandingAmount: 125 } });
    render(<SuppliersPage />);
    await userEvent.click(await screen.findByRole('button', { name: /deactivate/i }));
    await waitFor(() => expect(m.updateSupplier).toHaveBeenCalledWith('s1', { isActive: false }));
    await userEvent.click(screen.getByRole('button', { name: /balance/i }));
    expect(await screen.findByLabelText(/supplier balance/i)).toHaveTextContent('125.00');
  });
});
