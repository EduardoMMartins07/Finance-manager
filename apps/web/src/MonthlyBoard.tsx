import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, getErrorMessage } from './api';
import ExpenseDialog from './ExpenseDialog';
import IncomeDialog from './IncomeDialog';
import type { Account, MonthlyReport, SimulatedExpense } from './api';
import { currentMonthKey, formatDateOnly, formatMonth, monthRange, shiftMonth } from './dates';
import { decimalToCents, formatBRL, formatCentsBRL, normalizeMoneyInput } from './money';
import './MonthlyBoard.css';

const COLORS = ['#248a79', '#e0a069', '#7887be', '#ae83a6', '#b99a56', '#71a37a'];
const CIRCUMFERENCE = 2 * Math.PI * 72;

interface Props {
  accounts: Account[];
  onFinancialChange: () => Promise<void>;
  onExpenseCreated: (date: string) => Promise<void>;
  revision: number;
  month: string;
  onMonthChange: (month: string) => void;
  savedAmount: string | null;
  accountTotal: string | null;
  savingsEditor: ReactNode;
  quickEntry: ReactNode;
}

function sumCents(values: { amount: string }[]): bigint {
  return values.reduce((sum, value) => sum + decimalToCents(value.amount), 0n);
}

function MonthChart({
  report,
  month,
  showRecent = false,
}: {
  report: MonthlyReport;
  month: string;
  showRecent?: boolean;
}) {
  const remaining = decimalToCents(report.remaining);
  const expenseParts = report?.expenseSources ?? [];
  const positiveRemaining = remaining > 0n ? remaining : 0n;
  const chartTotal = report ? decimalToCents(report.expenses) + positiveRemaining : 0n;
  let usedLength = 0;
  const chartSegments = [
    ...expenseParts.map((part, index) => ({
      id: part.id,
      label: part.label,
      amount: part.amount,
      value: decimalToCents(part.amount),
      color: COLORS[index % COLORS.length] ?? '#248a79',
    })),
    ...(positiveRemaining > 0n
      ? [
          {
            id: 'remaining',
            label: 'Sobra',
            amount: report?.remaining ?? '0.00',
            value: positiveRemaining,
            color: '#bbdfc9',
          },
        ]
      : []),
  ].map((part) => {
    const length =
      chartTotal > 0n ? (Number((part.value * 100000n) / chartTotal) / 100000) * CIRCUMFERENCE : 0;
    const segment = { ...part, length, offset: -usedLength };
    usedLength += length;
    return segment;
  });

  return (
    <div className="donut-area">
      <div className="donut-wrap">
        <svg
          className="donut"
          viewBox="0 0 180 180"
          role="img"
          aria-label={`Distribuição dos gastos de ${formatMonth(month)}`}
        >
          <circle className="donut-track" cx="90" cy="90" r="72" />
          {chartSegments
            .filter((item) => item.value > 0n)
            .map((item) => (
              <circle
                key={item.id}
                className="donut-segment"
                cx="90"
                cy="90"
                r="72"
                stroke={item.color}
                strokeDasharray={`${item.length} ${CIRCUMFERENCE}`}
                strokeDashoffset={item.offset}
              />
            ))}
        </svg>
        <div className="donut-center">
          <strong>{formatBRL(report.expenses)}</strong>
          <span>em gastos</span>
        </div>
      </div>
      <ul className="donut-legend">
        {chartTotal === 0n && (
          <li>
            <span>Nenhum valor registrado neste mês.</span>
          </li>
        )}
        {chartSegments.map((item) => (
          <li key={item.id}>
            <i className="legend-dot" style={{ backgroundColor: item.color }} aria-hidden="true" />
            <span>{item.label}</span>
            <strong>{formatBRL(item.amount)}</strong>
          </li>
        ))}
      </ul>
      {showRecent && (
        <section className="sheet-board__recent" aria-labelledby="recent-expenses-heading">
          <div className="sheet-board__recent-heading">
            <h4 id="recent-expenses-heading">Últimos gastos</h4>
            <span>Mais recentes do mês</span>
          </div>
          {report.recentExpenses.length === 0 ? (
            <p className="sheet-board__empty">Nenhum gasto registrado neste mês.</p>
          ) : (
            <ul className="sheet-board__recent-list">
              {report.recentExpenses.map((expense) => (
                <li className="sheet-board__recent-item" key={expense.id}>
                  <strong className="sheet-board__recent-value">{formatBRL(expense.amount)}</strong>
                  <span className="sheet-board__recent-description">{expense.label}</span>
                  <div className="sheet-board__recent-meta">
                    <span
                      className={`sheet-board__payment sheet-board__payment--${expense.kind.toLowerCase()}`}
                    >
                      {expense.kind === 'CARD'
                        ? 'Cartão'
                        : expense.kind === 'BOLETO'
                          ? 'Boleto'
                          : expense.kind === 'DIRECT'
                            ? 'Pix / conta'
                            : 'Conta'}
                    </span>
                    <span>
                      {expense.dateLabel !== 'Data' && `${expense.dateLabel}: `}
                      <time dateTime={expense.date}>
                        {expense.date.length === 10
                          ? formatDateOnly(expense.date)
                          : new Intl.DateTimeFormat('pt-BR').format(new Date(expense.date))}
                      </time>
                    </span>
                  </div>
                  {expense.detail && <small>{expense.detail}</small>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function MonthPreview({
  month,
  title,
  revision,
  onSelect,
}: {
  month: string;
  title: string;
  revision: number;
  onSelect: () => void;
}) {
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setReport(null);
    setError(null);
    const range = monthRange(month);
    void api.monthlyReport(month, range.from, range.to).then(
      (result) => {
        if (!cancelled) setReport(result);
      },
      (cause) => {
        if (!cancelled) setError(getErrorMessage(cause));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [month, revision, retry]);

  return (
    <section
      className="sheet-board__chart sheet-board__chart--preview"
      aria-label={`${title}: ${formatMonth(month)}`}
    >
      <div className="sheet-board__section-head">
        <div>
          <span className="sheet-board__eyebrow">{title}</span>
          <h3>{formatMonth(month)}</h3>
        </div>
        <button
          type="button"
          className="sheet-board__inline-action"
          onClick={onSelect}
          aria-label={`Ver detalhes de ${formatMonth(month)}`}
        >
          Ver mês ↗
        </button>
      </div>
      {error ? (
        <div className="alert alert--error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => setRetry((value) => value + 1)}
          >
            Tentar novamente
          </button>
        </div>
      ) : report ? (
        <>
          <MonthChart report={report} month={month} />
          <div className="sheet-board__preview-balance">
            <span>Saldo do mês</span>
            <strong
              className={
                decimalToCents(report.remaining) < 0n ? 'sheet-board__balance--negative' : undefined
              }
            >
              {formatBRL(report.remaining)}
            </strong>
          </div>
        </>
      ) : (
        <p className="sheet-board__empty" role="status">
          Carregando gráfico...
        </p>
      )}
    </section>
  );
}

export default function MonthlyBoard({
  accounts,
  onFinancialChange,
  onExpenseCreated,
  revision,
  month,
  onMonthChange,
  savedAmount,
  accountTotal,
  savingsEditor,
  quickEntry,
}: Props) {
  const [expenseDialog, setExpenseDialog] = useState<'create' | 'edit' | null>(null);
  const [incomeDialog, setIncomeDialog] = useState(false);
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [simulations, setSimulations] = useState<SimulatedExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [simulationsLoading, setSimulationsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [simulationRevision, setSimulationRevision] = useState(0);
  const [simDescription, setSimDescription] = useState('');
  const [simAmount, setSimAmount] = useState('');
  const [simCount, setSimCount] = useState(1);
  const [simMonth, setSimMonth] = useState(month);
  const [simSource, setSimSource] = useState('');
  const [simulationBusy, setSimulationBusy] = useState(false);

  useEffect(() => {
    setSimMonth(month);
  }, [month]);

  useEffect(() => {
    let cancelled = false;
    const range = monthRange(month);
    setLoading(true);
    setError(null);
    setReport(null);

    void (async () => {
      try {
        const nextReport = await api.monthlyReport(month, range.from, range.to);
        if (cancelled) return;
        setReport(nextReport);
      } catch (cause) {
        if (!cancelled) setError(getErrorMessage(cause));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [month, retry, revision]);

  useEffect(() => {
    let cancelled = false;
    setSimulationsLoading(true);
    setSimulationError(null);
    void api.simulations(month).then(
      (items) => {
        if (!cancelled) {
          setSimulations(items);
          setSimulationsLoading(false);
        }
      },
      (cause) => {
        if (!cancelled) {
          setSimulations([]);
          setSimulationError(getErrorMessage(cause));
          setSimulationsLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [month, simulationRevision]);

  async function createSimulation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSimulationError(null);
    try {
      const description = simDescription.trim();
      if (!description) throw new Error('Informe o nome da simulação.');
      if (!Number.isInteger(simCount) || simCount < 1 || simCount > 36)
        throw new Error('Escolha de 1 a 36 parcelas.');
      const totalAmount = normalizeMoneyInput(simAmount, { allowZero: false });
      if (decimalToCents(totalAmount) < BigInt(simCount))
        throw new Error('O valor deve permitir pelo menos R$ 0,01 por parcela.');
      setSimulationBusy(true);
      await api.createSimulation({
        description,
        totalAmount,
        startMonth: simMonth,
        installmentCount: simCount,
        ...(simSource.trim() ? { source: simSource.trim() } : {}),
      });
      setSimDescription('');
      setSimAmount('');
      setSimSource('');
      setSimCount(1);
      if (simMonth === month) setSimulationRevision((value) => value + 1);
      else onMonthChange(simMonth);
    } catch (cause) {
      setSimulationError(
        cause instanceof Error && cause.name !== 'ApiError'
          ? cause.message
          : getErrorMessage(cause),
      );
    } finally {
      setSimulationBusy(false);
    }
  }

  async function deleteSimulation(id: string) {
    if (!window.confirm('Remover esta simulação e todas as suas parcelas?')) return;
    setSimulationBusy(true);
    setSimulationError(null);
    try {
      await api.deleteSimulation(id);
      setSimulationRevision((value) => value + 1);
    } catch (cause) {
      setSimulationError(getErrorMessage(cause));
    } finally {
      setSimulationBusy(false);
    }
  }

  const directExpenses = report?.expenseSources.filter((source) => source.kind === 'DIRECT') ?? [];
  const remaining = report ? decimalToCents(report.remaining) : 0n;

  return (
    <section className="sheet-board" aria-labelledby="sheet-board-heading">
      {incomeDialog && (
        <IncomeDialog
          month={month}
          accounts={accounts}
          onClose={() => setIncomeDialog(false)}
          onChanged={onFinancialChange}
          onCreated={onExpenseCreated}
        />
      )}
      {expenseDialog && (
        <ExpenseDialog
          key={expenseDialog}
          mode={expenseDialog}
          month={month}
          accounts={accounts}
          onClose={() => setExpenseDialog(null)}
          onChanged={onFinancialChange}
          onCreated={onExpenseCreated}
        />
      )}
      <header className="sheet-board__header">
        <div>
          <span className="sheet-board__eyebrow">VISÃO DO MÊS</span>
          <h1 id="sheet-board-heading" className="sheet-board__title">
            Seu controle, mês a mês
          </h1>
          <p className="sheet-board__muted">Contas, cartões e valores previstos em um só lugar.</p>
        </div>
        <div className="sheet-board__month-nav" aria-label="Escolher mês">
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => onMonthChange(shiftMonth(month, -1))}
          >
            ‹
          </button>
          <input
            type="month"
            aria-label={`Selecionar mês e ano: ${formatMonth(month)}`}
            value={month}
            onChange={(event) => event.target.value && onMonthChange(event.target.value)}
          />
          <button
            type="button"
            aria-label="Próximo mês"
            onClick={() => onMonthChange(shiftMonth(month, 1))}
          >
            ›
          </button>
          {month !== currentMonthKey() && (
            <button
              type="button"
              className="sheet-board__today"
              onClick={() => onMonthChange(currentMonthKey())}
            >
              Hoje
            </button>
          )}
        </div>
      </header>

      <section
        className="sheet-board__chart sheet-board__chart--main"
        aria-labelledby="board-chart-heading"
        aria-busy={loading}
      >
        <div className="sheet-board__section-head">
          <div>
            <span className="sheet-board__eyebrow">{formatMonth(month)}</span>
            <h3 id="board-chart-heading">Gráfico de gastos do mês</h3>
          </div>
          <div className="sheet-board__chart-actions" aria-label="Ações dos gastos">
            <button
              type="button"
              className="sheet-board__add-expense"
              aria-label="Adicionar novo gasto"
              title="Adicionar novo gasto"
              onClick={() => setExpenseDialog('create')}
            >
              <span aria-hidden="true">+</span>
            </button>
            <button
              type="button"
              className="sheet-board__edit-expenses"
              onClick={() => setExpenseDialog('edit')}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="m15 5 4 4M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 15l-1 6Z" />
              </svg>
              Editar gastos
            </button>
          </div>
        </div>
        {report ? (
          <MonthChart report={report} month={month} showRecent />
        ) : (
          <p className="sheet-board__empty" role="status">
            {loading ? 'Carregando gráfico...' : 'Não foi possível carregar o gráfico.'}
          </p>
        )}
      </section>

      <div className="sheet-board__summary" aria-live="polite">
        <div className="sheet-board__metric">
          <div className="sheet-board__income-heading">
            <span>Entradas</span>
            <button
              type="button"
              aria-label="Adicionar ou editar entradas"
              onClick={() => setIncomeDialog(true)}
            >
              Editar / adicionar
            </button>
          </div>
          <strong>{report ? formatBRL(report.income) : '-'}</strong>
        </div>
        <div className="sheet-board__metric">
          <span>Gastos no mês</span>
          <strong>{report ? formatBRL(report.expenses) : '-'}</strong>
        </div>
        <div
          className={`sheet-board__metric ${remaining < 0n ? 'sheet-board__metric--negative' : ''}`}
        >
          <span>Saldo final</span>
          <strong>{report ? formatBRL(report.remaining) : '—'}</strong>
          <small>Entradas − gastos</small>
        </div>
      </div>

      {error && (
        <div className="alert alert--error" role="alert">
          <span>{error}</span>
          <button
            className="text-button"
            type="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            Tentar novamente
          </button>
        </div>
      )}

      <div className="sheet-board__layout">
        <div className="sheet-board__main">
          {(loading || directExpenses.length > 0) && (
            <section className="sheet-board__section" aria-labelledby="board-direct-heading">
              <div className="sheet-board__section-head">
                <div>
                  <h3 id="board-direct-heading">Outras saídas</h3>
                  <p>Gastos registrados diretamente, como Pix ou dinheiro.</p>
                </div>
                <strong>{report ? formatBRL(report.otherExpenses) : '—'}</strong>
              </div>
              {loading ? (
                <p className="sheet-board__empty">Carregando gastos...</p>
              ) : (
                <ul className="sheet-board__rows">
                  {directExpenses.map((item) => (
                    <li className="sheet-board__row" key={item.id}>
                      <div className="sheet-board__row-meta">
                        <strong>{item.label}</strong>
                        <small>Gasto direto</small>
                      </div>
                      <strong className="sheet-board__row-value">{formatBRL(item.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <section className="sheet-board__savings">
            <span className="sheet-board__eyebrow">SEPARADO DO SALDO</span>
            <h3>Valor guardado</h3>
            <strong>{savedAmount === null ? '—' : formatBRL(savedAmount)}</strong>
            <p>Este valor não entra no saldo do mês.</p>
            <details className="summary-edit-disclosure">
              <summary>Editar valor guardado</summary>
              {savingsEditor}
            </details>
            <div className="sheet-board__account-total">
              <span>Saldo nas contas bancárias</span>
              <strong>{accountTotal ?? '—'}</strong>
            </div>
          </section>

          <section className="sheet-board__simulation">
            <div className="sheet-board__section-head">
              <div>
                <span className="sheet-board__eyebrow">NÃO ENTRA NO TOTAL</span>
                <h3>Gastos simulados</h3>
              </div>
              <strong>{simulationsLoading ? '—' : formatCentsBRL(sumCents(simulations))}</strong>
            </div>
            <p className="sheet-board__muted">Valores salvos para comparar possibilidades.</p>
            {simulationError && (
              <p className="form-message form-message--error" role="alert">
                {simulationError}
              </p>
            )}
            {simulationsLoading ? (
              <p className="sheet-board__empty">Carregando simulações...</p>
            ) : simulations.length === 0 ? (
              <p className="sheet-board__empty">Nenhuma simulação neste mês.</p>
            ) : (
              <ul className="sheet-board__rows">
                {simulations.map((item) => (
                  <li className="sheet-board__row" key={`${item.id}:${item.installmentNumber}`}>
                    <div className="sheet-board__row-meta">
                      <strong>{item.description}</strong>
                      <small>
                        {item.source ? `${item.source} · ` : ''}
                        {item.installmentCount > 1
                          ? `${item.installmentNumber}/${item.installmentCount}`
                          : 'À vista'}
                      </small>
                    </div>
                    <strong className="sheet-board__row-value">{formatBRL(item.amount)}</strong>
                    <button
                      type="button"
                      className="sheet-board__remove"
                      aria-label={`Remover simulação ${item.description}`}
                      title="Remover simulação inteira"
                      disabled={simulationBusy}
                      onClick={() => void deleteSimulation(item.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <details className="sheet-board__simulation-form">
              <summary>+ Salvar uma simulação</summary>
              <form className="stack-form" onSubmit={(event) => void createSimulation(event)}>
                <label className="field">
                  <span>O que você pensa em comprar?</span>
                  <input
                    value={simDescription}
                    onChange={(event) => setSimDescription(event.target.value)}
                    maxLength={170}
                    required
                  />
                </label>
                <label className="field">
                  <span>Valor total</span>
                  <input
                    value={simAmount}
                    onChange={(event) => setSimAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0,00"
                    required
                  />
                </label>
                <div className="form-grid">
                  <label className="field">
                    <span>Primeiro mês</span>
                    <input
                      type="month"
                      value={simMonth}
                      onChange={(event) => setSimMonth(event.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Parcelas</span>
                    <input
                      type="number"
                      min="1"
                      max="36"
                      value={simCount}
                      onChange={(event) => setSimCount(Number(event.target.value))}
                      required
                    />
                  </label>
                </div>
                <label className="field">
                  <span>Fonte (opcional)</span>
                  <input
                    value={simSource}
                    onChange={(event) => setSimSource(event.target.value)}
                    placeholder="Ex.: cartão ou Pix"
                    maxLength={80}
                  />
                </label>
                <button
                  className="button button--primary button--full"
                  type="submit"
                  disabled={simulationBusy}
                >
                  {simulationBusy ? 'Salvando...' : 'Salvar simulação'}
                </button>
              </form>
            </details>
          </section>
          {quickEntry}
        </div>
        <aside
          className="sheet-board__aside"
          aria-label="Comparação com os meses anterior e próximo"
        >
          <div className="sheet-board__month-previews">
            <MonthPreview
              key={shiftMonth(month, -1)}
              month={shiftMonth(month, -1)}
              title="Mês anterior"
              revision={revision}
              onSelect={() => onMonthChange(shiftMonth(month, -1))}
            />
            <MonthPreview
              key={shiftMonth(month, 1)}
              month={shiftMonth(month, 1)}
              title="Próximo mês"
              revision={revision}
              onSelect={() => onMonthChange(shiftMonth(month, 1))}
            />
          </div>
        </aside>
      </div>
    </section>
  );
}
