# Finance Manager

Monorepo para o aplicativo de controle financeiro. A API será desenvolvida com Node.js,
TypeScript e Fastify. O frontend React será adicionado em uma etapa posterior.

## Requisitos

- Node.js 24 ou superior
- pnpm 12.11.2
- Docker com Docker Compose

## Começar

```powershell
pnpm install
Copy-Item apps/api/.env.example apps/api/.env
docker compose up -d --wait
pnpm --filter @finance-manager/api db:migrate
pnpm --filter @finance-manager/api db:generate
pnpm dev
```

A API inicia em `http://127.0.0.1:3333`. A rota `GET /health` retorna o estado do serviço.
O PostgreSQL fica disponível em `localhost:5433` e usa um volume Docker para persistir os dados.
As credenciais do `compose.yaml` são apenas para desenvolvimento local.

O schema inicial tem usuários, bancos e despesas. O saldo total é a soma dos saldos
dos bancos; `savedAmount` representa o dinheiro guardado separadamente. Registrar uma
despesa ainda não altera o saldo do banco automaticamente.

Para futuras alterações no schema, execute `pnpm --filter @finance-manager/api db:migrate --name nome_da_mudanca`
e depois `pnpm --filter @finance-manager/api db:generate`.

## Scripts

- `pnpm dev`: inicia a API em modo de desenvolvimento
- `pnpm build`: compila a API para `apps/api/dist`
- `pnpm start`: inicia a versão compilada
- `pnpm typecheck`: verifica os tipos TypeScript
- `pnpm lint`: executa o ESLint
- `pnpm format`: formata os arquivos com Prettier
- `pnpm format:check`: verifica a formatação sem alterar arquivos
