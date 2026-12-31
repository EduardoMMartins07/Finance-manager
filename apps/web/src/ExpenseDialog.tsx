import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account, CreditCard, EditableExpense, ExpenseOrigin } from './api';
import {
  dateInputValue,
  formatDateOnly,
  formatMonth,
  localDateTimeToIso,
  monthRange,
  todayDateOnly,
} from './dates';
import { formatBRL, normalizeMoneyInput } from './money';
import './ExpenseDialog.css';

interface Props {
  mode: 'create' | 'edit';
  month: string;
  accounts: Account[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onCreated: (date: string) => Promise<void>;
}

export default function ExpenseDialog({
  mode,
  month,
  accounts,
  onClose,
  onChanged,
  onCreated,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [listMonth, setListMonth] = useState(month);
  const [expenses, setExpenses] = useState<EditableExpense[]>([]);
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cardsLoading, setCardsLoading] = useState(true);
  const [cardsError, setCardsError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<EditableExpense | null>(null);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [count, setCount] = useState(1);
  const [payment, setPayment] = useState<'ACCOUNT' | 'BOLETO' | 'CARD'>('ACCOUNT');
  const [sourceId, setSourceId] = useState('');
  const [date, setDate] = useState(todayDateOnly);
  const [dueDate, setDueDate] = useState(todayDateOnly);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);

  useEffect(() => {
    if (mode === 'create') {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const range = monthRange(listMonth);
    void api
      .expenses(listMonth, range.from, range.to)
      .then(
        (items) => {
          if (cancelled) return;
          setExpenses(items);
        },
        (cause) => {
          if (!cancelled) setLoadError(getErrorMessage(cause));
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, listMonth, revision]);

  useEffect(() => {
    let cancelled = false;
    setCardsLoading(true);
    setCardsError(null);
    void api
      .cards()
      .then(
        (items) => {
          if (!cancelled) setCards(items);
        },
        (cause) => {
          if (!cancelled) setCardsError(getErrorMessage(cause));
        },
      )
      .finally(() => {
        if (!cancelled) setCardsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  const sources = payment === 'CARD' ? cards : accounts;
  const source = sources.some((item) => item.id === sourceId)
    ? sourceId
    : mode === 'create'
      ? (sources[0]?.id ?? '')
      : '';
  const originChanged = Boolean(
    selected &&
    (payment !== selected.originType ||
      (payment === 'ACCOUNT' && source !== selected.accountId) ||
      (payment === 'CARD' && source !== selected.cardId)),
  );
  const creatingPlan = mode === 'create' && payment !== 'CARD' && count > 1;
  const filtered = expenses.filter((item) =>
    `${item.description} ${item.paymentLabel} ${item.sourceName ?? ''}`
      .toLocaleLowerCase('pt-BR')
      .includes(search.toLocaleLowerCase('pt-BR')),
  );

  function selectExpense(expense: EditableExpense) {
    setSelected(expense);
    setDescription(expense.description);
    setAmount(expense.amount.replace('.', ','));
    setCount(expense.installmentCount);
    setDate(dateInputValue(expense.purchaseDate));
    setPayment(expense.originType);
    setSourceId(expense.originType === 'CARD' ? (expense.cardId ?? '') : (expense.accountId ?? ''));
    setError(null);
    setSuccess(null);
    setConfirmDelete(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setSuccess(null);
    try {
      const normalized = normalizeMoneyInput(amount, { allowZero: false });
      if (!description.trim()) throw new Error('Informe a descrição do gasto.');
      setBusy(true);
      if (mode === 'edit') {
        if (!selected) return;
        const origin: ExpenseOrigin =
          payment === 'BOLETO'
            ? { type: 'BOLETO' }
            : payment === 'CARD'
              ? { type: 'CARD', cardId: source }
              : { type: 'ACCOUNT', accountId: source };
        if (originChanged && payment !== 'BOLETO' && !source)
          throw new Error(
            payment === 'CARD' ? 'Escolha o cartão de origem.' : 'Escolha a conta de origem.',
          );
        await api.updateExpense(selected.kind, selected.id, {
          description: description.trim(),
          amount: normalized,
          installmentCount: count,
          ...(originChanged
            ? {
                origin,
                date,
                ...(payment === 'ACCOUNT' && count === 1
                  ? {
                      occurredAt:
                        selected.kind === 'DIRECT' && date === dateInputValue(selected.purchaseDate)
                          ? (selected.purchaseDate ?? localDateTimeToIso(`${date}T12:00`))
                          : localDateTimeToIso(`${date}T12:00`),
                    }
                  : {}),
              }
            : selected.kind === 'DIRECT' && count > 1
              ? { date }
              : date !== dateInputValue(selected.purchaseDate)
                ? { date: selected.kind === 'DIRECT' ? localDateTimeToIso(`${date}T12:00`) : date }
                : {}),
        });
        setSelected(null);
        setRevision((value) => value + 1);
        setSuccess(
          originChanged
            ? 'Gasto atualizado com a nova origem.'
            : date !== dateInputValue(selected.purchaseDate)
              ? `Gasto atualizado. Data da compra: ${formatDateOnly(date)}.`
              : 'Gasto atualizado.',
        );
        await onChanged();
      } else {
        if (payment !== 'BOLETO' && !source)
          throw new Error(
            payment === 'CARD'
              ? 'Cadastre um cartão antes de continuar.'
              : 'Cadastre uma conta bancária antes de continuar.',
          );
        let createdDate = date;
        if (payment === 'CARD') {
          const result = await api.createCardPurchase(source, {
            description: description.trim(),
            amount: normalized,
            purchasedAt: date,
            installmentCount: count,
          });
          createdDate = `${result.firstInvoiceMonth}-01`;
        } else if (creatingPlan) {
          const result = await api.createBillInstallments({
            description: description.trim(),
            totalAmount: normalized,
            installmentCount: count,
            target: payment,
            purchaseDate: date,
            firstDueDate: payment === 'BOLETO' ? dueDate : date,
            ...(payment === 'ACCOUNT' ? { accountId: source } : {}),
          });
          createdDate = result.firstDueDate;
        } else if (payment === 'BOLETO') {
          await api.createBill({
            description: description.trim(),
            kind: 'BOLETO',
            amount: normalized,
            dueDate,
            purchaseDate: date,
          });
          createdDate = dueDate;
        } else {
          await api.createTransaction({
            type: 'EXPENSE',
            accountId: source,
            description: description.trim(),
            amount: normalized,
            occurredAt: localDateTimeToIso(`${date}T12:00`),
          });
        }
        await onCreated(createdDate);
        onClose();
      }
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

  async function remove() {
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteExpense(selected.kind, selected.id);
      setSelected(null);
      setConfirmDelete(false);
      setRevision((value) => value + 1);
      setSuccess('Gasto excluído.');
      await onChanged();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="expense-dialog"
      aria-labelledby="expense-dialog-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="expense-dialog__header">
        <div>
          <span className="sheet-board__eyebrow">
            {mode === 'create' ? 'NOVO LANÇAMENTO' : 'GERENCIAR GASTOS'}
          </span>
          <h2 id="expense-dialog-heading">
            {mode === 'create' ? 'Adicionar gasto' : 'Editar ou excluir gasto'}
          </h2>
        </div>
        <button
          type="button"
          className="expense-dialog__close"
          aria-label="Fechar"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <div className="expense-dialog__body">
        {success && (
          <p className="expense-dialog__success" role="status">
            {success}
          </p>
        )}
        {loadError && (
          <div className="alert alert--error" role="alert">
            <span>{loadError}</span>
            <button
              type="button"
              className="text-button"
              onClick={() => setRevision((value) => value + 1)}
            >
              Tentar novamente
            </button>
          </div>
        )}
        {mode === 'edit' && !selected && (
          <>
            <div className="expense-dialog__filters">
              <label className="field">
                <span>Mês dos gastos</span>
                <input
                  type="month"
                  value={listMonth}
                  onChange={(event) => {
                    if (event.target.value) setListMonth(event.target.value);
                  }}
                />
              </label>
              <label className="field">
                <span>Buscar gasto</span>
                <input
                  type="search"
                  placeholder="Nome ou forma de pagamento"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
            </div>
            {loading ? (
              <p role="status">Carregando gastos...</p>
            ) : (
              !loadError && (
                <ul className="expense-dialog__list">
                  {filtered.length === 0 && (
                    <li className="sheet-board__empty">
                      Nenhum gasto encontrado em {formatMonth(listMonth)}.
                    </li>
                  )}
                  {filtered.map((expense) => (
                    <li key={`${expense.kind}:${expense.id}`}>
                      <div className="expense-dialog__item-info">
                        <strong>{expense.description}</strong>
                        <small>
                          {expense.paymentLabel}
                          {expense.sourceName ? ` · ${expense.sourceName}` : ''} ·{' '}
                          {expense.installmentCount > 1
                            ? `${expense.installmentCount} parcelas`
                            : 'À vista'}
                        </small>
                        {expense.lockedReason && <small>{expense.lockedReason}</small>}
                      </div>
                      <div className="expense-dialog__item-value">
                        <strong>{formatBRL(expense.monthAmount)}</strong>
                        {expense.installmentCount > 1 && (
                          <small>Total: {formatBRL(expense.amount)}</small>
                        )}
                      </div>
                      <div className="expense-dialog__row-actions">
                        <button
                          type="button"
                          className="sheet-board__inline-action"
                          disabled={busy || Boolean(expense.lockedReason)}
                          onClick={() => selectExpense(expense)}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="expense-dialog__delete"
                          disabled={busy || Boolean(expense.lockedReason)}
                          aria-label={`Excluir gasto ${expense.description}`}
                          onClick={() => {
                            selectExpense(expense);
                            setConfirmDelete(true);
                          }}
                        >
                          Excluir
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            )}
          </>
        )}
        {(mode === 'create' || selected) && (
          <form className="stack-form" onSubmit={(event) => void submit(event)}>
            {selected && (
              <button
                type="button"
                className="text-button expense-dialog__back"
                disabled={busy}
                onClick={() => {
                  setSelected(null);
                  setError(null);
                  setConfirmDelete(false);
                }}
              >
                ← Escolher outro gasto
              </button>
            )}
            {error && (
              <p className="form-message form-message--error" role="alert">
                {error}
              </p>
            )}
            {!confirmDelete && (
              <fieldset className="expense-dialog__fields" disabled={busy}>
                <label className="field">
                  <span>Descrição</span>
                  <input
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    maxLength={170}
                    required
                  />
                </label>
                {
                  <label className="field">
                    <span>Origem do gasto</span>
                    <select
                      value={payment}
                      onChange={(event) => {
                        setPayment(event.target.value as typeof payment);
                        setSourceId('');
                      }}
                    >
                      <option value="ACCOUNT" disabled={(selected?.minimumInstallments ?? 1) > 1}>
                        Pix / conta bancária
                      </option>
                      <option value="BOLETO" disabled={(selected?.minimumInstallments ?? 1) > 1}>
                        Boleto
                      </option>
                      <option value="CARD">Cartão de crédito</option>
                    </select>
                  </label>
                }
                {payment !== 'BOLETO' && (
                  <label className="field">
                    <span>{payment === 'CARD' ? 'Cartão' : 'Conta bancária'}</span>
                    <select
                      value={source}
                      onChange={(event) => setSourceId(event.target.value)}
                      required
                    >
                      <option value="" disabled>
                        {payment === 'CARD' && cardsLoading ? 'Carregando...' : 'Selecione'}
                      </option>
                      {sources.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                    {!(payment === 'CARD' && cardsLoading) && sources.length === 0 && (
                      <small>
                        Cadastre {payment === 'CARD' ? 'um cartão' : 'uma conta'} em Mais ações para
                        continuar.
                      </small>
                    )}
                  </label>
                )}
                {payment === 'CARD' && cardsError && (
                  <p className="form-message form-message--error" role="alert">
                    {cardsError}{' '}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setRevision((value) => value + 1)}
                    >
                      Tentar novamente
                    </button>
                  </p>
                )}
                <div className="form-grid">
                  <label className="field">
                    <span>{count > 1 ? 'Valor total da compra' : 'Valor do gasto'}</span>
                    <input
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      inputMode="decimal"
                      placeholder="0,00"
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Número de parcelas</span>
                    <input
                      type="number"
                      min={selected?.minimumInstallments ?? 1}
                      max="36"
                      value={count}
                      onChange={(event) => setCount(Number(event.target.value))}
                      required
                    />
                  </label>
                </div>
                {selected && (
                  <label className="field">
                    <span>Data da compra</span>
                    <input
                      type="date"
                      value={date}
                      onChange={(event) => setDate(event.target.value)}
                      required
                    />
                    {!selected.purchaseDate && (
                      <small>A data da compra ainda não foi informada.</small>
                    )}
                  </label>
                )}
                {selected &&
                  (selected.kind === 'BILL' || selected.kind === 'PLAN') &&
                  payment !== 'CARD' && (
                    <p className="sheet-board__muted">
                      Alterar a data da compra mantém os vencimentos das parcelas.
                    </p>
                  )}
                {selected && payment === 'CARD' && (
                  <p className="sheet-board__muted">
                    Alterar a data da compra ajusta as faturas conforme o fechamento do cartão.
                  </p>
                )}
                {selected?.kind === 'DIRECT' && count === 1 && !originChanged && (
                  <p className="sheet-board__muted">
                    Este gasto foi pago à vista pela conta bancária.
                  </p>
                )}
                {selected?.kind === 'DIRECT' && count > 1 && !originChanged && (
                  <p className="sheet-board__muted">
                    O débito à vista será substituído por {count} parcelas pendentes na mesma conta,
                    a partir de {formatDateOnly(date)}. O saldo bancário será atualizado, e cada
                    parcela será debitada quando for marcada como paga.
                  </p>
                )}
                {originChanged && (
                  <p className="sheet-board__muted">
                    {payment === 'CARD'
                      ? 'O gasto será transferido para o cartão escolhido, conforme o fechamento e vencimento dele.'
                      : payment === 'BOLETO'
                        ? 'O gasto será registrado como boleto pendente.'
                        : count === 1 && (selected?.kind === 'DIRECT' || selected?.kind === 'CARD')
                          ? 'O valor será debitado da conta bancária escolhida.'
                          : 'As parcelas pendentes ficarão vinculadas à conta bancária escolhida.'}{' '}
                    Os gráficos e saldos serão atualizados. A origem anterior será substituída.
                  </p>
                )}
                {selected && (selected.kind !== 'DIRECT' || count > 1) && (
                  <p className="sheet-board__muted">
                    O valor informado é o total da compra. Ao salvar, todas as parcelas deste gasto
                    serão recalculadas.
                  </p>
                )}
                {selected && selected.minimumInstallments > 1 && (
                  <p className="sheet-board__muted">
                    Importado a partir da parcela {selected.minimumInstallments}. Somente as
                    parcelas registradas serão alteradas.
                  </p>
                )}
                {mode === 'create' && (
                  <>
                    <div className="form-grid">
                      <label className="field">
                        <span>Data da compra</span>
                        <input
                          type="date"
                          value={date}
                          onChange={(event) => setDate(event.target.value)}
                          required
                        />
                      </label>
                      {payment === 'BOLETO' && (
                        <label className="field">
                          <span>
                            {count > 1 ? 'Vencimento da primeira parcela' : 'Vencimento do boleto'}
                          </span>
                          <input
                            type="date"
                            value={dueDate}
                            onChange={(event) => setDueDate(event.target.value)}
                            required
                          />
                        </label>
                      )}
                    </div>
                    {creatingPlan && (
                      <p className="sheet-board__muted">
                        Primeira parcela em {formatDateOnly(payment === 'BOLETO' ? dueDate : date)};
                        demais parcelas nos meses seguintes.
                      </p>
                    )}
                  </>
                )}
              </fieldset>
            )}
            {confirmDelete ? (
              <div className="expense-dialog__confirm" role="alert">
                <p>
                  Excluir <strong>{selected?.description}</strong>
                  {(selected?.installmentCount ?? 1) > 1 ? ' e todas as suas parcelas' : ''}? Esta
                  ação não pode ser desfeita.
                </p>
                <div className="expense-dialog__actions">
                  <button
                    type="button"
                    className="expense-dialog__delete"
                    disabled={busy}
                    onClick={() => void remove()}
                  >
                    {busy ? 'Excluindo...' : 'Confirmar exclusão'}
                  </button>
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="expense-dialog__actions">
                <button
                  type="submit"
                  className="button button--primary"
                  disabled={busy || (payment !== 'BOLETO' && !source)}
                >
                  {busy
                    ? 'Salvando...'
                    : mode === 'create'
                      ? 'Adicionar gasto'
                      : 'Salvar alterações'}
                </button>
                {selected && (
                  <button
                    type="button"
                    className="expense-dialog__delete"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Excluir gasto
                  </button>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </dialog>
  );
}
