import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account, CardInvoice, CreditCard, ImportRow } from './api';
import { formatDateOnly, formatMonth, shiftMonth, todayDateOnly } from './dates';
import { formatBRL, normalizeMoneyInput } from './money';
import type { InvoicePdfRow } from './invoicePdf';

interface PreviewRow extends InvoicePdfRow {
  selected: boolean;
  duplicate: boolean;
}

export default function CardsPanel({
  accounts,
  onFinancialChange,
  selectedMonth,
}: {
  accounts: Account[];
  onFinancialChange: () => Promise<void>;
  selectedMonth: string;
}) {
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [cardId, setCardId] = useState('');
  const [month, setMonth] = useState(selectedMonth);
  const [invoice, setInvoice] = useState<CardInvoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [cardName, setCardName] = useState('');
  const [closingDay, setClosingDay] = useState(25);
  const [dueDay, setDueDay] = useState(5);
  const [purchaseDescription, setPurchaseDescription] = useState('');
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayDateOnly);
  const [installments, setInstallments] = useState(1);
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewRows, setPreviewRows] = useState<PreviewRow[] | null>(null);
  const [previewMonth, setPreviewMonth] = useState('');
  const [previewFile, setPreviewFile] = useState('');
  const [declaredTotal, setDeclaredTotal] = useState<string | null>(null);
  const [parsedTotal, setParsedTotal] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);

  const selectedCardId = cards.some((card) => card.id === cardId) ? cardId : (cards[0]?.id ?? '');
  const selectedCard = cards.find((card) => card.id === selectedCardId);
  const selectedPaymentAccount = accounts.some((account) => account.id === paymentAccountId)
    ? paymentAccountId
    : (accounts[0]?.id ?? '');

  useEffect(() => {
    setMonth(selectedMonth);
  }, [selectedMonth]);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      setCards(await api.cards());
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadInvoice = useCallback(async (id: string, selectedMonth: string) => {
    if (!id) {
      setInvoice(null);
      return;
    }
    setInvoiceLoading(true);
    try {
      setInvoice(await api.invoice(id, selectedMonth));
      setError(null);
    } catch (cause) {
      setInvoice(null);
      setError(getErrorMessage(cause));
    } finally {
      setInvoiceLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);
  useEffect(() => {
    void loadInvoice(selectedCardId, month);
  }, [loadInvoice, month, selectedCardId]);

  async function createCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      const card = await api.createCard({ name: cardName.trim(), closingDay, dueDay });
      setCardName('');
      setCards((current) => [...current, card].sort((a, b) => a.name.localeCompare(b.name)));
      setCardId(card.id);
      setSuccess('Cartão cadastrado.');
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function createPurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    if (!selectedCardId) return;
    try {
      setBusy(true);
      const result = await api.createCardPurchase(selectedCardId, {
        description: purchaseDescription.trim(),
        amount: normalizeMoneyInput(purchaseAmount, { allowZero: false }),
        purchasedAt: purchaseDate,
        installmentCount: installments,
      });
      setPurchaseDescription('');
      setPurchaseAmount('');
      setInstallments(1);
      setMonth(result.firstInvoiceMonth);
      await loadInvoice(selectedCardId, result.firstInvoiceMonth);
      await onFinancialChange();
      setSuccess('Compra adicionada às faturas correspondentes.');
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

  async function payInvoice() {
    if (!selectedCardId || !selectedPaymentAccount || !invoice) return;
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      await api.payInvoice(selectedCardId, month, selectedPaymentAccount);
      await loadInvoice(selectedCardId, month);
      await onFinancialChange();
      setSuccess('Fatura paga. A saída foi registrada na conta escolhida.');
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function removePurchase(purchaseId: string) {
    if (!selectedCardId) return;
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      await api.deleteCardPurchase(selectedCardId, purchaseId);
      await loadInvoice(selectedCardId, month);
      await onFinancialChange();
      setSuccess('Compra e parcelas futuras removidas.');
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function selectPdf(file: File | undefined) {
    if (!file || !selectedCardId) return;
    setError(null);
    setSuccess(null);
    setPreviewRows(null);
    try {
      setBusy(true);
      const { parseInvoicePdf } = await import('./invoicePdf');
      const parsed = await parseInvoicePdf(file);
      const duplicateResult = await api.previewImport(
        selectedCardId,
        parsed.suggestedMonth,
        parsed.rows.map(toImportRow),
      );
      setPreviewRows(
        parsed.rows.map((row, index) => ({
          ...row,
          duplicate: duplicateResult.duplicates[index] ?? false,
          selected: !(duplicateResult.duplicates[index] ?? false),
        })),
      );
      setPreviewMonth(parsed.suggestedMonth);
      setPreviewFile(file.name);
      setDeclaredTotal(parsed.declaredTotal);
      setParsedTotal(parsed.parsedTotal);
      setWarnings(parsed.warnings);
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

  async function importPdfRows() {
    if (!selectedCardId || !previewRows) return;
    const chosen = previewRows.filter((row) => row.selected);
    if (chosen.length === 0) {
      setError('Selecione pelo menos uma linha para importar.');
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      setBusy(true);
      const normalized = chosen.map((row) => ({
        ...toImportRow(row),
        amount: normalizeMoneyInput(row.amount, { allowZero: false }),
        allowDuplicate: row.duplicate,
      }));
      const check = await api.previewImport(selectedCardId, previewMonth, normalized);
      if (check.duplicates.some((duplicate, index) => duplicate && !chosen[index]?.duplicate)) {
        const duplicateIds = new Set(
          chosen.filter((_, index) => check.duplicates[index]).map((row) => row.id),
        );
        setPreviewRows(
          (current) =>
            current?.map((row) =>
              duplicateIds.has(row.id) ? { ...row, duplicate: true, selected: false } : row,
            ) ?? null,
        );
        throw new Error(
          'Encontrei novas possíveis duplicatas. Revise e selecione novamente se quiser importá-las.',
        );
      }
      const result = await api.importRows(selectedCardId, previewMonth, normalized);
      setMonth(previewMonth);
      await loadInvoice(selectedCardId, previewMonth);
      await onFinancialChange();
      setPreviewRows(null);
      setSuccess(`${result.imported} linha(s) importada(s) para a fatura.`);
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

  return (
    <div className="feature-stack">
      <div className="feature-heading">
        <span className="eyebrow">CARTÕES DE CRÉDITO</span>
        <h2>Faturas em um só lugar</h2>
        <p>Cadastre cartões, lance compras e acompanhe parcelas mês a mês.</p>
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
              <span className="eyebrow">COMECE AQUI</span>
              <h2>Meus cartões</h2>
            </div>
          </div>
          {loading ? (
            <p className="empty-note">Carregando cartões...</p>
          ) : cards.length === 0 ? (
            <p className="empty-note">Nenhum cartão cadastrado.</p>
          ) : (
            <div className="card-pills" role="group" aria-label="Selecionar cartão">
              {cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  className={`card-pill ${selectedCardId === card.id ? 'is-selected' : ''}`}
                  onClick={() => {
                    setCardId(card.id);
                    setPreviewRows(null);
                  }}
                >
                  {card.name}
                </button>
              ))}
            </div>
          )}
          <details className="inline-disclosure">
            <summary>Adicionar cartão</summary>
            <form className="stack-form" onSubmit={(event) => void createCard(event)}>
              <label className="field">
                <span>Nome para identificar</span>
                <input
                  value={cardName}
                  onChange={(event) => setCardName(event.target.value)}
                  placeholder="Ex.: Cartão principal"
                  maxLength={100}
                  required
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Dia do fechamento</span>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={closingDay}
                    onChange={(event) => setClosingDay(Number(event.target.value))}
                    required
                  />
                </label>
                <label className="field">
                  <span>Dia do vencimento</span>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={dueDay}
                    onChange={(event) => setDueDay(Number(event.target.value))}
                    required
                  />
                </label>
              </div>
              <button className="button button--primary button--full" type="submit" disabled={busy}>
                Cadastrar cartão
              </button>
            </form>
          </details>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">COMPRAS</span>
              <h2>Novo gasto no cartão</h2>
            </div>
          </div>
          {selectedCard ? (
            <p className="panel-description">
              {selectedCard.name} · fecha dia {selectedCard.closingDay} · vence dia{' '}
              {selectedCard.dueDay}
            </p>
          ) : (
            <p className="empty-note">Cadastre um cartão para lançar gastos.</p>
          )}
          <details className="inline-disclosure">
            <summary>Registrar compra</summary>
            <form className="stack-form" onSubmit={(event) => void createPurchase(event)}>
              <label className="field">
                <span>Descrição</span>
                <input
                  value={purchaseDescription}
                  onChange={(event) => setPurchaseDescription(event.target.value)}
                  placeholder="Ex.: Compra no mercado"
                  maxLength={200}
                  required
                  disabled={!selectedCard}
                />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Valor total da compra</span>
                  <input
                    inputMode="decimal"
                    value={purchaseAmount}
                    onChange={(event) => setPurchaseAmount(event.target.value)}
                    placeholder="0,00"
                    required
                    disabled={!selectedCard}
                  />
                </label>
                <label className="field">
                  <span>Data da compra</span>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={(event) => setPurchaseDate(event.target.value)}
                    required
                    disabled={!selectedCard}
                  />
                </label>
              </div>
              <label className="field">
                <span>Quantidade de parcelas</span>
                <input
                  type="number"
                  min="1"
                  max="36"
                  value={installments}
                  onChange={(event) => setInstallments(Number(event.target.value))}
                  required
                  disabled={!selectedCard}
                />
              </label>
              <button
                className="button button--primary button--full"
                type="submit"
                disabled={busy || !selectedCard}
              >
                Adicionar à fatura
              </button>
            </form>
          </details>
        </section>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">FATURA MENSAL</span>
            <h2>{selectedCard ? selectedCard.name : 'Selecione um cartão'}</h2>
          </div>
          <div className="month-controls">
            <button
              type="button"
              className="month-arrow"
              aria-label="Fatura anterior"
              onClick={() => setMonth((value) => shiftMonth(value, -1))}
            >
              ‹
            </button>
            <strong className="month-title">{formatMonth(month)}</strong>
            <button
              type="button"
              className="month-arrow"
              aria-label="Próxima fatura"
              onClick={() => setMonth((value) => shiftMonth(value, 1))}
            >
              ›
            </button>
          </div>
        </div>
        {invoiceLoading ? (
          <p className="empty-note">Carregando fatura...</p>
        ) : invoice ? (
          <>
            <div className="invoice-summary">
              <div>
                <span>Total da fatura</span>
                <strong>{formatBRL(invoice.total)}</strong>
              </div>
              <div>
                <span>Vencimento</span>
                <strong>{formatDateOnly(invoice.dueDate)}</strong>
              </div>
              <div>
                <span>Situação</span>
                <strong className={invoice.paid ? 'paid-text' : ''}>
                  {invoice.paid ? 'Paga' : 'Em aberto'}
                </strong>
              </div>
            </div>
            {invoice.paid && invoice.payment && (
              <p className="form-hint">
                Paga em {new Date(invoice.payment.paidAt).toLocaleDateString('pt-BR')} pela conta{' '}
                {invoice.payment.accountName}.
              </p>
            )}
            {invoice.items.length === 0 ? (
              <p className="empty-note invoice-empty">Sem compras nesta fatura.</p>
            ) : (
              <ul className="simple-list">
                {invoice.items.map((item) => (
                  <li key={item.id}>
                    <div>
                      <strong>{item.description}</strong>
                      <small>
                        {formatDateOnly(item.purchasedAt)} · {item.installmentNumber}/
                        {item.installmentCount} · {item.source === 'PDF' ? 'importada' : 'manual'}
                      </small>
                    </div>
                    <strong>{formatBRL(item.amount)}</strong>
                    {!invoice.paid && (
                      <button
                        type="button"
                        className="text-button"
                        title="Remove esta compra e suas parcelas futuras"
                        onClick={() => void removePurchase(item.purchaseId)}
                        disabled={busy}
                      >
                        Excluir compra
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!invoice.paid && invoice.items.length > 0 && (
              <div className="payment-bar">
                <label className="field">
                  <span>Pagar com a conta</span>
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
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => void payInvoice()}
                  disabled={busy || !selectedPaymentAccount}
                >
                  Marcar fatura como paga
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="empty-note">Selecione um cartão para ver a fatura.</p>
        )}
      </section>

      <details className="panel inline-panel">
        <summary>
          <strong>Importar fatura em PDF</strong>
          <small>Leia e revise cada compra antes de salvar</small>
          <span aria-hidden="true">⌄</span>
        </summary>
        <div className="inline-disclosure-body">
          <label className="field file-field">
            <span>Arquivo PDF do Sicoob</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={!selectedCard || busy}
              onChange={(event) => void selectPdf(event.target.files?.[0])}
            />
          </label>
          <p className="form-hint">
            O PDF é lido neste navegador. Apenas as linhas selecionadas são enviadas para sua API
            local.
          </p>
          {previewRows && (
            <div className="pdf-preview">
              <div className="pdf-preview-heading">
                <div>
                  <strong>{previewFile}</strong>
                  <small>{previewRows.length} linha(s) encontradas</small>
                </div>
                <label className="field">
                  <span>Mês da fatura</span>
                  <input
                    type="month"
                    value={previewMonth}
                    onChange={(event) => setPreviewMonth(event.target.value)}
                  />
                </label>
              </div>
              <div className="invoice-summary">
                <div>
                  <span>Total no PDF</span>
                  <strong>{declaredTotal ? formatBRL(declaredTotal) : 'Não identificado'}</strong>
                </div>
                <div>
                  <span>Soma encontrada</span>
                  <strong>{formatBRL(parsedTotal)}</strong>
                </div>
                <div>
                  <span>Selecionadas</span>
                  <strong>{previewRows.filter((row) => row.selected).length}</strong>
                </div>
              </div>
              {warnings.map((warning) => (
                <p className="form-message form-message--error" key={warning}>
                  {warning}
                </p>
              ))}
              <p className="form-hint">
                Linhas marcadas como possível duplicata ficam desmarcadas. Você pode selecioná-las
                se forem compras diferentes.
              </p>
              <div className="preview-list">
                {previewRows.map((row) => (
                  <div
                    className={`preview-row ${row.duplicate ? 'preview-row--duplicate' : ''}`}
                    key={row.id}
                  >
                    <label className="preview-check">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(event) =>
                          setPreviewRows(
                            (current) =>
                              current?.map((item) =>
                                item.id === row.id
                                  ? { ...item, selected: event.target.checked }
                                  : item,
                              ) ?? null,
                          )
                        }
                      />
                      <span>{row.duplicate ? 'Possível duplicata' : 'Importar'}</span>
                    </label>
                    <label className="field">
                      <span>Descrição</span>
                      <input
                        value={row.description}
                        maxLength={200}
                        onChange={(event) =>
                          updatePreviewRow(row.id, { description: event.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Valor da parcela</span>
                      <input
                        inputMode="decimal"
                        value={row.amount.replace('.', ',')}
                        onChange={(event) =>
                          updatePreviewRow(row.id, { amount: event.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Data</span>
                      <input
                        type="date"
                        value={row.purchasedAt}
                        onChange={(event) =>
                          updatePreviewRow(row.id, { purchasedAt: event.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Parcela atual</span>
                      <input
                        type="number"
                        min="1"
                        max="36"
                        value={row.installmentNumber}
                        onChange={(event) =>
                          updatePreviewRow(row.id, {
                            installmentNumber: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label className="field">
                      <span>Total parcelas</span>
                      <input
                        type="number"
                        min="1"
                        max="36"
                        value={row.installmentCount}
                        onChange={(event) =>
                          updatePreviewRow(row.id, { installmentCount: Number(event.target.value) })
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
              <div className="preview-actions">
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setPreviewRows(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="button button--primary"
                  disabled={busy}
                  onClick={() => void importPdfRows()}
                >
                  {busy ? 'Importando...' : 'Importar linhas selecionadas'}
                </button>
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );

  function updatePreviewRow(id: string, change: Partial<PreviewRow>) {
    setPreviewRows(
      (current) => current?.map((row) => (row.id === id ? { ...row, ...change } : row)) ?? null,
    );
  }
}

function toImportRow(row: InvoicePdfRow): ImportRow {
  return {
    description: row.description,
    amount: row.amount,
    purchasedAt: row.purchasedAt,
    installmentNumber: row.installmentNumber,
    installmentCount: row.installmentCount,
  };
}
