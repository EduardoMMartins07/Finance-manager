import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { decimalToCents } from './money';

GlobalWorkerOptions.workerSrc = workerUrl;

export interface InvoicePdfRow {
  id: string;
  description: string;
  amount: string;
  purchasedAt: string;
  installmentNumber: number;
  installmentCount: number;
}

export interface InvoicePdfPreview {
  provider: string;
  suggestedMonth: string;
  declaredTotal: string | null;
  parsedTotal: string;
  rows: InvoicePdfRow[];
  warnings: string[];
}

interface PositionedText {
  text: string;
  x: number;
  y: number;
}

const monthNumbers: Record<string, number> = {
  JAN: 1,
  FEV: 2,
  MAR: 3,
  ABR: 4,
  MAI: 5,
  JUN: 6,
  JUL: 7,
  AGO: 8,
  SET: 9,
  OUT: 10,
  NOV: 11,
  DEZ: 12,
};
const dateOnStatement = /^(\d{2})\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)$/i;
const amountOnStatement = /^-?\s*R\$\s*[\d.]+,\d{2}$/;

export async function parseInvoicePdf(file: File): Promise<InvoicePdfPreview> {
  if (!file.name.toLowerCase().endsWith('.pdf')) throw new Error('Selecione um arquivo PDF.');
  if (file.size > 15 * 1024 * 1024) throw new Error('O PDF deve ter no máximo 15 MB.');

  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = getDocument({ data: bytes });
  let document;
  try {
    document = await loadingTask.promise;
  } catch {
    throw new Error('Não foi possível ler o PDF. Confira se ele não está protegido por senha.');
  }

  try {
    const pages: PositionedText[][] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(
        content.items
          .filter(
            (item): item is typeof item & { str: string; transform: number[] } =>
              'str' in item && !!item.str.trim(),
          )
          .map((item) => ({
            text: item.str.trim(),
            x: item.transform[4] ?? 0,
            y: item.transform[5] ?? 0,
          })),
      );
    }

    const allText = pages
      .flat()
      .map((item) => item.text)
      .join(' ');
    if (!allText.trim())
      throw new Error(
        'Este PDF não contém texto selecionável. Envie uma versão digital da fatura.',
      );
    if (!/SICOOB/i.test(allText))
      throw new Error('Este formato de fatura ainda não é reconhecido. Use uma fatura do Sicoob.');

    const firstPage = pages[0] ?? [];
    const dueLabel = firstPage.find((item) => /VENCIMENTO/i.test(item.text));
    const dueValue = dueLabel
      ? firstPage.find(
          (item) =>
            Math.abs(item.y - dueLabel.y) < 2 &&
            item.x > dueLabel.x &&
            /^\d{1,2}\s+[A-Z]{3}\s+\d{4}$/.test(item.text),
        )
      : null;
    if (!dueValue)
      throw new Error('Não foi possível identificar o mês de vencimento desta fatura.');
    const dueParts = /^(\d{1,2})\s+([A-Z]{3})\s+(\d{4})$/.exec(dueValue.text);
    const dueMonth = dueParts ? monthNumbers[dueParts[2] ?? ''] : undefined;
    if (!dueParts || !dueMonth) throw new Error('Mês de vencimento inválido no PDF.');
    const invoiceYear = Number(dueParts[3]);
    const suggestedMonth = `${invoiceYear}-${String(dueMonth).padStart(2, '0')}`;

    const totalLabel = firstPage.find((item) => /no valor total de/i.test(item.text));
    const declaredAmount = totalLabel
      ? firstPage.find(
          (item) =>
            Math.abs(item.y - totalLabel.y) < 2 &&
            item.x > totalLabel.x &&
            amountOnStatement.test(item.text),
        )
      : null;
    const declaredTotal = declaredAmount ? parseAmount(declaredAmount.text) : null;

    const rows: InvoicePdfRow[] = [];
    for (const [pageIndex, items] of pages.entries()) {
      const headers = items.filter((item) => item.text === 'DATA');
      for (const header of headers) {
        const sideStart = header.x;
        const sideEnd = sideStart + 275;
        const dates = items.filter(
          (item) =>
            Math.abs(item.x - sideStart) < 10 &&
            item.y < header.y &&
            item.y > 330 &&
            dateOnStatement.test(item.text),
        );
        for (const dateItem of dates) {
          const amountItem = items.find(
            (item) =>
              item.x > sideStart + 195 &&
              item.x < sideEnd &&
              Math.abs(item.y - dateItem.y) < 3 &&
              amountOnStatement.test(item.text),
          );
          if (!amountItem || amountItem.text.trim().startsWith('-')) continue;
          const amount = parseAmount(amountItem.text);
          const descriptionParts = items
            .filter(
              (item) =>
                item.x > sideStart + 34 &&
                item.x < sideStart + 143 &&
                Math.abs(item.y - dateItem.y) <= 8 &&
                item.text !== dateItem.text &&
                !amountOnStatement.test(item.text),
            )
            .sort((a, b) => b.y - a.y || a.x - b.x);
          const installmentText = descriptionParts.find((item) =>
            /^\d{1,2}\/\d{1,2}$/.test(item.text),
          )?.text;
          const installmentMatch = installmentText
            ? /^(\d{1,2})\/(\d{1,2})$/.exec(installmentText)
            : null;
          const installmentNumber = installmentMatch ? Number(installmentMatch[1]) : 1;
          const installmentCount = installmentMatch ? Number(installmentMatch[2]) : 1;
          const description = descriptionParts
            .filter((item) => item.text !== installmentText)
            .map((item) => item.text)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (!description || installmentNumber > installmentCount) continue;
          const purchasedAt = parseStatementDate(dateItem.text, invoiceYear, dueMonth);
          if (!purchasedAt) continue;
          rows.push({
            id: `${pageIndex + 1}-${Math.round(dateItem.x)}-${Math.round(dateItem.y)}`,
            description,
            amount,
            purchasedAt,
            installmentNumber,
            installmentCount,
          });
        }
      }

      const hasCardSection = items.some((item) => /LANÇAMENTOS - SICOOB/i.test(item.text));
      if (hasCardSection) {
        const leftHeader = headers.find((item) => item.x < 100);
        if (leftHeader) {
          const movementDates = items.filter(
            (item) =>
              Math.abs(item.x - leftHeader.x) < 10 &&
              item.y > leftHeader.y &&
              item.y < leftHeader.y + 70 &&
              dateOnStatement.test(item.text),
          );
          for (const dateItem of movementDates) {
            const amountItem = items.find(
              (item) =>
                item.x > leftHeader.x + 190 &&
                item.x < leftHeader.x + 275 &&
                Math.abs(item.y - dateItem.y) < 3 &&
                amountOnStatement.test(item.text),
            );
            if (!amountItem || amountItem.text.trim().startsWith('-')) continue;
            const description = items
              .filter(
                (item) =>
                  item.x > leftHeader.x + 35 &&
                  item.x < leftHeader.x + 185 &&
                  Math.abs(item.y - dateItem.y) < 8,
              )
              .sort((a, b) => b.y - a.y)
              .map((item) => item.text)
              .join(' ')
              .trim();
            if (!description || /SALDO ANTERIOR|PAGAMENTO/i.test(description)) continue;
            const purchasedAt = parseStatementDate(dateItem.text, invoiceYear, dueMonth);
            if (!purchasedAt) continue;
            rows.push({
              id: `${pageIndex + 1}-fee-${Math.round(dateItem.y)}`,
              description,
              amount: parseAmount(amountItem.text),
              purchasedAt,
              installmentNumber: 1,
              installmentCount: 1,
            });
          }
        }
      }
    }

    if (rows.length === 0) throw new Error('Não foi possível encontrar compras na fatura.');
    const parsedCents = rows.reduce((sum, row) => sum + decimalToCents(row.amount), 0n);
    const parsedTotal = centsToString(parsedCents);
    const warnings: string[] = [];
    if (declaredTotal && decimalToCents(declaredTotal) !== parsedCents) {
      warnings.push(
        'A soma das linhas encontradas difere do total da fatura. Revise a prévia antes de importar.',
      );
    }
    return { provider: 'Sicoob', suggestedMonth, declaredTotal, parsedTotal, rows, warnings };
  } finally {
    await loadingTask.destroy();
  }
}

function parseAmount(value: string): string {
  return value.replace(/[^\d,]/g, '').replace(',', '.');
}

function centsToString(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

function parseStatementDate(
  value: string,
  invoiceYear: number,
  invoiceMonth: number,
): string | null {
  const match = dateOnStatement.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = monthNumbers[match[2]?.toUpperCase() ?? ''];
  if (!month) return null;
  const year = month > invoiceMonth ? invoiceYear - 1 : invoiceYear;
  const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? date
    : null;
}
