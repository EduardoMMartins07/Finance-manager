import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account, Income } from './api';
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
  month: string;
  accounts: Account[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onCreated: (date: string) => Promise<void>;
}

export default function IncomeDialog({ month, accounts, onClose, onChanged, onCreated }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [selectedMonth, setSelectedMonth] = useState(month);
  const [items, setItems] = useState<Income[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Income | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayDateOnly);
  const [isRecurring, setIsRecurring] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Income | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    const range = monthRange(selectedMonth);
    void api
      .incomes(selectedMonth, range.from, range.to)
      .then(
        (result) => {
          if (!cancelled) setItems(result);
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
  }, [selectedMonth, revision]);

  function openForm(income: Income | null) {
    setEditing(income);
    setDescription(income?.description ?? '');
    setAmount(income?.amount.replace('.', ',') ?? '');
    setDate(income ? dateInputValue(income.occurredAt) : todayDateOnly());
    setIsRecurring(income?.isRecurring ?? false);
    setAccountId(income?.accountId ?? '');
    setError(null);
    setSuccess(null);
    setShowForm(true);
    ref.current?.scrollTo({ top: 0 });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setSuccess(null);
    try {
      const body = {
        description: description.trim(),
        amount: normalizeMoneyInput(amount, { allowZero: false }),
        date,
        occurredAt:
          editing && dateInputValue(editing.occurredAt) === date
            ? editing.occurredAt
            : localDateTimeToIso(`${date}T12:00`),
        isRecurring,
        accountId: accountId || null,
      };
      if (!body.description) throw new Error('Informe a descrição da entrada.');
      setBusy(true);
      if (editing) await api.updateIncome(editing.id, body);
      else await api.createIncome(body);
      setShowForm(false);
      setEditing(null);
      setSuccess(editing ? 'Entrada atualizada.' : 'Entrada adicionada.');
      setRevision((value) => value + 1);
      if (!editing || !isRecurring) {
        setSelectedMonth(date.slice(0, 7));
        await onCreated(date);
      } else await onChanged();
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
    if (!deleting || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteIncome(deleting.id);
      setDeleting(null);
      setSuccess('Entrada removida.');
      setRevision((value) => value + 1);
      await onChanged();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="expense-dialog"
      aria-labelledby="income-dialog-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="expense-dialog__header">
        <div>
          <span className="sheet-board__eyebrow">RECEBIMENTOS</span>
          <h2 id="income-dialog-heading">Gerenciar entradas</h2>
        </div>
        <button
          type="button"
          className="expense-dialog__close"
          aria-label="Fechar entradas"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <div className="expense-dialog__body">
        {error && (
          <p className="form-message form-message--error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="expense-dialog__success" role="status">
            {success}
          </p>
        )}
        {deleting ? (
          <div className="expense-dialog__confirm" role="alert">
            <p>
              Excluir <strong>{deleting.description}</strong>
              {deleting.isRecurring ? ' e suas repetições previstas' : ''}?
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
                onClick={() => setDeleting(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : showForm ? (
          <form className="stack-form" onSubmit={(event) => void save(event)}>
            <button
              type="button"
              className="text-button expense-dialog__back"
              disabled={busy}
              onClick={() => {
                setShowForm(false);
                setError(null);
              }}
            >
              ← Voltar às entradas
            </button>
            <fieldset className="expense-dialog__fields" disabled={busy}>
              <label className="field">
                <span>Descrição da entrada</span>
                <input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Ex.: salário, freelance, reembolso"
                  maxLength={200}
                  required
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Valor da entrada</span>
                  <input
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0,00"
                    required
                  />
                </label>
                <label className="field">
                  <span>{isRecurring ? 'Data da primeira entrada' : 'Data da entrada'}</span>
                  <input
                    type="date"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    required
                  />
                </label>
              </div>
              <label className="income-recurrence">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(event) => setIsRecurring(event.target.checked)}
                />
                <span>Recorrente todo mês</span>
              </label>
              <p className="sheet-board__muted">
                {isRecurring
                  ? 'O valor se repete na previsão dos próximos meses, no mesmo dia. Em meses mais curtos, será usado o último dia.'
                  : 'Esta entrada será considerada somente no mês da data informada.'}
              </p>
              {editing?.isRecurring && (
                <p className="sheet-board__muted">
                  Você está editando a série desde{' '}
                  {formatDateOnly(dateInputValue(editing.occurredAt))}. Desmarcar a recorrência
                  remove as repetições previstas e preserva a entrada original.
                </p>
              )}
              <label className="field">
                <span>Conta bancária (opcional)</span>
                <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                  <option value="">Sem vincular a uma conta</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="sheet-board__muted">
                Repetições previstas não movimentam o saldo bancário. Para registrar outro
                recebimento, adicione uma nova entrada.
              </p>
            </fieldset>
            <button className="button button--primary" type="submit" disabled={busy}>
              {busy ? 'Salvando...' : editing ? 'Salvar alterações' : 'Adicionar entrada'}
            </button>
          </form>
        ) : (
          <>
            <div className="income-dialog__toolbar">
              <label className="field">
                <span>Mês das entradas</span>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(event) => {
                    if (event.target.value) setSelectedMonth(event.target.value);
                  }}
                />
              </label>
              <button
                className="button button--primary"
                type="button"
                disabled={busy}
                onClick={() => openForm(null)}
              >
                + Nova entrada
              </button>
            </div>
            {loading ? (
              <p role="status">Carregando entradas...</p>
            ) : loadError ? (
              <div className="alert alert--error" role="alert">
                <span>{loadError}</span>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setRevision((value) => value + 1)}
                >
                  Tentar novamente
                </button>
              </div>
            ) : (
              <ul className="expense-dialog__list">
                {items.length === 0 && (
                  <li className="sheet-board__empty">
                    Nenhuma entrada em {formatMonth(selectedMonth)}. Adicione a primeira.
                  </li>
                )}
                {items.map((income) => (
                  <li key={income.id}>
                    <div className="expense-dialog__item-info">
                      <strong>{income.description}</strong>
                      <small>
                        {formatDateOnly(dateInputValue(income.occurrenceDate))} ·{' '}
                        {income.isRecurring ? 'Recorrente mensal' : 'Não recorrente'}
                        {income.isProjection ? ' · Previsão' : ''}
                      </small>
                    </div>
                    <div className="expense-dialog__item-value">
                      <strong>{formatBRL(income.amount)}</strong>
                    </div>
                    <div className="expense-dialog__row-actions">
                      <button
                        type="button"
                        className="sheet-board__inline-action"
                        disabled={busy}
                        onClick={() => openForm(income)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="expense-dialog__delete"
                        disabled={busy}
                        onClick={() => {
                          setError(null);
                          setDeleting(income);
                        }}
                      >
                        Excluir
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
