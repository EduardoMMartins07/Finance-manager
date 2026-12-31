# Finance Manager

Monorepo para um aplicativo de controle financeiro. A API usa Node.js, TypeScript, Fastify,
Prisma e PostgreSQL. O frontend usa React, TypeScript e Vite.

## Requisitos

- Node.js 24 ou superior
- pnpm 12.11.2
- Docker Desktop

## Iniciar localmente

```powershell
Copy-Item apps/api/.env.example apps/api/.env
docker compose up -d db
pnpm install
pnpm --filter @finance-manager/api db:migrate
pnpm dev
```

O primeiro início cria um usuário local de desenvolvimento. A API inicia em
`http://127.0.0.1:3333` e o frontend em `http://127.0.0.1:5173`.
Abra o endereço do frontend no navegador. O Vite encaminha as chamadas de `/api/*` para a API;
`GET /health` verifica também a conexão com o PostgreSQL.
O usuário de desenvolvimento só é habilitado fora de `NODE_ENV=production`; autenticação
precisa ser implementada antes de executar a API em produção.

## Frontend

O frontend reúne as opções em uma única página. A barra lateral oferece acesso rápido ao resumo,
ao formulário de entradas e saídas e à simulação. O gráfico mensal aparece no topo, com saldos ao lado em telas
largas. O cartão **Valor guardado** permite editar o total ali mesmo. Abaixo dos saldos há um
formulário para entradas e saídas. A faixa de cartões abre foto de notinha, cartões, boletos,
simulação ou lançamentos no próprio painel. As setas mostram mais opções na faixa; no celular,
a navegação fica na parte inferior da tela.

Em **Foto de notinha**, escolha uma imagem ou tire uma foto no celular. O navegador tenta ler
o total, a data e o nome do estabelecimento. Revise os campos, escolha a conta usada e confirme
para registrar a despesa. O valor aparece com sua descrição no gráfico do mês da compra e
reduz o saldo da conta. A foto não é enviada à API nem armazenada; apenas os dados confirmados
são salvos. A primeira leitura pode baixar os arquivos de idioma do leitor de imagens.

O painel principal exibe o gráfico do mês sempre aberto, com os últimos gastos ao lado.
Abaixo, o resumo segue a ordem **Entradas → Gastos no mês → Saldo final**.
Os gráficos do mês anterior e do próximo ficam na coluna da direita, com atalhos para navegar.
Pagamentos de faturas e boletos já cadastrados não entram novamente como gastos diretos.
O valor guardado fica separado do saldo nas contas e dos totais do mês.

No canto superior direito do gráfico, **+** abre o cadastro de gasto em conta bancária,
boleto ou cartão. **Editar gastos** permite buscar os lançamentos do mês, alterar origem, descrição,
valor total, data da compra e número de parcelas ou excluir uma compra com confirmação.
A lista oferece botões separados de **Editar** e **Excluir**, com confirmação de exclusão.
A origem pode ser uma conta bancária, boleto ou um cartão cadastrado. Trocas de origem
substituem o lançamento anterior e atualizam os saldos, sem duplicar o gasto.
As alterações recalculam as parcelas e atualizam gráficos e saldos. Gastos à vista podem ser convertidos para 2 a 36 parcelas. Nesse caso, o débito único é
substituído por parcelas pendentes na mesma conta, com primeira parcela na data da compra.
O saldo bancário é atualizado e cada parcela passa a debitar a conta somente no pagamento.
Compras com boletos ou faturas já pagos ficam bloqueadas. Em importações parciais de PDF,
as parcelas anteriores ausentes não são recriadas.
A data da compra aparece preenchida na edição. Mudanças de data em cartão ajustam as faturas
conforme o fechamento; em boletos e contas parceladas, os vencimentos são preservados.

A migration `20261231180000_expense_editing` vincula as parcelas de uma compra para permitir
edição conjunta. Planos antigos completos e sem duplicatas são vinculados automaticamente;
registros antigos incompletos ou ambíguos permanecem como contas individuais. Com o banco em
execução, aplique as migrations pendentes com `pnpm --filter @finance-manager/api exec prisma migrate deploy`.

No bloco **Entradas**, clique em **Editar / adicionar** para cadastrar vários recebimentos,
cada um com descrição, valor, data e conta bancária opcional. A opção **Recorrente todo mês**
repete o valor na previsão dos meses seguintes, ajustando o dia para o último dia em meses
mais curtos. A edição altera a série desde a entrada original; desmarcar a recorrência remove
as repetições previstas. As previsões não criam transações nem aumentam o saldo bancário.
Entradas originais com data futura só passam a compor o saldo bancário quando a data chega.
A migração `20261231190000_recurring_income` precisa ser aplicada antes de usar esse recurso.

Em **Gastos simulados**, salve uma possibilidade de compra à vista ou parcelada, com o primeiro
mês e uma fonte opcional. As parcelas simuladas aparecem nos meses seguintes, mas não alteram
gastos reais, entradas, saldo mensal nem saldo bancário. Você pode remover a simulação inteira.
As demais ferramentas ficam recolhidas em **Mais ações**.

Abra **Adicionar entrada ou saída** quando quiser fazer um lançamento; o formulário pode ser
recolhido depois. Entradas podem ficar sem conta: nesse caso entram no gráfico
mensal e no histórico, sem alterar os saldos bancários. Saídas à vista debitam a conta escolhida.
Para uma saída parcelada, informe o valor total e de 2 a 36 parcelas. Em **Conta usada**,
escolha uma conta bancária ou **Boleto**. A data da compra pode ser escolhida no formulário e começa preenchida com o dia atual.
Para boletos, o vencimento é informado separadamente; em compras parceladas, escolha o primeiro
vencimento para gerar os demais meses. A plataforma distribui os
centavos e cria uma parcela por mês, a partir do mês da compra, com o número da parcela na
descrição. A data da compra fica registrada em todas elas. As parcelas aparecem no gráfico dos
meses atuais ou futuros e são pagas em **Boletos e contas**. A conta vinculada é usada no
pagamento; para boletos, escolha a conta ao pagar. O saldo bancário diminui somente no pagamento.

Em **Cartões**, cadastre o cartão com dia de fechamento e vencimento, registre compras à vista
ou em até 36 parcelas e consulte as faturas por mês. A importação de PDF reconhece faturas
digitais do Sicoob com texto selecionável: confira a prévia, edite as linhas e revise possíveis
duplicatas antes de importar. A leitura ocorre no navegador; a API local recebe somente as
linhas selecionadas. Outras instituições e PDFs digitalizados como imagem ainda não são
reconhecidos. Ao marcar a fatura como paga, escolha a conta bancária debitada.

Em **Boletos e contas**, cadastre, edite e pague compromissos com vencimento mensal. O
pagamento cria automaticamente uma despesa na conta escolhida. Em **Simular compra**, informe
valor, data e parcelas para comparar futuros gastos sem salvar a compra. Você pode escolher um
cartão cadastrado ou simular um gasto sem cartão. Uma entrada mensal
estimada opcional permite ver a sobra projetada para esses meses. A projeção considera os
compromissos já cadastrados; não presume entradas futuras.

Em **Contas e lançamentos**, crie contas e consulte os 50 lançamentos mais recentes com filtros
de conta, tipo e período.
Os campos de valor aceitam vírgula ou ponto decimal, sem separador de milhar. A interface
usa reais brasileiros (R$).

Ainda não há edição ou exclusão de contas bancárias e lançamentos. O proxy do Vite funciona no desenvolvimento local; a publicação do frontend
será definida junto com a autenticação e a configuração de produção.

## Rotas atuais

- `GET /accounts`: lista contas com saldo calculado a partir do saldo inicial, entradas e despesas
- `POST /accounts`: cria uma conta com `name` e `openingBalance` opcional
- `GET /transactions`: lista lançamentos; filtros opcionais: `accountId`, `type`, `from`, `to` e `limit`
- `POST /transactions`: cria uma entrada com ou sem conta, ou uma saída à vista vinculada a uma conta
- `GET/POST /incomes`, `PUT/DELETE /incomes/:id`: lista, cadastra, edita e exclui entradas avulsas ou recorrentes
- `GET /savings`: consulta o total guardado
- `PUT /savings`: atualiza diretamente o total guardado
- `GET /expenses?month=AAAA-MM&from=ISO&to=ISO`: lista gastos editáveis, reunindo as parcelas de cada compra
- `PUT/DELETE /expenses/:kind/:id`: altera ou exclui gastos do usuário; `kind` pode ser `DIRECT`, `BILL`, `PLAN` ou `CARD`
- `GET /reports/monthly`: mostra entradas, totais e a lista individual das fontes de despesa do mês
- `GET/POST /simulations`, `DELETE /simulations/:id`: consulta, salva e remove simulações sem afetar o relatório mensal
- `POST /bills/installments`: cria, de uma vez, as parcelas mensais de uma saída
- `GET/POST /cards`: lista e cria cartões
- `GET /cards/:id/invoices/:month`: detalha uma fatura
- `POST /cards/:id/purchases`, `DELETE /cards/:id/purchases/:purchaseId`: registra e remove compras não pagas
- `POST /cards/:id/import/preview`, `POST /cards/:id/import`: revisa duplicatas e importa linhas do PDF
- `POST /cards/:id/invoices/:month/pay`: paga a fatura e debita a conta selecionada
- `GET/POST /bills`, `PUT/DELETE /bills/:id`, `POST /bills/:id/pay`: gerencia e paga boletos e outras contas

O relatório mensal considera a fatura no mês de vencimento, mesmo antes do pagamento. O
pagamento não é somado novamente ao gráfico. O mesmo vale para boletos e outras contas.

Os tipos de lançamento são `INCOME` e `EXPENSE`. Valores monetários são enviados como strings
decimais, por exemplo `"125.90"`, para preservar precisão.

Exemplo para criar uma conta:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:3333/accounts `
  -ContentType 'application/json' `
  -Body '{"name":"Conta principal","openingBalance":"1000.00"}'
```

## Scripts

- `pnpm dev`: inicia a API e o frontend em modo de desenvolvimento
- `pnpm dev:api`: inicia apenas a API
- `pnpm dev:web`: inicia apenas o frontend
- `pnpm build`: gera o Prisma Client, compila a API e gera o frontend em `apps/web/dist`
- `pnpm start`: inicia a versão compilada da API
- `pnpm typecheck`: verifica os tipos TypeScript da API e do frontend
- `pnpm lint`: executa o ESLint
- `pnpm format`: formata os arquivos com Prettier
- `pnpm format:check`: verifica a formatação sem alterar arquivos
- `pnpm --filter @finance-manager/api db:validate`: valida o schema Prisma
- `pnpm --filter @finance-manager/api db:migrate`: cria/aplica migrations de desenvolvimento e gera o client

Para validar a edição, recálculo e exclusão de gastos: `pnpm --filter @finance-manager/api test:expenses`.

Para validar entradas e recorrência: `pnpm --filter @finance-manager/api test:incomes`.
