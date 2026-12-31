const DECIMAL_PATTERN = /^(-?)(0|[1-9]\d*)(?:\.(\d{1,2}))?$/;
const INPUT_PATTERN = /^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/;

export function decimalToCents(value: string): bigint {
  const match = DECIMAL_PATTERN.exec(value);
  if (!match) throw new Error('Valor monetário inválido recebido da API.');

  const whole = match[2] ?? '0';
  const fraction = (match[3] ?? '').padEnd(2, '0');
  const cents = BigInt(whole) * 100n + BigInt(fraction);
  return match[1] === '-' ? -cents : cents;
}

export function formatCentsBRL(cents: bigint): string {
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}R$ ${whole},${fraction}`;
}

export function formatBRL(value: string): string {
  return formatCentsBRL(decimalToCents(value));
}

export function normalizeMoneyInput(
  raw: string,
  {
    allowNegative = false,
    allowZero = true,
  }: { allowNegative?: boolean; allowZero?: boolean } = {},
): string {
  const normalized = raw.trim().replace(',', '.');

  if (!INPUT_PATTERN.test(normalized) || (!allowNegative && normalized.startsWith('-'))) {
    throw new Error('Informe um valor válido com até 2 casas decimais, sem separador de milhar.');
  }

  const cents = decimalToCents(normalized);
  if (!allowZero && cents === 0n) {
    throw new Error('Informe um valor maior que zero.');
  }

  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
}
