import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../services/procurementApi')>();
  return { ...actual, getSummary: vi.fn(), getReport: vi.fn(), getFinancialSettings: vi.fn(), updateFinancialSettings: vi.fn(), approveStockCorrection: vi.fn() };
});
import * as api from '../services/procurementApi';
import { InventoryValuation, ProfitAndLoss, ReportsPage, StockCheck, validateApproval } from './ReportsPage';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const PNL = {
  revenue: 500, cogs: 100, cogsEstimated: false, grossProfit: 400, wastageLoss: 20, wastageUnconfirmedEntries: 1, operatingExpenses: 100, netProfit: 280,
  cogsBasis: { basis: 'ACTUAL_QUANTITY', cutover: null }, taxes: { purchaseTax: 18, inputTaxCreditEnabled: false },
};

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f?.mockReset === 'function' && f.mockReset());
  m.getSummary.mockResolvedValue(PNL);
  m.getFinancialSettings.mockResolvedValue({ inputTaxCreditEnabled: false });
});

describe('ProfitAndLoss', () => {
  it('shows wastage as its own line below gross profit, and the COGS basis', () => {
    render(<ProfitAndLoss d={PNL} />);
    const text = screen.getByLabelText('Profit and loss').textContent || '';
    expect(text.indexOf('Gross profit')).toBeLessThan(text.indexOf('Inventory loss: wastage'));
    expect(text.indexOf('Inventory loss: wastage')).toBeLessThan(text.indexOf('Net profit'));
    expect(text).toMatch(/1 entries without a confirmed cost/);
    expect(text).toMatch(/quantity actually deducted/);
    expect(text).toMatch(/not claimed/);
  });
  it('names the cut-over date when the full-recipe basis is configured', () => {
    render(<ProfitAndLoss d={{ ...PNL, cogsBasis: { basis: 'FULL_RECIPE_FROM_CUTOVER', cutover: '2026-12-01T00:00:00Z' } }} />);
    expect(screen.getByLabelText('Profit and loss').textContent).toMatch(/full recipe quantity from/);
  });
});

describe('InventoryValuation', () => {
  const base = { confirmedWac: { count: 2, value: 200 }, trustedPrice: { count: 1, value: 30 }, totalValue: 230 };
  it('separates confirmed, trusted and unconfirmed, and warns that the total is a lower bound', () => {
    render(<InventoryValuation d={{ ...base, valuationComplete: false, unconfirmed: { count: 1, items: [{ name: 'AmbiguousKg' }] } }} />);
    const el = screen.getByLabelText('Inventory valuation');
    expect(el).toHaveTextContent(/Confirmed weighted average cost \(2 materials\)/);
    expect(el).toHaveTextContent(/Trusted purchase price, not yet averaged \(1\)/);
    expect(screen.getByRole('alert')).toHaveTextContent(/lower bound/);
    expect(screen.getByRole('alert')).toHaveTextContent('AmbiguousKg');
  });
  it('shows no warning when everything is valued', () => {
    render(<InventoryValuation d={{ ...base, valuationComplete: true, unconfirmed: { count: 0, items: [] } }} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('StockCheck (reconciliation approval)', () => {
  const D = { mismatchCount: 1, missingOpeningCount: 0, mismatches: [{ _id: 'm1', name: 'Flour', baseUnit: 'g', currentQuantity: 130, ledgerSum: 100, difference: 30 }] };

  it('validateApproval', () => {
    expect(validateApproval('', 'because')).toHaveProperty('approved');
    expect(validateApproval('-1', 'because')).toHaveProperty('approved');
    expect(validateApproval('10', 'x')).toHaveProperty('reason');
    expect(validateApproval('0', 'counted')).toEqual({});
  });

  it('explains it is read-only and refuses to approve without a reason', async () => {
    const onApproved = vi.fn();
    render(<StockCheck d={D} onApproved={onApproved} />);
    expect(screen.getByText(/report is read-only/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /approve correction/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/reason is required/i);
    expect(m.approveStockCorrection).not.toHaveBeenCalled();
  });

  it('sends the reviewed numbers with one stable key, also after a failed attempt', async () => {
    m.approveStockCorrection.mockRejectedValueOnce({ response: { status: 409, data: { code: 'STALE_REVIEW', message: 'Stock or ledger changed since the report was reviewed.' } } }).mockResolvedValueOnce({});
    const onApproved = vi.fn();
    render(<StockCheck d={D} onApproved={onApproved} />);
    await userEvent.clear(screen.getByLabelText('Verified quantity for Flour'));
    await userEvent.type(screen.getByLabelText('Verified quantity for Flour'), '125');
    await userEvent.type(screen.getByLabelText('Reason for Flour'), 'Physical count');
    await userEvent.click(screen.getByRole('button', { name: /approve correction/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed since the report/i);
    await userEvent.click(screen.getByRole('button', { name: /approve correction/i }));
    await waitFor(() => expect(onApproved).toHaveBeenCalled());
    const [id, a] = m.approveStockCorrection.mock.calls[0];
    const [, b] = m.approveStockCorrection.mock.calls[1];
    expect(id).toBe('m1');
    expect(a).toMatchObject({ reviewedStock: 130, reviewedLedgerSum: 100, approvedQuantity: 125, reason: 'Physical count' });
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
  });

  it('says so when everything agrees', () => {
    render(<StockCheck d={{ ...D, mismatchCount: 0, mismatches: [] }} onApproved={vi.fn()} />);
    expect(screen.getByText(/stock and ledger agree/i)).toBeInTheDocument();
  });
});

describe('ReportsPage', () => {
  it('loads the P&L, switches tabs and shows errors with retry', async () => {
    render(<ReportsPage />);
    expect(await screen.findByLabelText('Profit and loss')).toBeInTheDocument();
    m.getReport.mockRejectedValueOnce({ response: { data: { message: 'Report failed' } } }).mockResolvedValueOnce({ wastageLoss: 5, wastageUnconfirmedEntries: 0, wastageByReason: [] });
    await userEvent.click(screen.getByRole('tab', { name: 'Wastage' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Report failed');
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Wastage loss')).toBeInTheDocument();
    expect(m.getReport).toHaveBeenCalledWith('wastage', 'month');
  });

  it('toggles the input tax credit setting', async () => {
    m.updateFinancialSettings.mockResolvedValue({ inputTaxCreditEnabled: true });
    render(<ReportsPage />);
    const box = await screen.findByLabelText(/claim input tax credit/i);
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(m.updateFinancialSettings).toHaveBeenCalledWith(true);
    expect(await screen.findByLabelText(/claim input tax credit/i)).toBeChecked();
  });
});
