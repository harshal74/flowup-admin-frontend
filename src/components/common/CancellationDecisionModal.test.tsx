import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/procurementApi', async (orig) => {
  const actual = await orig<typeof import('../../services/procurementApi')>();
  return { ...actual, getCancellationDetail: vi.fn(), submitCancellationDecision: vi.fn() };
});
import * as api from '../../services/procurementApi';
import { CancellationDecisionModal, validateRestore } from './CancellationDecisionModal';

const m = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
const LINES = [
  { rawMaterialId: 'm1', materialName: 'Flour', baseUnit: 'g', orderItemIndex: 0, itemName: 'Pizza', maxRestorable: 100, unitCost: 2 },
  { rawMaterialId: 'm1', materialName: 'Flour', baseUnit: 'g', orderItemIndex: 1, itemName: 'Bread', maxRestorable: 50, unitCost: 2 },
];

beforeEach(() => {
  m.getCancellationDetail.mockReset(); m.submitCancellationDecision.mockReset();
  m.getCancellationDetail.mockResolvedValue({ decided: false, lines: LINES });
});

const setup = () => {
  const onDefer = vi.fn(); const onDecided = vi.fn();
  render(<CancellationDecisionModal orderId="o1" orderNumber="A-1" onDefer={onDefer} onDecided={onDecided} />);
  return { onDefer, onDecided };
};

describe('validateRestore', () => {
  it('limits a line to what was used and requires the untouched confirmation', () => {
    const rows = { 'm1|0': { quantity: '101', untouched: true }, 'm1|1': { quantity: '10', untouched: false } };
    const e = validateRestore(LINES, rows);
    expect(e['m1|0']).toMatch(/at most 100/i);
    expect(e['m1|1']).toMatch(/untouched/i);
    expect(validateRestore(LINES, { 'm1|0': { quantity: '60', untouched: true } })).toEqual({});
    expect(validateRestore(LINES, { 'm1|0': { quantity: '-3', untouched: true } })['m1|0']).toBeTruthy();
  });
});

describe('CancellationDecisionModal', () => {
  it('lists each order item × ingredient', async () => {
    setup();
    expect(await screen.findByText('Pizza')).toBeInTheDocument();
    expect(screen.getByText('Bread')).toBeInTheDocument();
    expect(screen.getByText(/final and can only be made once/i)).toBeInTheDocument();
  });

  it('"Decide later" closes without calling the decision API', async () => {
    const { onDefer, onDecided } = setup();
    await screen.findByText('Pizza');
    await userEvent.click(screen.getByRole('button', { name: /decide later/i }));
    expect(onDefer).toHaveBeenCalled();
    expect(onDecided).not.toHaveBeenCalled();
    expect(m.submitCancellationDecision).not.toHaveBeenCalled();
  });

  it('refuses an over-limit or unconfirmed restore and sends nothing', async () => {
    setup();
    await screen.findByText('Pizza');
    await userEvent.type(screen.getByLabelText('Restore Pizza Flour'), '120');
    await userEvent.click(screen.getByLabelText('Untouched Pizza Flour'));
    await userEvent.click(screen.getByRole('button', { name: /confirm final decision/i }));
    expect(await screen.findByText(/at most 100 g/i)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Restore Pizza Flour'));
    await userEvent.type(screen.getByLabelText('Restore Pizza Flour'), '50');
    await userEvent.click(screen.getByLabelText('Untouched Pizza Flour')); // un-confirm
    await userEvent.click(screen.getByRole('button', { name: /confirm final decision/i }));
    expect(await screen.findByText(/confirm the ingredient is untouched/i)).toBeInTheDocument();
    expect(m.submitCancellationDecision).not.toHaveBeenCalled();
  });

  it('submits only the restored lines with the confirmation and reuses the same key on retry', async () => {
    m.submitCancellationDecision.mockRejectedValueOnce({ response: { data: { message: 'Temporary failure' } } }).mockResolvedValueOnce({ success: true });
    const { onDecided } = setup();
    await screen.findByText('Pizza');
    await userEvent.type(screen.getByLabelText('Restore Pizza Flour'), '60');
    await userEvent.click(screen.getByLabelText('Untouched Pizza Flour'));
    await userEvent.click(screen.getByRole('button', { name: /confirm final decision/i }));
    await waitFor(() => expect(m.submitCancellationDecision).toHaveBeenCalledTimes(1));
    expect(onDecided).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /confirm final decision/i }));
    await waitFor(() => expect(onDecided).toHaveBeenCalled());

    const [, firstBody] = m.submitCancellationDecision.mock.calls[0];
    const [orderId, secondBody] = m.submitCancellationDecision.mock.calls[1];
    expect(orderId).toBe('o1');
    expect(secondBody.restore).toEqual([{ rawMaterialId: 'm1', orderItemIndex: 0, quantity: 60, untouchedConfirmed: true }]);
    expect(firstBody.idempotencyKey).toBe(secondBody.idempotencyKey);
  });

  it('treats an already-made decision as done', async () => {
    m.submitCancellationDecision.mockRejectedValue({ response: { status: 409, data: { code: 'DECISION_ALREADY_MADE', message: 'done' } } });
    const { onDecided } = setup();
    await screen.findByText('Pizza');
    await userEvent.click(screen.getByRole('button', { name: /confirm final decision/i })); // restore nothing
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
  });

  it('shows an error with retry when the ingredients cannot be loaded', async () => {
    m.getCancellationDetail.mockReset();
    m.getCancellationDetail.mockRejectedValueOnce({ response: { data: { message: 'Not available' } } }).mockResolvedValueOnce({ decided: false, lines: LINES });
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('Not available');
    expect(screen.getByRole('button', { name: /confirm final decision/i })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Pizza')).toBeInTheDocument();
  });
});
