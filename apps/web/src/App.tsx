import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account, Transaction, TransactionFilters, TransactionType } from './api';
import { formatDateTime, localDayToIso } from './dates';
import { currentMonthKey } from './dates';
import { decimalToCents, formatBRL, formatCentsBRL, normalizeMoneyInput } from './money';
import MonthlyBoard from './MonthlyBoard';
import CardsPanel from './CardsPanel';
import BillsPanel from './BillsPanel';
import SimulationPanel from './SimulationPanel';
import ReceiptPhotoPanel from './ReceiptPhotoPanel';
import QuickEntryPanel from './QuickEntryPanel';
import ToolCarousel from './ToolCarousel';
import type { Tool } from './ToolCarousel';

type HealthState = 'checking' | 'online' | 'offline';

export default function App() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [savings, setSavings] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<Transaction[] | null>(null);
  const [health, setHealth] = useState<HealthState>('checking');
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [transactionsLoading, setTransactionsLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [transactionsError, setTransactionsError] = useState<string | null>(null);
  const [filters, setFilters] = useState<TransactionFilters>({});
  const [reportRevision, setReportRevision] = useState(0);
  const [chartMonth, setChartMonth] = useState(currentMonthKey);
  const [activeTool, setActiveTool] = useState<Tool | null>(null);
  const transactionRequestId = useRef(0);
  const toolsDisclosureRef = useRef<HTMLDetailsElement>(null);

  const refreshOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    setHealth('checking');

    try {
      const [, nextAccounts, nextSavings] = await Promise.all([
        api.health(),
        api.accounts(),
        api.savings(),
      ]);
      setAccounts(nextAccounts);
      setSavings(nextSavings.savedAmount);
      setHealth('online');
    } catch (error) {
      setOverviewError(getErrorMessage(error));
      setHealth('offline');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const refreshTransactions = useCallback(async (nextFilters: TransactionFilters) => {
    const requestId = ++transactionRequestId.current;
    setTransactionsLoading(true);
    setTransactionsError(null);

    try {
      const nextTransactions = await api.transactions(nextFilters);
      if (requestId === transactionRequestId.current) {
        setTransactions(nextTransactions);
      }
    } catch (error) {
      if (requestId === transactionRequestId.current) {
        setTransactionsError(getErrorMessage(error));
      }
    } finally {
      if (requestId === transactionRequestId.current) {
        setTransactionsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  useEffect(() => {
    void refreshTransactions(filters);
  }, [filters, refreshTransactions]);

  useEffect(() => {
    if (health !== 'offline') return;

    const retry = window.setTimeout(() => {
      void refreshOverview();
      void refreshTransactions(filters);
    }, 5000);

    return () => window.clearTimeout(retry);
  }, [filters, health, refreshOverview, refreshTransactions]);

  const accountTotal =
    accounts === null
      ? null
      : formatCentsBRL(
          accounts.reduce((total, account) => total + decimalToCents(account.currentBalance), 0n),
        );

  async function refreshAfterMutation() {
    await Promise.all([refreshOverview(), refreshTransactions(filters)]);
    setReportRevision((value) => value + 1);
  }

  async function refreshAfterReceipt(date: string) {
    setChartMonth(date.slice(0, 7));
    await refreshAfterMutation();
    document
      .getElementById('month-heading')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function refreshAfterEntry(date: string) {
    setChartMonth(date.slice(0, 7));
    await refreshAfterMutation();
  }

  function openTool(tool: Tool) {
    setActiveTool(tool);
    if (toolsDisclosureRef.current) toolsDisclosureRef.current.open = true;
    window.setTimeout(
      () => document.getElementById('tool-content')?.scrollIntoView({ behavior: 'smooth' }),
      0,
    );
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar" aria-label="Acesso rápido">
        <div className="sidebar-emblem" aria-hidden="true">
          f
        </div>
        <nav className="sidebar-nav">
          <a href="#inicio" className="sidebar-link" aria-label="Ir ao resumo">
            <span aria-hidden="true">◉</span>
            <small>Resumo</small>
          </a>
          <button
            type="button"
            className="sidebar-link"
            onClick={() => {
              const entry = document.getElementById('adicionar');
              if (entry instanceof HTMLDetailsElement) entry.open = true;
              entry?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            <span aria-hidden="true">＋</span>
            <small>Adicionar</small>
          </button>
          <button type="button" className="sidebar-link" onClick={() => openTool('simulation')}>
            <span aria-hidden="true">◇</span>
            <small>Simular</small>
          </button>
        </nav>
      </aside>
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="brand" aria-label="Finance Manager">
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>
              finance<span className="brand-accent">manager</span>
            </span>
          </div>
          <span className="topbar-caption">Visão geral das suas finanças</span>
          <div className={`connection-status connection-status--${health}`} role="status">
            <span className="status-dot" aria-hidden="true" />
            {health === 'online'
              ? 'API conectada'
              : health === 'offline'
                ? 'API indisponível'
                : 'Conectando'}
          </div>
        </div>
      </header>

      <main id="inicio" className="container page-content">
        {overviewError && (
          <div className="alert alert--error overview-alert" role="alert">
            <span>{overviewError}</span>
            <button type="button" className="text-button" onClick={() => void refreshOverview()}>
              Tentar novamente
            </button>
          </div>
        )}

        <MonthlyBoard
          accounts={accounts ?? []}
          onFinancialChange={refreshAfterMutation}
          onExpenseCreated={refreshAfterEntry}
          revision={reportRevision}
          month={chartMonth}
          onMonthChange={setChartMonth}
          savedAmount={savings}
          accountTotal={accountTotal}
          savingsEditor={<SavingsForm amount={savings} onUpdated={setSavings} />}
          quickEntry={<QuickEntryPanel accounts={accounts ?? []} onCreated={refreshAfterEntry} />}
        />

        <section
          id="ferramentas"
          className="feature-sections"
          aria-labelledby="feature-sections-heading"
        >
          <details className="tools-disclosure" ref={toolsDisclosureRef}>
            <summary className="feature-sections-heading">
              <div>
                <span className="eyebrow">FERRAMENTAS</span>
                <h2 id="feature-sections-heading">Mais ações</h2>
                <p>Cartões, boletos, foto de notinha, simulações e contas bancárias.</p>
              </div>
              <span className="tools-disclosure-toggle">Abrir / fechar</span>
            </summary>
            <ToolCarousel active={activeTool} onSelect={setActiveTool} />
            {activeTool && (
              <div id="tool-content" className="tool-content">
                {activeTool === 'receipt' && (
                  <ReceiptPhotoPanel accounts={accounts ?? []} onCreated={refreshAfterReceipt} />
                )}
                {activeTool === 'cards' && (
                  <CardsPanel
                    accounts={accounts ?? []}
                    selectedMonth={chartMonth}
                    onFinancialChange={refreshAfterMutation}
                  />
                )}
                {activeTool === 'bills' && (
                  <BillsPanel
                    accounts={accounts ?? []}
                    selectedMonth={chartMonth}
                    onFinancialChange={refreshAfterMutation}
                  />
                )}
                {activeTool === 'simulation' && <SimulationPanel revision={reportRevision} />}
                {activeTool === 'accounts' && (
                  <div className="workspace-grid">
                    <aside className="side-column" aria-label="Contas bancárias">
                      <section id="contas" className="panel">
                        <div className="panel-heading">
                          <div>
                            <span className="eyebrow">ORGANIZAÇÃO</span>
                            <h2>Minhas contas</h2>
                          </div>
                          {accounts && <span className="count-pill">{accounts.length}</span>}
                        </div>
                        <details className="inline-disclosure account-create-disclosure">
                          <summary>Adicionar conta bancária</summary>
                          <AccountForm onCreated={refreshAfterMutation} />
                        </details>
                        <div className="panel-divider" />
                        {accounts === null ? (
                          <p className="empty-note">
                            {overviewLoading
                              ? 'Carregando contas...'
                              : 'Não foi possível carregar as contas.'}
                          </p>
                        ) : accounts.length === 0 ? (
                          <div className="empty-state compact-empty">
                            <span className="empty-symbol" aria-hidden="true">
                              ▤
                            </span>
                            <p>
                              Você ainda não tem contas. Abra “Adicionar conta bancária” para criar
                              a primeira.
                            </p>
                          </div>
                        ) : (
                          <ul className="account-list">
                            {accounts.map((account) => (
                              <li className="account-item" key={account.id}>
                                <div className="account-avatar" aria-hidden="true">
                                  {account.name.slice(0, 1).toUpperCase()}
                                </div>
                                <div className="account-info">
                                  <strong>{account.name}</strong>
                                  <small>Inicial: {formatBRL(account.openingBalance)}</small>
                                </div>
                                <strong className="account-balance">
                                  {formatBRL(account.currentBalance)}
                                </strong>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </aside>

                    <div className="main-column">
                      <section
                        className="panel transactions-panel"
                        aria-labelledby="transaction-list-heading"
                      >
                        <div className="panel-heading transaction-heading">
                          <div>
                            <span className="eyebrow">HISTÓRICO</span>
                            <h2 id="transaction-list-heading">Lançamentos</h2>
                            <p>Até 50 lançamentos mais recentes para os filtros selecionados.</p>
                          </div>
                          <button
                            type="button"
                            className="button button--quiet"
                            onClick={() => void refreshTransactions(filters)}
                            disabled={transactionsLoading}
                          >
                            Atualizar
                          </button>
                        </div>
                        <TransactionFilterForm accounts={accounts ?? []} onApply={setFilters} />
                        {transactionsError && (
                          <div className="alert alert--error" role="alert">
                            {transactionsError}
                          </div>
                        )}
                        <TransactionList
                          accounts={accounts ?? []}
                          transactions={transactions}
                          loading={transactionsLoading}
                        />
                      </section>
                    </div>
                  </div>
                )}
              </div>
            )}
          </details>
        </section>
        <footer className="footer">Finance Manager · uso local de desenvolvimento</footer>
      </main>
    </div>
  );
}

function AccountForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0,00');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    try {
      const trimmedName = name.trim();
      if (!trimmedName) throw new Error('Informe o nome da conta.');
      if (trimmedName.length > 100) throw new Error('O nome deve ter no máximo 100 caracteres.');
      const amount = normalizeMoneyInput(openingBalance || '0', { allowNegative: true });
      setSubmitting(true);
      await api.createAccount({ name: trimmedName, openingBalance: amount });
      setName('');
      setOpeningBalance('0,00');
      setSuccess('Conta criada com sucesso.');
      await onCreated();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== 'ApiError'
          ? cause.message
          : getErrorMessage(cause),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="stack-form" onSubmit={(event) => void handleSubmit(event)}>
      <label className="field">
        <span>Nome da conta</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Conta corrente"
          maxLength={100}
          required
        />
      </label>
      <label className="field">
        <span>Saldo inicial</span>
        <span className="input-prefix-wrap">
          <span aria-hidden="true">R$</span>
          <input
            value={openingBalance}
            onChange={(event) => setOpeningBalance(event.target.value)}
            inputMode="decimal"
            aria-label="Saldo inicial em reais"
            placeholder="0,00"
          />
        </span>
      </label>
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
      <button className="button button--primary button--full" type="submit" disabled={submitting}>
        {submitting ? 'Criando...' : 'Adicionar conta'}
      </button>
    </form>
  );
}

function SavingsForm({
  amount,
  onUpdated,
}: {
  amount: string | null;
  onUpdated: (amount: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (amount !== null) setDraft(amount.replace('.', ','));
  }, [amount]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    try {
      const normalized = normalizeMoneyInput(draft);
      setSubmitting(true);
      const updated = await api.updateSavings(normalized);
      onUpdated(updated.savedAmount);
      setSuccess('Valor guardado atualizado.');
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== 'ApiError'
          ? cause.message
          : getErrorMessage(cause),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="stack-form" onSubmit={(event) => void handleSubmit(event)}>
      <label className="field">
        <span>Total guardado</span>
        <span className="input-prefix-wrap">
          <span aria-hidden="true">R$</span>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            inputMode="decimal"
            aria-label="Total guardado em reais"
            placeholder="0,00"
            disabled={amount === null}
            required
          />
        </span>
      </label>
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
      <button
        className="button button--outline button--full"
        type="submit"
        disabled={submitting || amount === null}
      >
        {submitting ? 'Salvando...' : 'Salvar valor guardado'}
      </button>
    </form>
  );
}

function TransactionFilterForm({
  accounts,
  onApply,
}: {
  accounts: Account[];
  onApply: (filters: TransactionFilters) => void;
}) {
  const [accountId, setAccountId] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    try {
      if (from && to && from > to)
        throw new Error('A data final deve ser igual ou posterior à data inicial.');
      onApply({
        ...(accountId ? { accountId } : {}),
        ...(type ? { type: type as TransactionType } : {}),
        ...(from ? { from: localDayToIso(from, false) } : {}),
        ...(to ? { to: localDayToIso(to, true) } : {}),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível aplicar os filtros.');
    }
  }

  function clearFilters() {
    setAccountId('');
    setType('');
    setFrom('');
    setTo('');
    setError(null);
    onApply({});
  }

  return (
    <form className="filter-form" onSubmit={handleSubmit}>
      <label className="field">
        <span>Conta</span>
        <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
          <option value="">Todas as contas</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Tipo</span>
        <select value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">Todos</option>
          <option value="INCOME">Entradas</option>
          <option value="EXPENSE">Saídas</option>
        </select>
      </label>
      <label className="field">
        <span>De</span>
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label className="field">
        <span>Até</span>
        <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      <div className="filter-actions">
        <button type="submit" className="button button--filter">
          Filtrar
        </button>
        <button type="button" className="text-button" onClick={clearFilters}>
          Limpar
        </button>
      </div>
      {error && (
        <p className="form-message form-message--error filter-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function TransactionList({
  accounts,
  transactions,
  loading,
}: {
  accounts: Account[];
  transactions: Transaction[] | null;
  loading: boolean;
}) {
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  if (loading) return <p className="empty-note transaction-loading">Carregando lançamentos...</p>;
  if (transactions === null)
    return (
      <p className="empty-note transaction-loading">Não foi possível carregar os lançamentos.</p>
    );
  if (transactions.length === 0) {
    return (
      <div className="empty-state transaction-empty">
        <span className="empty-symbol" aria-hidden="true">
          ↗
        </span>
        <h3>Nenhum lançamento encontrado</h3>
        <p>Registre sua primeira entrada ou saída, ou ajuste os filtros acima.</p>
      </div>
    );
  }

  return (
    <div className="transaction-list">
      <div className="transaction-list-header" aria-hidden="true">
        <span>Lançamento</span>
        <span>Conta</span>
        <span>Valor</span>
      </div>
      <ul>
        {transactions.map((transaction) => (
          <li className="transaction-item" key={transaction.id}>
            <div
              className={`transaction-avatar ${transaction.type === 'INCOME' ? 'transaction-avatar--income' : 'transaction-avatar--expense'}`}
              aria-hidden="true"
            >
              {transaction.type === 'INCOME' ? '↙' : '↗'}
            </div>
            <div className="transaction-main">
              <strong>{transaction.description}</strong>
              <small>
                {transaction.type === 'INCOME' ? 'Entrada' : 'Saída'} ·{' '}
                {formatDateTime(transaction.occurredAt)}
              </small>
            </div>
            <span className="transaction-account">
              {transaction.accountId === null
                ? 'Sem conta vinculada'
                : (accountNames.get(transaction.accountId) ?? 'Conta não encontrada')}
            </span>
            <strong
              className={`transaction-amount ${transaction.type === 'INCOME' ? 'transaction-amount--income' : 'transaction-amount--expense'}`}
            >
              {transaction.type === 'INCOME' ? '+' : '−'} {formatBRL(transaction.amount)}
            </strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
