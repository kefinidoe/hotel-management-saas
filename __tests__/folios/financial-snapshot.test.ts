import { describe, expect, it } from "vitest";
import { folioFinancialFingerprint } from "@/lib/folio-financial-snapshot";

const charge = { id: 'charge', type: 'ROOM_CHARGE', description: 'Room', quantity: 1, unitPrice: '100', taxRate: '0', total: '100.00' };
const payment = { id: 'payment', amount: '25.00', status: 'COMPLETED', reversalOfId: null, reference: null, paymentMethodId: 'cash' };
const folio = { id: 'folio', isClosed: false, items: [charge], payments: [payment] };

describe('financial transaction-set fingerprint', () => {
  it('is canonical across ordering and equivalent decimal representations', () => {
    const a = { ...folio, items: [charge, { ...charge, id: 'charge2', total: '1' }] };
    const b = { ...a, items: [...a.items].reverse().map(item => ({ ...item, total: Number(item.total) })) };
    expect(folioFinancialFingerprint(a)).toBe(folioFinancialFingerprint(b));
  });
  it('documents that a mutate-then-restore sequence recreates the same fingerprint', () => {
    const acknowledged = folioFinancialFingerprint(folio);
    const intervening = { ...folio, payments: [{ ...payment, amount: '30.00' }] };
    expect(folioFinancialFingerprint(intervening)).not.toBe(acknowledged);
    const restored = { ...folio, payments: [{ ...payment, amount: '25.00' }] };
    expect(folioFinancialFingerprint(restored)).toBe(acknowledged);
    // This deliberately documents the gap; the fingerprint is not a ledger revision.
  });
  it('changes for identity, status, charge edits, pending payments and reversals even with equal net balance', () => {
    const original = folioFinancialFingerprint(folio);
    const variations = [
      { ...folio, isClosed: true },
      { ...folio, id: 'another' },
      { ...folio, items: [{ ...charge, description: 'Changed' }] },
      { ...folio, payments: [{ ...payment, status: 'FAILED' }] },
      { ...folio, payments: [...folio.payments, { ...payment, id: 'pending', status: 'PENDING' }] },
      { ...folio, payments: [...folio.payments, { ...payment, id: 'reversal', amount: '-25', reversalOfId: 'payment' }] },
      { ...folio, items: [...folio.items, { ...charge, id: 'extra', total: '10' }], payments: [...folio.payments, { ...payment, id: 'extra-payment', amount: '10' }] },
    ];
    for (const variation of variations) expect(folioFinancialFingerprint(variation)).not.toBe(original);
  });
});
