import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { CreditCard, MonthlyReport } from './api';
import {
  formatMonth,
  invoiceMonthForPurchase,
  monthRange,
  shiftMonth,
  todayDateOnly,
} from './dates';
import { decimalToCents, formatCentsBRL, normalizeMoneyInput } from './money';

interface SimulationMonth {
  month: string;
  installment: bigint;
  report: MonthlyReport;
}

export default function SimulationPanel({ revision }: { revision: number }) {
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [cardId, setCardId] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayDateOnly);
  const [installmentCount, setInstallmentCount] = useState(1);
  const [estimatedIncome, setEstimatedIncome] = useState('');
  const [projectionIncome, setProjectionIncome] = useState<bigint | null>(null);
  const [months, setMonths] = useState<SimulationMonth[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const card = cards.find((item) => item.id === cardId);

  const loadCards = useCallback(async () => {
    try {
      setCards(await api.cards());
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void loadCards();
  }, [loadCards, revision]);

  async function simulate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMonths(null);
    try {
      if (!description.trim()) throw new Error('Informe a compra que deseja simular.');
      if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 36)
        throw new Error('Escolha de 1 a 36 parcelas.');
      const normalized = normalizeMoneyInput(amount, { allowZero: false });
      const normalizedIncome = estimatedIncome.trim() ? normalizeMoneyInput(estimatedIncome) : null;
      const total = decimalToCents(normalized);
      if (total < BigInt(installmentCount))
        throw new Error('O valor deve permitir pelo menos R$ 0,01 por parcela.');
      const firstMonth = card
        ? invoiceMonthForPurchase(purchaseDate, card.closingDay, card.dueDay)
        : purchaseDate.slice(0, 7);
      const base = total / BigInt(installmentCount);
      const remainder = total % BigInt(installmentCount);
      setLoading(true);
      const results = await Promise.all(
        Array.from({ length: installmentCount }, async (_, index) => {
          const month = shiftMonth(firstMonth, index);
          const range = monthRange(month);
          const report = await api.monthlyReport(month, range.from, range.to);
          return { month, installment: base + (BigInt(index) < remainder ? 1n : 0n), report };
        }),
      );
      setMonths(results);
      setProjectionIncome(normalizedIncome ? decimalToCents(normalizedIncome) : null);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== 'ApiError'
          ? cause.message
          : getErrorMessage(cause),
      );
    } finally {
      setLoading(false);
    }
  }

  const income = projectionIncome;

  return (
    <div className="feature-stack">
      <div className="feature-heading">
        <span className="eyebrow">PLANEJAMENTO</span>
        <h2>Simular uma compra</h2>
        <p>Veja como uma compra parcelada afetaria seus gastos futuros. A simulação não é salva.</p>
      </div>
      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      <div className="feature-grid feature-grid--simulation">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">CENÁRIO</span>
              <h2>Compra que você está considerando</h2>
            </div>
          </div>
          <form className="stack-form" onSubmit={(event) => void simulate(event)}>
            <label className="field">
              <span>Forma de gasto</span>
              <select
                value={cardId}
                onChange={(event) => {
                  setCardId(event.target.value);
                  setMonths(null);
                }}
              >
                <option value="">Sem cartão: gasto no mês da compra</option>
                {cards.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Compra</span>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Ex.: Notebook"
                maxLength={200}
                required
              />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Valor total</span>
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="decimal"
                  placeholder="0,00"
                  required
                />
              </label>
              <label className="field">
                <span>Data prevista</span>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(event) => setPurchaseDate(event.target.value)}
                  required
                />
              </label>
            </div>
            <label className="field">
              <span>Parcelas</span>
              <input
                type="number"
                min="1"
                max="36"
                value={installmentCount}
                onChange={(event) => setInstallmentCount(Number(event.target.value))}
                required
              />
            </label>
            <label className="field">
              <span>Entrada mensal estimada (opcional)</span>
              <input
                value={estimatedIncome}
                onChange={(event) => setEstimatedIncome(event.target.value)}
                inputMode="decimal"
                placeholder="Ex.: 5000,00"
              />
            </label>
            <p className="form-hint">
              Se informar a entrada estimada, mostramos também quanto sobraria em cada mês,
              considerando os compromissos já cadastrados.
            </p>
            <button
              type="submit"
              className="button button--primary button--full"
              disabled={loading}
            >
              {loading ? 'Calculando...' : 'Simular compra'}
            </button>
          </form>
        </section>
        <section className="panel simulation-results">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">IMPACTO MENSAL</span>
              <h2>{card ? 'Faturas após a compra' : 'Gastos após a compra'}</h2>
            </div>
          </div>
          {loading ? (
            <p className="empty-note">Calculando os meses...</p>
          ) : !months ? (
            <div className="empty-state transaction-empty">
              <span className="empty-symbol">◇</span>
              <h3>Escolha uma compra</h3>
              <p>Preencha os dados para comparar os valores atuais com o cenário simulado.</p>
            </div>
          ) : (
            <div className="simulation-table-wrap">
              <table className="simulation-table">
                <thead>
                  <tr>
                    <th>Mês</th>
                    <th>{card ? 'Faturas atuais' : 'Gastos atuais'}</th>
                    <th>Nova parcela</th>
                    <th>{card ? 'Faturas simuladas' : 'Gastos simulados'}</th>
                    {income !== null && <th>Sobra estimada</th>}
                  </tr>
                </thead>
                <tbody>
                  {months.map(({ month, installment, report }) => {
                    const currentExpenses = decimalToCents(
                      card ? report.cardInvoices : report.expenses,
                    );
                    const projectedRemaining =
                      income === null
                        ? null
                        : income - decimalToCents(report.expenses) - installment;
                    return (
                      <tr key={month}>
                        <th scope="row">{formatMonth(month)}</th>
                        <td>{formatCentsBRL(currentExpenses)}</td>
                        <td>+ {formatCentsBRL(installment)}</td>
                        <td>
                          <strong>{formatCentsBRL(currentExpenses + installment)}</strong>
                        </td>
                        {projectedRemaining !== null && (
                          <td className={projectedRemaining < 0n ? 'negative-text' : 'paid-text'}>
                            {formatCentsBRL(projectedRemaining)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="form-hint">
                A sobra usa sua entrada estimada e os gastos já cadastrados em cada mês. Entradas
                futuras ainda não registradas não são presumidas.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
