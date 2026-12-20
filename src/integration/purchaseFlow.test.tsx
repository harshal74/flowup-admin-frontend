import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Integration: the real page + the real service module, with only the HTTP
// transport (the shared axios instance) replaced. Verifies what goes over the wire.
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
import API from '../lib/api';
import { PurchasesPage } from '../pages/PurchasesPage';

const http = API as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };

beforeEach(() => {
  http.get.mockReset(); http.post.mockReset();
  http.get.mockImplementation(async (url: string) => {
    if (url === '/purchases') return { data: { data: [], total: 0, pageOutstandingAmount: 0 } };
    if (url === '/suppliers') return { data: { data: [{ _id: 's1', name: 'Fresh Farms', isActive: true }] } };
    if (url === '/inventory') return { data: { data: [{ _id: 'm1', name: 'Flour', unit: 'kg', baseUnit: 'g', currentQuantity: 0 }] } };
    throw new Error(`unexpected GET ${url}`);
  });
});

describe('purchase flow (page + service + HTTP contract)', () => {
  it('posts the purchase to /purchases with a required key, converted units left to the server, and retries safely', async () => {
    http.post
      .mockRejectedValueOnce({ response: { status: 503, data: { message: 'Database busy' } } })
      .mockResolvedValueOnce({ data: { success: true, data: { _id: 'p1' }, duplicate: true } });
    render(<PurchasesPage />);
    await screen.findByText(/no purchases yet/i);
    await userEvent.click(screen.getByRole('button', { name: /new purchase/i }));
    const form = await screen.findByRole('form', { name: /purchase form/i });

    await userEvent.selectOptions(await within(form).findByLabelText('Supplier'), 's1');
    await userEvent.selectOptions(within(form).getByLabelText('Material 1'), 'm1');
    await userEvent.type(within(form).getByLabelText('Quantity 1'), '2');
    await userEvent.selectOptions(within(form).getByLabelText('Unit 1'), 'kg');
    await userEvent.type(within(form).getByLabelText('Unit price 1'), '4000');
    await userEvent.type(within(form).getByLabelText(/gst/i), '18');
    await userEvent.type(within(form).getByLabelText(/paid now/i), '500');

    await userEvent.click(within(form).getByRole('button', { name: /record purchase/i }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
    await userEvent.click(within(form).getByRole('button', { name: /record purchase/i }));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));

    const [url1, body1] = http.post.mock.calls[0];
    const [url2, body2] = http.post.mock.calls[1];
    expect(url1).toBe('/purchases');
    expect(url2).toBe('/purchases');
    expect(body1).toEqual(body2);                       // identical retry, same idempotency key
    expect(body1).toMatchObject({
      supplierId: 's1', taxAmount: 18, paidAmount: 500, paymentMethod: 'CASH',
      items: [{ rawMaterialId: 'm1', quantity: 2, unit: 'kg', unitPrice: 4000 }],
    });
    expect(body1.idempotencyKey).toMatch(/^purchase-/);
    expect(body1.supplierName).toBeUndefined();         // a managed supplier never sends a free-text name
    // After success the list is reloaded.
    await waitFor(() => expect(http.get.mock.calls.filter((c) => c[0] === '/purchases').length).toBeGreaterThanOrEqual(2));
  });
});
