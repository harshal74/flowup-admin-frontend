import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../services/procurementApi')>();
  return { ...actual, listWastage: vi.fn(), listMaterials: vi.fn(), createWastage: vi.fn() };
});
import * as api from '../services/procurementApi';
import { WastagePage, validateWastage } from './WastagePage';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const MATS = [{ _id: 'm1', name: 'Flour', unit: 'g', baseUnit: 'g', currentQuantity: 100 }];

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset());
  m.listWastage.mockResolvedValue({ data: [], total: 0 });
  m.listMaterials.mockResolvedValue(MATS);
});

describe('validateWastage', () => {
  it('needs a material and a positive quantity within stock (base unit)', () => {
    expect(validateWastage('SPOILED', [{ rawMaterialId: '', quantity: '', unit: '' }], MATS).line0material).toBeTruthy();
    expect(validateWastage('SPOILED', [{ rawMaterialId: 'm1', quantity: '0', unit: '' }], MATS).line0quantity).toBeTruthy();
    expect(validateWastage('SPOILED', [{ rawMaterialId: 'm1', quantity: '101', unit: '' }], MATS).line0quantity).toMatch(/only 100 g/i);
    expect(validateWastage('SPOILED', [{ rawMaterialId: 'm1', quantity: '10', unit: '' }], MATS)).toEqual({});
    // With an explicit unit the server converts and checks the stock.
    expect(validateWastage('SPOILED', [{ rawMaterialId: 'm1', quantity: '0.05', unit: 'kg' }], MATS)).toEqual({});
  });
});

describe('WastagePage', () => {
  it('shows an empty history and records a bulk entry with one idempotency key per attempt', async () => {
    m.createWastage.mockRejectedValueOnce({ response: { data: { message: 'Temporary failure' } } }).mockResolvedValueOnce({ wastage: { _id: 'w1' }, duplicate: false });
    render(<WastagePage />);
    expect(await screen.findByText(/no wastage recorded/i)).toBeInTheDocument();
    const form = screen.getByRole('form', { name: /wastage form/i });

    await userEvent.click(within(form).getByRole('button', { name: /record wastage/i }));
    expect(await within(form).findByText(/choose a material/i)).toBeInTheDocument();
    expect(m.createWastage).not.toHaveBeenCalled();

    await userEvent.selectOptions(await within(form).findByLabelText('Material 1'), 'm1');
    await userEvent.type(within(form).getByLabelText('Quantity 1'), '25');
    await userEvent.selectOptions(within(form).getByLabelText(/reason/i), 'END_OF_DAY');
    await userEvent.click(within(form).getByRole('button', { name: /record wastage/i }));
    await waitFor(() => expect(m.createWastage).toHaveBeenCalledTimes(1));
    await userEvent.click(within(form).getByRole('button', { name: /record wastage/i }));
    await waitFor(() => expect(m.createWastage).toHaveBeenCalledTimes(2));

    const [a, b] = m.createWastage.mock.calls.map((c) => c[0]);
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
    expect(b).toMatchObject({ reason: 'END_OF_DAY', items: [{ rawMaterialId: 'm1', quantity: 25 }] });
  });

  it('flags entries whose cost is unconfirmed', async () => {
    m.listWastage.mockResolvedValue({ data: [{ _id: 'w1', wastageDate: '2026-12-01T00:00:00Z', reason: 'SPOILED', totalCost: 0, hasUnconfirmedCost: true, items: [{ baseQuantity: 1, reason: 'SPOILED', totalCost: null, stockEffect: 'REMOVED' }] }], total: 1 });
    render(<WastagePage />);
    expect(await screen.findByText(/cost unconfirmed/i)).toBeInTheDocument();
  });

  it('shows a load error with retry', async () => {
    m.listWastage.mockReset();
    m.listWastage.mockRejectedValueOnce({ response: { data: { message: 'Boom' } } }).mockResolvedValueOnce({ data: [], total: 0 });
    render(<WastagePage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText(/no wastage recorded/i)).toBeInTheDocument();
  });
});
