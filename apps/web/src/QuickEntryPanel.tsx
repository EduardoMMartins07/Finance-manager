import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account, TransactionType } from './api';
import { formatDateOnly, localDateTimeToIso, todayDateOnly } from './dates';
import { formatBRL, normalizeMoneyInput } from './money';

type PaymentMode = 'SINGLE' | 'INSTALLMENTS';
type CreatedInstallment = { description: string; amount: string; dueDate: string };
const BOLETO_OPTION = 'BOLETO';

export default function QuickEntryPanel({
  accounts,
  onCreated,
}: {
  accounts: Account[];
  onCreated: (date: string) => Promise<void>;
}) {
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('SINGLE');
  const [accountId, setAccountId] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayDateOnly);
  const [firstDueDate, setFirstDueDate] = useState(todayDateOnly);
  const [installmentCount, setInstallmentCount] = useState(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [createdInstallments, setCreatedInstallments] = useState<CreatedInstallment[]>([]);

  const validAccount = accounts.some((account) => account.id === accountId) ? accountId : '';
  const expenseAccount = validAccount || accounts[0]?.id || '';
  const isInstallment = type === 'EXPENSE' && paymentMode === 'INSTALLMENTS';
  const selectedExpenseSource =
    isInstallment && accountId === BOLETO_OPTION
      ? BOLETO_OPTION
      : expenseAccount || (isInstallment ? BOLETO_OPTION : '');
  const installmentTarget = selectedExpenseSource === BOLETO_OPTION ? 'BOLETO' : 'ACCOUNT';
  const needsAccount = type === 'EXPENSE' && !isInstallment;

  function chooseType(nextType: TransactionType) {
    setType(nextType);
    setPaymentMode('SINGLE');
    setAccountId('');
    setError(null);
    setSuccess(null);
    setCreatedInstallments([]);
  }

  function choosePaymentMode(nextMode: PaymentMode) {
    setPaymentMode(nextMode);
    setError(null);
    setSuccess(null);
    setCreatedInstallments([]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setCreatedInstallments([]);

    try {
      const trimmedDescription = description.trim();
      if (!trimmedDescription) throw new Error('Informe uma descrição.');
      if (trimmedDescription.length > (isInstallment ? 170 : 200))
        throw new Error(`A descrição deve ter no máximo ${isInstallment ? 170 : 200} caracteres.`);
      if (type === 'INCOME' && !date) throw new Error('Informe a data da entrada.');
      if (type === 'INCOME' && date > todayDateOnly())
        throw new Error('A data da entrada não pode estar no futuro.');
      const normalizedAmount = normalizeMoneyInput(amount, { allowZero: false });
      const entryDate = type === 'INCOME' ? date : todayDateOnly();
      setSaving(true);

      if (isInstallment) {
        if (!Number.isInteger(installmentCount) || installmentCount < 2 || installmentCount > 36)
          throw new Error('Escolha de 2 a 36 parcelas.');
        if (installmentTarget === 'ACCOUNT' && !selectedExpenseSource)
          throw new Error('Escolha uma conta bancária ou selecione boleto.');
        const result = await api.createBillInstallments({
          description: trimmedDescription,
          totalAmount: normalizedAmount,
          installmentCount,
          target: installmentTarget,
          purchaseDate: date,
          firstDueDate: installmentTarget === 'BOLETO' ? firstDueDate : date,
          ...(installmentTarget === 'ACCOUNT' ? { accountId: selectedExpenseSource } : {}),
        });
        setCreatedInstallments(result.installments);
        setSuccess(
          installmentTarget === 'ACCOUNT'
            ? `${result.installments.length} parcelas vinculadas à conta ${result.accountName}. Compra em ${formatDateOnly(result.purchaseDate)}.`
            : `${result.installments.length} parcelas criadas como boletos. Compra em ${formatDateOnly(result.purchaseDate)}.`,
        );
        await onCreated(result.firstDueDate);
      } else {
        if (type === 'EXPENSE' && !expenseAccount)
          throw new Error('Cadastre uma conta antes de registrar uma saída à vista.');
        await api.createTransaction({
          ...(type === 'EXPENSE' && expenseAccount ? { accountId: expenseAccount } : {}),
          ...(type === 'INCOME' && validAccount ? { accountId: validAccount } : {}),
          type,
          description: trimmedDescription,
          amount: normalizedAmount,
          occurredAt:
            type === 'INCOME' ? localDateTimeToIso(`${date}T12:00`) : new Date().toISOString(),
        });
        setSuccess(type === 'INCOME' ? 'Entrada registrada.' : 'Saída registrada.');
        await onCreated(entryDate);
      }

      setDescription('');
      setAmount('');
      setDate(todayDateOnly());
      setFirstDueDate(todayDateOnly());
      setInstallmentCount(2);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== 'ApiError'
          ? cause.message
          : getErrorMessage(cause),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <details
      id="adicionar"
      className="panel quick-entry-panel"
      aria-labelledby="quick-entry-heading"
    >
      <summary className="panel-heading">
        <div>
          <span className="eyebrow">LANÇAMENTO RÁPIDO</span>
          <h2 id="quick-entry-heading">Adicionar entrada ou saída</h2>
          <p>Registre agora ou distribua uma saída pelos próximos meses.</p>
        </div>
        <span className="quick-entry-toggle">
          <span className="quick-entry-open-label">Abrir</span>
          <span className="quick-entry-close-label">Recolher</span>
          <span aria-hidden="true">⌄</span>
        </span>
      </summary>
      <form className="quick-entry-form" onSubmit={(event) => void handleSubmit(event)}>
        <fieldset className="type-switch">
          <legend>O que deseja adicionar?</legend>
          <label className={type === 'EXPENSE' ? 'type-option is-active expense' : 'type-option'}>
            <input
              type="radio"
              name="quick-entry-type"
              checked={type === 'EXPENSE'}
              onChange={() => chooseType('EXPENSE')}
            />
            <span aria-hidden="true">↗</span> Saída
          </label>
          <label className={type === 'INCOME' ? 'type-option is-active income' : 'type-option'}>
            <input
              type="radio"
              name="quick-entry-type"
              checked={type === 'INCOME'}
              onChange={() => chooseType('INCOME')}
            />
            <span aria-hidden="true">↙</span> Entrada
          </label>
        </fieldset>

        {type === 'EXPENSE' && (
          <fieldset className="quick-payment-switch">
            <legend>Como será paga?</legend>
            <label>
              <input
                type="radio"
                name="quick-payment-mode"
                checked={paymentMode === 'SINGLE'}
                onChange={() => choosePaymentMode('SINGLE')}
              />
              À vista
            </label>
            <label>
              <input
                type="radio"
                name="quick-payment-mode"
                checked={paymentMode === 'INSTALLMENTS'}
                onChange={() => choosePaymentMode('INSTALLMENTS')}
              />
              Parcelada
            </label>
          </fieldset>
        )}

        <div className="form-grid quick-entry-grid">
          <label className="field field--wide">
            <span>Descrição</span>
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={isInstallment ? 170 : 200}
              placeholder={
                isInstallment
                  ? 'Ex.: FullStackClub'
                  : type === 'INCOME'
                    ? 'Ex.: Salário ou reembolso'
                    : 'Ex.: Pix mercado ou aluguel'
              }
              required
            />
          </label>
          <label className={type === 'EXPENSE' && !isInstallment ? 'field field--wide' : 'field'}>
            <span>{isInstallment ? 'Valor total da compra' : 'Valor'}</span>
            <span className="input-prefix-wrap">
              <span aria-hidden="true">R$</span>
              <input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                aria-label="Valor em reais"
                placeholder="0,00"
                required
              />
            </span>
          </label>
          {(type === 'INCOME' || isInstallment) && (
            <label className="field">
              <span>{type === 'INCOME' ? 'Data da entrada' : 'Data da compra'}</span>
              <input
                type="date"
                value={date}
                max={type === 'INCOME' ? todayDateOnly() : undefined}
                onChange={(event) => setDate(event.target.value)}
                required
              />
            </label>
          )}
          {isInstallment && installmentTarget === 'BOLETO' && (
            <label className="field">
              <span>Vencimento da primeira parcela</span>
              <input
                type="date"
                value={firstDueDate}
                onChange={(event) => setFirstDueDate(event.target.value)}
                required
              />
            </label>
          )}
          {isInstallment && (
            <label className="field">
              <span>Número de parcelas</span>
              <input
                type="number"
                min="2"
                max="36"
                value={installmentCount}
                onChange={(event) => setInstallmentCount(Number(event.target.value))}
                required
              />
            </label>
          )}
          {(type === 'INCOME' || type === 'EXPENSE') && (
            <label className="field field--wide">
              <span>{type === 'INCOME' ? 'Conta (opcional)' : 'Conta usada'}</span>
              <select
                value={type === 'INCOME' ? validAccount : selectedExpenseSource}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  setError(null);
                  setSuccess(null);
                  setCreatedInstallments([]);
                }}
                required={type === 'EXPENSE'}
                disabled={accounts.length === 0 && needsAccount}
              >
                {type === 'INCOME' && <option value="">Sem vincular a uma conta</option>}
                {needsAccount && accounts.length === 0 && (
                  <option value="">Cadastre uma conta primeiro</option>
                )}
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
                {isInstallment && <option value={BOLETO_OPTION}>Boleto</option>}
              </select>
            </label>
          )}
        </div>

        <p className="form-hint">
          {isInstallment
            ? installmentTarget === 'ACCOUNT'
              ? 'As parcelas ficam vinculadas à conta escolhida. Cada uma aparece no mês correspondente; o saldo muda quando você marcar seu pagamento em “Boletos e contas”.'
              : 'As parcelas viram boletos dos meses seguintes. Escolha a conta bancária ao registrar cada pagamento em “Boletos e contas”.'
            : type === 'INCOME'
              ? 'Sem conta, a entrada aparece no gráfico, mas não altera o saldo das contas.'
              : 'A saída à vista entra no gráfico e diminui o saldo da conta escolhida.'}
        </p>
        {accounts.length === 0 && needsAccount && (
          <p className="form-hint">Cadastre uma conta em “Contas e lançamentos”.</p>
        )}
        {error && (
          <p className="form-message form-message--error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="form-message form-message--success" role="status">
            {success}
          </p>
        )}
        {createdInstallments.length > 0 && (
          <details className="inline-disclosure quick-installments">
            <summary>Ver parcelas criadas</summary>
            <ul>
              {createdInstallments.map((item) => (
                <li key={`${item.dueDate}:${item.description}`}>
                  <span>
                    {item.description} · {formatDateOnly(item.dueDate)}
                  </span>
                  <strong>{formatBRL(item.amount)}</strong>
                </li>
              ))}
            </ul>
          </details>
        )}
        <button
          className="button button--primary button--full"
          type="submit"
          disabled={saving || (needsAccount && !expenseAccount)}
        >
          {saving
            ? 'Salvando...'
            : isInstallment
              ? 'Adicionar parcelas'
              : type === 'INCOME'
                ? 'Adicionar entrada'
                : 'Adicionar saída'}
        </button>
      </form>
    </details>
  );
}
