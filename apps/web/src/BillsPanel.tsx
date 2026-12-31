import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account, Bill } from './api';
import { formatDateOnly, formatMonth, shiftMonth, todayDateOnly } from './dates';
import { formatBRL, normalizeMoneyInput } from './money';

export default function BillsPanel({
  accounts,
  onFinancialChange,
  selectedMonth,
}: {
  accounts: Account[];
  onFinancialChange: () => Promise<void>;
  selectedMonth: string;
}) {
  const [month, setMonth] = useState(selectedMonth);
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<Bill['kind']>('BOLETO');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(todayDateOnly);
  const [purchaseDate, setPurchaseDate] = useState(todayDateOnly);
  const [editId, setEditId] = useState<string | null>(null);
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const formDetailsRef = useRef<HTMLDetailsElement>(null);
  const selectedPaymentAccount = accounts.some((account) => account.id === paymentAccountId)
    ? paymentAccountId
    : (accounts[0]?.id ?? '');
  const editingInstallment = Boolean(bills?.find((bill) => bill.id === editId)?.installmentGroupId);

  useEffect(() => {
    setMonth(selectedMonth);
  }, [selectedMonth]);

  const loadBills = useCallback(async (selectedMonth: string) => {
    setLoading(true);
    try {
      setBills(await api.bills(selectedMonth));
      setError(null);
    } catch (cause) {
      setBills(null);
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBills(month);
  }, [loadBills, month]);

  async function saveBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      const body = {
        description: description.trim(),
        kind,
        amount: normalizeMoneyInput(amount, { allowZero: false }),
        dueDate,
        ...(purchaseDate ? { purchaseDate } : {}),
      };
      if (editId) await api.updateBill(editId, body);
      else await api.createBill(body);
      setDescription('');
      setKind('BOLETO');
      setAmount('');
      setDueDate(todayDateOnly());
      setPurchaseDate(todayDateOnly());
      setEditId(null);
      setMonth(dueDate.slice(0, 7));
      await loadBills(dueDate.slice(0, 7));
      await onFinancialChange();
      setSuccess(editId ? 'Conta atualizada.' : 'Conta adicionada.');
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== 'ApiError'
          ? cause.message
          : getErrorMessage(cause),
      );
    } finally {
      setBusy(false);
    }
  }

  function startEdit(bill: Bill) {
    if (formDetailsRef.current) {
      formDetailsRef.current.open = true;
      formDetailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setEditId(bill.id);
    setDescription(bill.description);
    setKind(bill.kind);
    setAmount(bill.amount.replace('.', ','));
    setDueDate(bill.dueDate);
    setPurchaseDate(bill.purchaseDate ?? '');
    setError(null);
    setSuccess(null);
  }

  async function deleteBill(id: string) {
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      await api.deleteBill(id);
      await loadBills(month);
      await onFinancialChange();
      setSuccess('Conta removida.');
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function payBill(bill: Bill) {
    const accountId = bill.plannedAccountId ?? selectedPaymentAccount;
    if (!accountId) return;
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      await api.payBill(bill.id, accountId);
      await loadBills(month);
      await onFinancialChange();
      setSuccess('Pagamento registrado e saldo da conta atualizado.');
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="feature-stack">
      <div className="feature-heading">
        <span className="eyebrow">CONTAS A PAGAR</span>
        <h2>Boletos e compromissos</h2>
        <p>Veja vencimentos, registre pagamentos e acompanhe o que ainda está pendente.</p>
      </div>
      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="alert alert--success" role="status">
          {success}
        </div>
      )}
      <div className="feature-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">CADASTRO</span>
              <h2>{editId ? 'Editar conta' : 'Nova conta a pagar'}</h2>
            </div>
          </div>
          <details className="inline-disclosure" ref={formDetailsRef}>
            <summary>{editId ? 'Editar boleto ou conta' : 'Adicionar boleto ou conta'}</summary>
            <form className="stack-form" onSubmit={(event) => void saveBill(event)}>
              <label className="field">
                <span>Tipo</span>
                <select
                  value={kind}
                  onChange={(event) => setKind(event.target.value as Bill['kind'])}
                  disabled={editingInstallment}
                >
                  <option value="BOLETO">Boleto</option>
                  <option value="OTHER">Outra conta</option>
                </select>
                {editingInstallment && (
                  <small className="form-hint">
                    O tipo de pagamento da parcela fica definido no plano.
                  </small>
                )}
              </label>
              <label className="field">
                <span>Descrição</span>
                <input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Ex.: Internet, aluguel"
                  maxLength={200}
                  required
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Valor</span>
                  <input
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0,00"
                    required
                  />
                </label>
                <label className="field">
                  <span>Vencimento</span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(event) => setDueDate(event.target.value)}
                    required
                  />
                </label>
              </div>
              <label className="field">
                <span>Data da compra</span>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(event) => setPurchaseDate(event.target.value)}
                  required={!editId}
                  readOnly={editingInstallment}
                />
                {editingInstallment && (
                  <small>
                    Para alterar a data de todas as parcelas, use Editar gastos no resumo.
                  </small>
                )}
              </label>
              <button className="button button--primary button--full" type="submit" disabled={busy}>
                {editId ? 'Salvar alterações' : 'Adicionar conta'}
              </button>
              {editId && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    setEditId(null);
                    setDescription('');
                    setAmount('');
                    setKind('BOLETO');
                    setPurchaseDate(todayDateOnly());
                    setDueDate(todayDateOnly());
                  }}
                >
                  Cancelar edição
                </button>
              )}
            </form>
          </details>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">VENCIMENTOS</span>
              <h2>{formatMonth(month)}</h2>
            </div>
            <div className="month-controls">
              <button
                className="month-arrow"
                type="button"
                aria-label="Mês anterior de contas"
                onClick={() => setMonth((value) => shiftMonth(value, -1))}
              >
                ‹
              </button>
              <button
                className="month-arrow"
                type="button"
                aria-label="Próximo mês de contas"
                onClick={() => setMonth((value) => shiftMonth(value, 1))}
              >
                ›
              </button>
            </div>
          </div>
          <label className="field payment-account-field">
            <span>Conta para boletos e compromissos sem vínculo</span>
            <select
              value={selectedPaymentAccount}
              onChange={(event) => setPaymentAccountId(event.target.value)}
              disabled={accounts.length === 0}
            >
              {accounts.length === 0 && <option value="">Cadastre uma conta bancária</option>}
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
          {loading ? (
            <p className="empty-note">Carregando contas...</p>
          ) : bills === null ? (
            <p className="empty-note">Não foi possível carregar.</p>
          ) : bills.length === 0 ? (
            <div className="empty-state transaction-empty">
              <span className="empty-symbol">▤</span>
              <h3>Nenhuma conta neste mês</h3>
              <p>Adicione um boleto ou outra conta para acompanhar seu vencimento.</p>
            </div>
          ) : (
            <ul className="bill-list">
              {bills.map((bill) => (
                <li key={bill.id}>
                  <div className="bill-main">
                    <span className={`bill-kind bill-kind--${bill.kind.toLowerCase()}`}>
                      {bill.kind === 'BOLETO' ? 'Boleto' : 'Outra conta'}
                    </span>
                    <strong>{bill.description}</strong>
                    <small>
                      Vence {formatDateOnly(bill.dueDate)} ·{' '}
                      {bill.paidAt
                        ? `Pago em ${new Date(bill.paidAt).toLocaleDateString('pt-BR')}${bill.paymentAccountName ? ` por ${bill.paymentAccountName}` : ''}`
                        : 'Pendente'}
                    </small>
                    {bill.purchaseDate && (
                      <small>
                        Compra em {formatDateOnly(bill.purchaseDate)}
                        {bill.plannedAccountName
                          ? ` · Conta vinculada: ${bill.plannedAccountName}`
                          : bill.kind === 'BOLETO'
                            ? ' · Pagamento por boleto'
                            : ''}
                      </small>
                    )}
                  </div>
                  <strong className="bill-amount">{formatBRL(bill.amount)}</strong>
                  <div className="bill-actions">
                    {!bill.paidAt && (
                      <>
                        <button
                          className="button button--filter"
                          type="button"
                          onClick={() => void payBill(bill)}
                          disabled={busy || !(bill.plannedAccountId ?? selectedPaymentAccount)}
                        >
                          Marcar pago
                        </button>
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => startEdit(bill)}
                          disabled={busy}
                        >
                          Editar
                        </button>
                        <button
                          className="text-button text-button--danger"
                          type="button"
                          onClick={() => void deleteBill(bill.id)}
                          disabled={busy}
                        >
                          Excluir
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
