import type { Sale, StoreVoucher, VoucherKind } from '../types';
import { voucherDocumentId } from './voucherCodes';
export type Redemption = NonNullable<Sale['voucherRedemptions']>[number];
export const saleVouchers = (sale: Sale): Redemption[] => Array.isArray(sale.voucherRedemptions) ? sale.voucherRedemptions : sale.voucherRedemption ? [sale.voucherRedemption] : [];
export const voucherKind = (v: Redemption): VoucherKind => v.kind || (/^(INV-)?NC-/i.test(v.code) ? 'credit_note' : 'gift_card');
export const voucherLabel = (v: Redemption) => voucherKind(v) === 'credit_note' ? 'Nota de Crédito' : 'Gift Card';
export const voucherTotal = (sale: Sale) => saleVouchers(sale).reduce((sum, v) => sum + Number(v.amount || 0), 0);
export const allocateVouchers = (total: number, vouchers: StoreVoucher[], limits: Record<string, string> = {}): Redemption[] => {
  let remaining = Math.max(0, Math.round(total * 100));
  return vouchers.flatMap(v => {
    const limit = limits[v.code];
    const requested = limit === undefined || limit === '' ? Number(v.balance) : Number(limit);
    const cents = Math.min(remaining, Math.max(0, Math.round(Number(v.balance) * 100)), Math.max(0, Math.round(requested * 100)));
    if (!Number.isFinite(cents) || cents <= 0) return [];
    remaining -= cents;
    return [{code: v.code, amount: cents / 100, kind: v.kind}];
  });
};
export const validateRedemptions = (sale: Sale): Redemption[] => {
  const seen = new Set<string>();
  return saleVouchers(sale).map(v => {
    const id = voucherDocumentId(v.code);
    const amount = Math.round(Number(v.amount) * 100) / 100;
    if (!id || seen.has(id) || !Number.isFinite(amount) || amount <= 0) throw new Error('Vale inválido o repetido.');
    seen.add(id);
    return {...v, code: String(v.code).trim(), amount};
  });
};
// Stored settlementTotal is the remainder after vouchers, not the original merchandise total.
export const voucherCheckoutTotal = (sale: Sale) => Number(sale.total || 0) - Number(sale.returnCreditTotal || 0);
