export function currentLocalDateTime(): string {
  const now = new Date();
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  return `${date}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function localDateTimeToIso(value: string): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) {
    throw new Error('Informe uma data e hora válidas.');
  }
  return date.toISOString();
}

export function localDayToIso(value: string, endOfDay: boolean): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error('Informe uma data válida.');

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(
    year,
    month - 1,
    day,
    endOfDay ? 23 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 59 : 0,
    endOfDay ? 999 : 0,
  );

  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error('Informe uma data válida.');
  }

  return date.toISOString();
}

export function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

export function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function formatDateOnly(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

export function invoiceMonthForPurchase(date: string, closingDay: number, dueDay: number): string {
  const purchaseMonth = date.slice(0, 7);
  const day = Number(date.slice(8, 10));
  const closingMonth = day <= closingDay ? purchaseMonth : shiftMonth(purchaseMonth, 1);
  return dueDay > closingDay ? closingMonth : shiftMonth(closingMonth, 1);
}

export function shiftMonth(monthKey: string, amount: number): string {
  const [year, month] = parseMonthKey(monthKey);
  const shifted = new Date(year, month - 1 + amount, 1);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}`;
}

export function monthRange(monthKey: string): { from: string; to: string } {
  const [year, month] = parseMonthKey(monthKey);
  return {
    from: new Date(year, month - 1, 1).toISOString(),
    to: new Date(year, month, 1).toISOString(),
  };
}

export function formatMonth(monthKey: string): string {
  const [year, month] = parseMonthKey(monthKey);
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  );
}

function parseMonthKey(value: string): [number, number] {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match) throw new Error('Mês inválido.');
  return [Number(match[1]), Number(match[2])];
}

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

export function dateInputValue(value: string | null): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
