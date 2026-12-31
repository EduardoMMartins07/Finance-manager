import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';

export const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
export const datePattern = /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/;
export const positiveDecimalPattern = /^(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/;

export function parseDateOnly(value: string): Date {
  if (!datePattern.test(value)) throw new Error('INVALID_DATE');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('INVALID_DATE');
  }
  return date;
}

export function shiftMonth(month: string, offset: number): string {
  if (!monthPattern.test(month)) throw new Error('INVALID_MONTH');
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (monthNumber ?? 1) - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthDateRange(month: string): { from: Date; to: Date } {
  if (!monthPattern.test(month)) throw new Error('INVALID_MONTH');
  return {
    from: parseDateOnly(`${month}-01`),
    to: parseDateOnly(`${shiftMonth(month, 1)}-01`),
  };
}

export function invoiceMonthForPurchase(date: string, closingDay: number, dueDay: number): string {
  const purchasedAt = parseDateOnly(date);
  const purchaseMonth = date.slice(0, 7);
  const closingMonth =
    purchasedAt.getUTCDate() <= closingDay ? purchaseMonth : shiftMonth(purchaseMonth, 1);
  return dueDay > closingDay ? closingMonth : shiftMonth(closingMonth, 1);
}

export function dueDateForInvoice(month: string, dueDay: number): string {
  const { to } = monthDateRange(month);
  const lastDay = new Date(to.getTime() - 86_400_000).getUTCDate();
  return `${month}-${String(Math.min(dueDay, lastDay)).padStart(2, '0')}`;
}

export function decimalToCents(value: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new Error('INVALID_AMOUNT');
  const cents = BigInt(match[2] ?? '0') * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  return match[1] === '-' ? -cents : cents;
}

export function centsToDecimal(value: bigint): Prisma.Decimal {
  const absolute = value < 0n ? -value : value;
  return new Prisma.Decimal(
    `${value < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`,
  );
}

export function splitInstallments(total: string, count: number): Prisma.Decimal[] {
  const cents = decimalToCents(total);
  if (cents < BigInt(count)) throw new Error('AMOUNT_TOO_SMALL_FOR_INSTALLMENTS');
  const base = cents / BigInt(count);
  const remainder = cents % BigInt(count);
  return Array.from({ length: count }, (_, index) =>
    centsToDecimal(base + (BigInt(index) < remainder ? 1n : 0n)),
  );
}

export function importFingerprint(
  cardId: string,
  invoiceMonth: string,
  description: string,
  amount: string,
  installmentNumber: number,
  installmentCount: number,
): string {
  const originMonth = shiftMonth(invoiceMonth, 1 - installmentNumber);
  const normalizedDescription = description
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return createHash('sha256')
    .update([cardId, originMonth, normalizedDescription, amount, installmentCount].join('|'))
    .digest('hex');
}
