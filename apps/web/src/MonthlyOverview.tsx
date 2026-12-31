import { useEffect, useState } from 'react';
import { api, getErrorMessage } from './api';
import type { MonthlyExpenseSource, MonthlyReport } from './api';
import { currentMonthKey, formatDateOnly, formatMonth, monthRange, shiftMonth } from './dates';
import { decimalToCents, formatBRL } from './money';

const CIRCUMFERENCE = 2 * Math.PI * 72;
const SOURCE_COLORS = [
  '#438f95',
  '#d9916d',
  '#9179b8',
  '#d6b354',
  '#5d9d78',
  '#cf768a',
  '#6384bc',
  '#b58464',
  '#8d9c57',
  '#9f78a4',
];

function sourceDetail(source: MonthlyExpenseSource): string {
  if (source.kind === 'CARD') return 'Cartão de crédito';
  if (source.kind === 'BOLETO')
    return source.date ? `Boleto · vence ${formatDateOnly(source.date)}` : 'Boleto';
  if (source.kind === 'BILL')
    return source.date ? `Conta · vence ${formatDateOnly(source.date)}` : 'Conta';
  return source.date
    ? `Gasto direto · ${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(source.date))}`
    : 'Gasto direto';
}

export default function MonthlyOverview({
  revision,
  month,
  onMonthChange,
}: {
  revision: number;
  month: string;
  onMonthChange: (month: string) => void;
}) {
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const current = currentMonthKey();

  useEffect(() => {
    let cancelled = false;
    const range = monthRange(month);
    setLoading(true);
    setError(null);

    void api.monthlyReport(month, range.from, range.to).then(
      (result) => {
        if (!cancelled) {
          setReport(result);
          setLoading(false);
        }
      },
      (cause) => {
        if (!cancelled) {
          setReport(null);
          setError(getErrorMessage(cause));
          setLoading(false);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [month, retry, revision]);

  const income = report ? decimalToCents(report.income) : 0n;
  const expenses = report ? decimalToCents(report.expenses) : 0n;
  const remaining = report ? decimalToCents(report.remaining) : 0n;
  const positiveRemaining = remaining > 0n ? remaining : 0n;
  const chartTotal = expenses + positiveRemaining;
  const expenseParts = (report?.expenseSources ?? []).map((source, index) => ({
    ...source,
    value: decimalToCents(source.amount),
    color: SOURCE_COLORS[index] ?? `hsl(${Math.round((index * 137.508) % 360)} 55% 42%)`,
    detail: sourceDetail(source),
  }));
  const parts = [
    ...expenseParts,
    ...(positiveRemaining > 0n
      ? [
          {
            id: 'remaining',
            label: 'Sobra',
            amount: report?.remaining ?? '0.00',
            value: positiveRemaining,
            color: '#b7ddc5',
            detail: 'Disponível após os gastos',
          },
        ]
      : []),
  ];
  let usedLength = 0;
  const segments = parts.map((part) => {
    const length =
      chartTotal > 0n ? (Number((part.value * 100000n) / chartTotal) / 100000) * CIRCUMFERENCE : 0;
    const segment = { ...part, length, offset: -usedLength };
    usedLength += length;
    return segment;
  });
  const usageLabel =
    income === 0n
      ? expenses > 0n
        ? 'Sem entradas'
        : 'Sem dados'
      : expenses > income
        ? 'Acima de 100%'
        : `${Number((expenses * 100n) / income)}% usado`;

  return (
    <section className="month-panel" aria-labelledby="month-heading">
      <div className="month-header">
        <div>
          <span className="eyebrow">MÊS A MÊS</span>
          <h2 id="month-heading">Quanto entrou, saiu e sobrou</h2>
          <p>Cada fatura, boleto e gasto direto do período selecionado.</p>
        </div>
        <div className="month-controls" aria-label="Escolher mês">
          <button
            type="button"
            className="month-arrow"
            aria-label="Mês anterior"
            onClick={() => onMonthChange(shiftMonth(month, -1))}
          >
            ‹
          </button>
          <div className="month-picker">
            <strong>{formatMonth(month)}</strong>
            <input
              type="month"
              aria-label="Selecionar mês e ano"
              value={month}
              onChange={(event) => {
                if (event.target.value) onMonthChange(event.target.value);
              }}
            />
          </div>
          <button
            type="button"
            className="month-arrow"
            aria-label="Próximo mês"
            onClick={() => onMonthChange(shiftMonth(month, 1))}
          >
            ›
          </button>
          {month !== current && (
            <button type="button" className="month-current" onClick={() => onMonthChange(current)}>
              Mês atual
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="alert alert--error month-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => setRetry((value) => value + 1)}
          >
            Tentar novamente
          </button>
        </div>
      ) : (
        <div className="month-content">
          <div className="donut-area">
            <div className="donut-wrap">
              <svg
                className="donut"
                viewBox="0 0 180 180"
                role="img"
                aria-label={
                  report
                    ? expenseParts.length > 0
                      ? `Gastos individuais do mês: ${expenseParts.map((part) => `${part.label}: ${formatBRL(part.amount)}`).join('. ')}. Sobra prevista: ${formatBRL(report.remaining)}.`
                      : `Nenhum gasto neste mês. Entradas: ${formatBRL(report.income)}. Sobra prevista: ${formatBRL(report.remaining)}.`
                    : 'Gráfico mensal carregando'
                }
              >
                <circle className="donut-track" cx="90" cy="90" r="72" />
                {segments
                  .filter((segment) => segment.value > 0n)
                  .map((segment) => (
                    <circle
                      key={segment.id}
                      className="donut-segment"
                      cx="90"
                      cy="90"
                      stroke={segment.color}
                      r="72"
                      strokeDasharray={`${segment.length} ${CIRCUMFERENCE}`}
                      strokeDashoffset={segment.offset}
                    />
                  ))}
              </svg>
              <div className="donut-center">
                <strong>{loading ? '...' : usageLabel}</strong>
                <span>do mês</span>
              </div>
            </div>
            <div className="donut-legend">
              {loading ? (
                <p className="empty-note">Carregando fontes de gasto...</p>
              ) : parts.length === 0 ? (
                <p className="empty-note">Nenhum gasto ou entrada neste mês.</p>
              ) : (
                <ul className="expense-source-list">
                  {parts.map((part) => (
                    <li className="expense-source" key={part.id}>
                      <i
                        className="legend-dot"
                        style={{ backgroundColor: part.color }}
                        aria-hidden="true"
                      />
                      <div className="expense-source-main">
                        <span>{part.label}</span>
                        <small>{part.detail}</small>
                      </div>
                      <strong>{formatBRL(part.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="month-values" aria-live="polite">
            <div className="month-value">
              <span>Entradas</span>
              <strong>{loading || !report ? '—' : formatBRL(report.income)}</strong>
            </div>
            <div className="month-value">
              <span>Gastos e contas</span>
              <strong>{loading || !report ? '—' : formatBRL(report.expenses)}</strong>
            </div>
            <div
              className={`month-value month-value--remaining ${remaining < 0n ? 'month-value--negative' : ''}`}
            >
              <span>{remaining < 0n ? 'Falta prevista' : 'Sobra prevista'}</span>
              <strong>{loading || !report ? '—' : formatBRL(report.remaining)}</strong>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
