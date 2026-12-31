import { normalizeMoneyInput } from './money';
import { todayDateOnly } from './dates';

export interface ReceiptReading {
  amount: string | null;
  date: string | null;
  description: string;
  amountConfidence: 'total' | 'suggested' | 'missing';
  text: string;
}

const amountPattern = /(?:R\$\s*)?((?:\d{1,3}(?:[.\s]\d{3})+|\d+)[,.]\d{2})(?!\d)/gi;
const datePattern = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g;

export async function recognizeReceipt(
  file: File,
  onProgress: (progress: number) => void,
): Promise<ReceiptReading> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('por', 1, {
    logger: (message) => onProgress(Math.round(message.progress * 100)),
  });

  try {
    const result = await worker.recognize(file);
    return extractReceiptFields(result.data.text);
  } finally {
    await worker.terminate();
  }
}

export function extractReceiptFields(text: string): ReceiptReading {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const candidates: { amount: string; score: number; index: number }[] = [];

  for (const [index, line] of lines.entries()) {
    const label = normalizeLabel(line);
    if (
      /\b(SUBTOTAL|SUB TOTAL|DESCONTO|TROCO|TRIBUTOS|IMPOSTOS|CNPJ|CPF|TOTAL DE ITENS|QTDE|QUANTIDADE)\b/.test(
        label,
      )
    )
      continue;

    let score = 0;
    if (/\b(TOTAL A PAGAR|VALOR TOTAL|TOTAL DA COMPRA|TOTAL GERAL|VALOR A PAGAR)\b/.test(label))
      score = 100;
    else if (/\bTOTAL\b/.test(label)) score = 90;
    else if (/\b(VALOR PAGO|PAGO)\b/.test(label)) score = 75;
    else if (/R\$/.test(line)) score = 30;

    const values = amountsIn(line);
    const nextLine = lines[index + 1];
    if (values.length === 0 && score >= 75 && nextLine) {
      const next = amountsIn(nextLine);
      if (next.length === 1) candidates.push({ amount: next[0] ?? '', score: score - 5, index });
    }
    for (const amount of values) candidates.push({ amount, score, index });
  }

  candidates.sort((a, b) => b.score - a.score || b.index - a.index);
  const best = candidates[0];

  const dates: { date: string; score: number; index: number }[] = [];
  const today = todayDateOnly();
  for (const [index, line] of lines.entries()) {
    const label = normalizeLabel(line);
    for (const match of line.matchAll(datePattern)) {
      const day = Number(match[1]);
      const month = Number(match[2]);
      const year = Number(match[3]);
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const parsed = new Date(`${date}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) continue;
      if (date > today) continue;
      dates.push({ date, score: /\b(DATA|EMISSAO|COMPRA)\b/.test(label) ? 10 : 0, index });
    }
  }
  dates.sort((a, b) => b.score - a.score || a.index - b.index);

  const merchant = lines
    .slice(0, 8)
    .find(
      (line) =>
        /[A-Za-zÀ-ÿ]{3,}/.test(line) &&
        !/\b(DANFE|DOCUMENTO|FISCAL|CUPOM|EXTRATO|CNPJ|CPF|ENDERECO|DATA|HORA|ITEM|CONSUMIDOR|SEFAZ|NFC|SAT)\b/.test(
          normalizeLabel(line),
        ) &&
        !/\bTOTAL\b/.test(normalizeLabel(line)),
    );

  return {
    amount: best?.amount ?? null,
    date: dates[0]?.date ?? null,
    description: merchant ? `Compra em ${merchant}`.slice(0, 200) : 'Compra da notinha',
    amountConfidence: !best ? 'missing' : best.score >= 75 ? 'total' : 'suggested',
    text,
  };
}

function amountsIn(line: string): string[] {
  const amounts: string[] = [];
  for (const match of line.matchAll(amountPattern)) {
    const raw = match[1]?.replace(/\s/g, '') ?? '';
    const decimal = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    try {
      amounts.push(normalizeMoneyInput(decimal, { allowZero: false }));
    } catch {
      // OCR can contain unrelated numbers. Keep scanning the line.
    }
  }
  return amounts;
}

function normalizeLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}
