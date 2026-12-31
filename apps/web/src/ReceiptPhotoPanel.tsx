import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, getErrorMessage } from './api';
import type { Account } from './api';
import { localDateTimeToIso, todayDateOnly } from './dates';
import { normalizeMoneyInput } from './money';
import type { ReceiptReading } from './receiptOcr';

export default function ReceiptPhotoPanel({
  accounts,
  onCreated,
}: {
  accounts: Account[];
  onCreated: (date: string) => Promise<void>;
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [reading, setReading] = useState<ReceiptReading | null>(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('Compra da notinha');
  const [date, setDate] = useState(todayDateOnly);
  const [accountId, setAccountId] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const selectedAccount = accounts.some((account) => account.id === accountId)
    ? accountId
    : (accounts[0]?.id ?? '');

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  async function selectPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setSuccess(null);
    if (!file.type.startsWith('image/')) {
      setError('Escolha uma foto em formato de imagem. JPEG, PNG ou WebP funcionam melhor.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('A foto deve ter no máximo 15 MB.');
      return;
    }

    setImageUrl(URL.createObjectURL(file));
    setReading(null);
    setAmount('');
    setDescription('Compra da notinha');
    setDate(todayDateOnly());
    setProgress(0);
    setLoading(true);
    try {
      const { recognizeReceipt } = await import('./receiptOcr');
      const result = await recognizeReceipt(file, (value) => {
        if (Number.isFinite(value)) setProgress(Math.max(0, Math.min(100, value)));
      });
      setReading(result);
      if (result.amount) setAmount(result.amount.replace('.', ','));
      if (result.date) setDate(result.date);
      setDescription(result.description);
      if (!result.amount)
        setError('Não encontrei o total na foto. Informe o valor antes de salvar.');
    } catch {
      setError(
        'Não foi possível ler a foto. Você pode preencher os dados manualmente ou escolher outra imagem.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function saveExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      if (!selectedAccount)
        throw new Error('Cadastre uma conta bancária antes de salvar a notinha.');
      const trimmedDescription = description.trim();
      if (!trimmedDescription) throw new Error('Informe uma descrição para o gasto.');
      if (trimmedDescription.length > 200)
        throw new Error('A descrição deve ter no máximo 200 caracteres.');
      if (date > todayDateOnly()) throw new Error('A data da notinha não pode ser futura.');
      const normalizedAmount = normalizeMoneyInput(amount, { allowZero: false });
      const occurredAt = localDateTimeToIso(`${date}T12:00`);
      setSaving(true);
      await api.createTransaction({
        accountId: selectedAccount,
        type: 'EXPENSE',
        description: trimmedDescription,
        amount: normalizedAmount,
        occurredAt,
      });
      await onCreated(date);
      setImageUrl(null);
      setReading(null);
      setAmount('');
      setDescription('Compra da notinha');
      setDate(todayDateOnly());
      setFileInputKey((value) => value + 1);
      setSuccess('Despesa registrada. O saldo e o gráfico do mês foram atualizados.');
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
    <div className="receipt-layout">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">LEITURA DA FOTO</span>
            <h2>Adicionar notinha</h2>
            <p>Fotografe ou escolha uma imagem legível.</p>
          </div>
        </div>
        <label className="field file-field">
          <span>Foto da notinha</span>
          <input
            key={fileInputKey}
            type="file"
            accept="image/*"
            disabled={loading || saving}
            onChange={(event) => void selectPhoto(event.target.files?.[0])}
          />
        </label>
        <p className="form-hint">
          A foto é lida no navegador e não fica armazenada no app. Na primeira leitura, o idioma do
          leitor pode precisar ser baixado.
        </p>
        {imageUrl && (
          <div className="receipt-image-wrap">
            <img src={imageUrl} alt="Prévia da notinha selecionada" />
          </div>
        )}
        {loading && (
          <p className="form-message" role="status" aria-live="polite">
            Lendo a foto... {progress > 0 ? `${progress}%` : 'aguarde'}
          </p>
        )}
        {reading && (
          <p className="form-hint" role="status">
            {reading.amountConfidence === 'total'
              ? 'Total identificado na notinha.'
              : reading.amountConfidence === 'suggested'
                ? 'Valor sugerido pela leitura. Confira antes de salvar.'
                : 'Total não identificado. Digite o valor abaixo.'}
          </p>
        )}
        {reading?.text && (
          <details className="inline-disclosure">
            <summary>Ver texto reconhecido</summary>
            <pre className="receipt-ocr-text">{reading.text}</pre>
          </details>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">CONFIRA E SALVE</span>
            <h2>Dados do gasto</h2>
            <p>Revise o valor antes de incluí-lo no gráfico.</p>
          </div>
        </div>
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
        <form className="stack-form receipt-form" onSubmit={(event) => void saveExpense(event)}>
          <label className="field">
            <span>Valor total</span>
            <span className="input-prefix-wrap">
              <span aria-hidden="true">R$</span>
              <input
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                disabled={loading}
                required
              />
            </span>
          </label>
          <label className="field">
            <span>Descrição</span>
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={200}
              disabled={loading}
              required
            />
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Data da compra</span>
              <input
                type="date"
                value={date}
                max={todayDateOnly()}
                onChange={(event) => setDate(event.target.value)}
                disabled={loading}
                required
              />
            </label>
            <label className="field">
              <span>Conta usada</span>
              <select
                value={selectedAccount}
                onChange={(event) => setAccountId(event.target.value)}
                disabled={loading || accounts.length === 0}
                required
              >
                {accounts.length === 0 && <option value="">Cadastre uma conta primeiro</option>}
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {accounts.length === 0 && (
            <p className="form-hint">Abra “Contas e lançamentos” para cadastrar a conta usada.</p>
          )}
          <p className="form-hint">
            Ao salvar, a compra aparece pelo nome no gráfico do mês e diminui o saldo da conta
            escolhida.
          </p>
          <button
            className="button button--primary button--full"
            type="submit"
            disabled={loading || saving || !imageUrl || !selectedAccount}
          >
            {saving ? 'Salvando...' : 'Adicionar ao gráfico'}
          </button>
        </form>
      </section>
    </div>
  );
}
