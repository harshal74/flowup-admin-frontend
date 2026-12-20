import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// The real OrdersPage + the real decision modal + the real service module; only the
// HTTP transport and the socket are replaced. Verifies the cancellation → modal flow.
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('../lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../lib/socket', () => ({ default: { on: vi.fn(), off: vi.fn(), connected: false } }));
import API from '../lib/api';
import { OrdersPage } from '../pages/OrdersPage';

const http = API as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn> };
const ORDER = {
  _id: 'o1', orderNumber: 'A-101', status: 'PREPARING', orderType: 'DINE_IN', tableNumber: 4, totalAmount: 250,
  subtotalAmount: 250, taxAmount: 0, discountAmount: 0, deliveryCharge: 0, paymentStatus: 'UNPAID', paymentMethod: 'CASH',
  createdAt: new Date().toISOString(), customerId: { name: 'Asha' }, items: [{ name: 'Pizza', quantity: 1, price: 250, subtotal: 250 }],
};
const LINES = [{ rawMaterialId: 'm1', materialName: 'Flour', baseUnit: 'g', orderItemIndex: 0, itemName: 'Pizza', maxRestorable: 100, unitCost: 2 }];

beforeEach(() => {
  http.get.mockReset(); http.post.mockReset(); http.patch.mockReset();
  http.get.mockImplementation(async (url: string) => {
    if (url === '/orders') return { data: { data: [ORDER] } };
    if (url === '/cancellation-decisions/o1') return { data: { data: { decided: false, lines: LINES } } };
    throw new Error(`unexpected GET ${url}`);
  });
});

async function openAndCancel() {
  render(<OrdersPage />);
  await userEvent.click(await screen.findByText('#A-101'));
  const select = await screen.findByDisplayValue('Preparing');
  await userEvent.selectOptions(select, 'CANCELLED');
}

describe('OrdersPage cancellation after preparation', () => {
  it('opens the restoration modal when the server says a decision is pending, and "Decide later" leaves nothing decided', async () => {
    http.patch.mockResolvedValue({ data: { success: true, data: { ...ORDER, status: 'CANCELLED' }, restorationDecisionPending: true } });
    await openAndCancel();
    const dialog = await screen.findByRole('dialog', { name: /stock restoration decision/i });
    expect(http.patch).toHaveBeenCalledWith('/orders/o1/status', { status: 'CANCELLED' });
    expect(await within(dialog).findByText('Pizza')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /decide later/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(http.post).not.toHaveBeenCalled();                       // nothing was decided
  });

  it('submits one final decision with the untouched confirmation', async () => {
    http.patch.mockResolvedValue({ data: { success: true, data: { ...ORDER, status: 'CANCELLED' }, restorationDecisionPending: true } });
    http.post.mockResolvedValue({ data: { success: true } });
    await openAndCancel();
    const dialog = await screen.findByRole('dialog', { name: /stock restoration decision/i });
    await userEvent.type(await within(dialog).findByLabelText('Restore Pizza Flour'), '60');
    await userEvent.click(within(dialog).getByLabelText('Untouched Pizza Flour'));
    await userEvent.click(within(dialog).getByRole('button', { name: /confirm final decision/i }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    const [url, body] = http.post.mock.calls[0];
    expect(url).toBe('/cancellation-decisions/o1/decision');
    expect(body.restore).toEqual([{ rawMaterialId: 'm1', orderItemIndex: 0, quantity: 60, untouchedConfirmed: true }]);
    expect(body.idempotencyKey).toMatch(/^cancel-/);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('does not open the modal for an ordinary status change', async () => {
    http.patch.mockResolvedValue({ data: { success: true, data: { ...ORDER, status: 'READY' } } });
    render(<OrdersPage />);
    await userEvent.click(await screen.findByText('#A-101'));
    await userEvent.selectOptions(await screen.findByDisplayValue('Preparing'), 'READY');
    await waitFor(() => expect(http.patch).toHaveBeenCalled());
    expect(screen.queryByRole('dialog', { name: /stock restoration decision/i })).toBeNull();
  });
});
