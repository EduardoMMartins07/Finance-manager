export type TransactionType = 'INCOME' | 'EXPENSE';

export interface Account {
  id: string;
  name: string;
  openingBalance: string;
  currentBalance: string;
}

export interface Transaction {
  id: string;
  accountId: string | null;
  type: TransactionType;
  description: string;
  amount: string;
  occurredAt: string;
}

export type ExpenseOrigin =
  { type: 'ACCOUNT'; accountId: string } | { type: 'BOLETO' } | { type: 'CARD'; cardId: string };

export interface EditableExpense {
  id: string;
  kind: 'DIRECT' | 'BILL' | 'PLAN' | 'CARD';
  description: string;
  amount: string;
  monthAmount: string;
  installmentCount: number;
  minimumInstallments: number;
  date: string;
  purchaseDate: string | null;
  originType: ExpenseOrigin['type'];
  accountId: string | null;
  cardId: string | null;
  paymentLabel: string;
  sourceName: string | null;
  lockedReason: string | null;
}

export interface Savings {
  savedAmount: string;
}

export interface Income {
  id: string;
  description: string;
  amount: string;
  occurredAt: string;
  occurrenceDate: string;
  accountId: string | null;
  isRecurring: boolean;
  isProjection: boolean;
}

export interface IncomeInput {
  description: string;
  amount: string;
  date: string;
  occurredAt: string;
  isRecurring: boolean;
  accountId: string | null;
}

export interface MonthlyReport {
  income: string;
  expenses: string;
  remaining: string;
  cardInvoices: string;
  bills: string;
  otherExpenses: string;
  expenseSources: MonthlyExpenseSource[];
  recentExpenses: RecentExpense[];
}

export interface RecentExpense extends MonthlyExpenseSource {
  date: string;
  dateLabel: string;
  detail: string | null;
}

export interface MonthlyExpenseSource {
  id: string;
  kind: 'CARD' | 'BOLETO' | 'BILL' | 'DIRECT';
  label: string;
  amount: string;
  date: string | null;
}

export interface SimulatedExpense {
  id: string;
  description: string;
  source: string | null;
  month: string;
  installmentNumber: number;
  installmentCount: number;
  amount: string;
}

export interface CreditCard {
  id: string;
  name: string;
  closingDay: number;
  dueDay: number;
}

export interface CardInvoiceItem {
  id: string;
  purchaseId: string;
  description: string;
  amount: string;
  purchasedAt: string;
  installmentNumber: number;
  installmentCount: number;
  source: 'MANUAL' | 'PDF';
}

export interface CardInvoice {
  card: CreditCard;
  month: string;
  dueDate: string;
  total: string;
  paid: boolean;
  payment: { amount: string; paidAt: string; accountName: string } | null;
  items: CardInvoiceItem[];
}

export interface ImportRow {
  description: string;
  amount: string;
  purchasedAt: string;
  installmentNumber: number;
  installmentCount: number;
  allowDuplicate?: boolean;
}

export interface Bill {
  id: string;
  description: string;
  kind: 'BOLETO' | 'OTHER';
  amount: string;
  dueDate: string;
  paidAt: string | null;
  paymentAccountName: string | null;
  purchaseDate: string | null;
  installmentGroupId: string | null;
  plannedAccountId: string | null;
  plannedAccountName: string | null;
}

export interface TransactionFilters {
  accountId?: string;
  type?: TransactionType;
  from?: string;
  to?: string;
}

interface ValidationDetail {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: ValidationDetail[] = [],
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  const headers = new Headers(options?.headers);
  if (options?.body != null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error = isErrorPayload(payload) ? payload : null;
    throw new ApiError(response.status, error?.error ?? 'HTTP_ERROR', error?.details ?? []);
  }

  return payload as T;
}

function isErrorPayload(value: unknown): value is { error: string; details?: ValidationDetail[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'string'
  );
}

export function getErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return 'Ocorreu um erro inesperado. Tente novamente.';
  }

  switch (error.code) {
    case 'INCOME_NOT_FOUND':
      return 'Entrada não encontrada. Atualize a lista e tente novamente.';
    case 'PARTIAL_PURCHASE_ORIGIN_LOCKED':
      return 'Esta importação começa em uma parcela intermediária. Você pode transferi-la para outro cartão, mantendo somente as parcelas registradas.';
    case 'EXPENSE_NOT_FOUND':
      return 'Gasto não encontrado. Atualize a lista e tente novamente.';
    case 'EXPENSE_CHANGED':
      return 'Este gasto foi alterado durante a operação. Atualize a lista e tente novamente.';
    case 'NETWORK_ERROR':
      return 'Não foi possível conectar à API. Verifique se ela está em execução.';
    case 'ACCOUNT_NAME_ALREADY_EXISTS':
      return 'Já existe uma conta com esse nome.';
    case 'ACCOUNT_NOT_FOUND':
      return 'Conta não encontrada. Atualize a página e escolha outra conta.';
    case 'UNAUTHENTICATED':
      return 'A API não reconheceu o usuário local.';
    case 'CARD_NAME_ALREADY_EXISTS':
      return 'Já existe um cartão com esse nome.';
    case 'CARD_NOT_FOUND':
      return 'Cartão não encontrado. Atualize a página.';
    case 'INVOICE_ALREADY_PAID':
      return 'Esta fatura já foi paga. Não é possível alterar suas compras.';
    case 'EMPTY_INVOICE':
      return 'Esta fatura não tem compras para pagar.';
    case 'BILL_NOT_FOUND':
      return 'Conta a pagar não encontrada. Atualize a página.';
    case 'BILL_ALREADY_PAID':
      return 'Esta conta já foi paga e não pode ser alterada.';
    case 'PLAN_ACCOUNT_MISMATCH':
      return 'Esta parcela está vinculada a outra conta bancária.';
    case 'INSTALLMENT_TARGET_LOCKED':
      return 'O tipo de pagamento desta parcela já está vinculado ao plano.';
    case 'DUPLICATE_IMPORT_ROWS':
      return 'Algumas linhas já foram importadas. Revise as duplicatas na prévia.';
    case 'INVALID_DATE':
      return 'Informe uma data de compra válida.';
    case 'INVALID_PURCHASE':
      return 'Revise a data, o valor e o número de parcelas da compra.';
    case 'INVALID_INSTALLMENTS':
      return 'Revise o valor, a data e o número de parcelas.';
    case 'VALIDATION_ERROR':
      return error.details.length > 0
        ? `A API rejeitou os dados: ${error.details.map(({ field, message }) => `${field || 'campo'}: ${message}`).join('; ')}`
        : 'A API rejeitou os dados. Confira os campos e tente novamente.';
    default:
      if (error.status >= 500) {
        return 'A API não está disponível no momento. Verifique se ela e o banco de dados estão em execução.';
      }
      return `Não foi possível concluir a operação (HTTP ${error.status}). Tente novamente.`;
  }
}

export const api = {
  incomes: (month: string, from: string, to: string) =>
    request<Income[]>(`/incomes?${new URLSearchParams({ month, from, to })}`),
  createIncome: (body: IncomeInput) =>
    request<{ id: string }>('/incomes', { method: 'POST', body: JSON.stringify(body) }),
  updateIncome: (id: string, body: IncomeInput) =>
    request<void>(`/incomes/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteIncome: (id: string) => request<void>(`/incomes/${id}`, { method: 'DELETE' }),
  expenses: (month: string, from: string, to: string) =>
    request<EditableExpense[]>(`/expenses?${new URLSearchParams({ month, from, to })}`),
  updateExpense: (
    kind: EditableExpense['kind'],
    id: string,
    body: {
      description: string;
      amount: string;
      installmentCount: number;
      date?: string;
      occurredAt?: string;
      origin?: ExpenseOrigin;
    },
  ) => request<void>(`/expenses/${kind}/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteExpense: (kind: EditableExpense['kind'], id: string) =>
    request<void>(`/expenses/${kind}/${id}`, { method: 'DELETE' }),
  health: () => request<{ status: string; database: string }>('/health'),
  accounts: () => request<Account[]>('/accounts'),
  createAccount: (body: { name: string; openingBalance: string }) =>
    request<Account>('/accounts', { method: 'POST', body: JSON.stringify(body) }),
  transactions: (filters: TransactionFilters) => {
    const query = new URLSearchParams({ limit: '50' });
    if (filters.accountId) query.set('accountId', filters.accountId);
    if (filters.type) query.set('type', filters.type);
    if (filters.from) query.set('from', filters.from);
    if (filters.to) query.set('to', filters.to);
    return request<Transaction[]>(`/transactions?${query.toString()}`);
  },
  createTransaction: (body: {
    accountId?: string;
    type: TransactionType;
    description: string;
    amount: string;
    occurredAt: string;
  }) => request<Transaction>('/transactions', { method: 'POST', body: JSON.stringify(body) }),
  savings: () => request<Savings>('/savings'),
  updateSavings: (amount: string) =>
    request<Savings>('/savings', { method: 'PUT', body: JSON.stringify({ amount }) }),
  monthlyReport: (month: string, from: string, to: string) => {
    const query = new URLSearchParams({ month, from, to });
    return request<MonthlyReport>(`/reports/monthly?${query.toString()}`);
  },
  simulations: (month: string) =>
    request<SimulatedExpense[]>(`/simulations?${new URLSearchParams({ month })}`),
  createSimulation: (body: {
    description: string;
    totalAmount: string;
    startMonth: string;
    installmentCount: number;
    source?: string;
  }) => request<{ id: string }>('/simulations', { method: 'POST', body: JSON.stringify(body) }),
  deleteSimulation: (id: string) => request<void>(`/simulations/${id}`, { method: 'DELETE' }),
  cards: () => request<CreditCard[]>('/cards'),
  createCard: (body: { name: string; closingDay: number; dueDay: number }) =>
    request<CreditCard>('/cards', { method: 'POST', body: JSON.stringify(body) }),
  invoice: (cardId: string, month: string) =>
    request<CardInvoice>(`/cards/${cardId}/invoices/${month}`),
  createCardPurchase: (
    cardId: string,
    body: { description: string; amount: string; purchasedAt: string; installmentCount: number },
  ) =>
    request<{ id: string; firstInvoiceMonth: string }>(`/cards/${cardId}/purchases`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteCardPurchase: (cardId: string, purchaseId: string) =>
    request<void>(`/cards/${cardId}/purchases/${purchaseId}`, { method: 'DELETE' }),
  payInvoice: (cardId: string, month: string, accountId: string) =>
    request<{ amount: string; paidAt: string }>(`/cards/${cardId}/invoices/${month}/pay`, {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    }),
  previewImport: (cardId: string, invoiceMonth: string, rows: ImportRow[]) =>
    request<{ duplicates: boolean[] }>(`/cards/${cardId}/import/preview`, {
      method: 'POST',
      body: JSON.stringify({ invoiceMonth, rows }),
    }),
  importRows: (cardId: string, invoiceMonth: string, rows: ImportRow[]) =>
    request<{ imported: number }>(`/cards/${cardId}/import`, {
      method: 'POST',
      body: JSON.stringify({ invoiceMonth, rows }),
    }),
  bills: (month: string) => request<Bill[]>(`/bills?${new URLSearchParams({ month })}`),
  createBill: (body: {
    description: string;
    kind: Bill['kind'];
    amount: string;
    dueDate: string;
    purchaseDate?: string;
  }) => request<Bill>('/bills', { method: 'POST', body: JSON.stringify(body) }),
  createBillInstallments: (body: {
    description: string;
    totalAmount: string;
    installmentCount: number;
    target: 'ACCOUNT' | 'BOLETO';
    accountId?: string;
    purchaseDate?: string;
    firstDueDate?: string;
  }) =>
    request<{
      purchaseDate: string;
      firstDueDate: string;
      target: 'ACCOUNT' | 'BOLETO';
      accountName: string | null;
      installments: { description: string; amount: string; dueDate: string }[];
    }>('/bills/installments', { method: 'POST', body: JSON.stringify(body) }),
  updateBill: (
    id: string,
    body: {
      description: string;
      kind: Bill['kind'];
      amount: string;
      dueDate: string;
      purchaseDate?: string;
    },
  ) => request<Bill>(`/bills/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteBill: (id: string) => request<void>(`/bills/${id}`, { method: 'DELETE' }),
  payBill: (id: string, accountId: string) =>
    request<Bill>(`/bills/${id}/pay`, { method: 'POST', body: JSON.stringify({ accountId }) }),
};
