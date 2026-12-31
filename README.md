# Finance Manager

Monorepo para o aplicativo de controle financeiro. A API será desenvolvida com Node.js,
TypeScript e Fastify. O frontend React será adicionado em uma etapa posterior.

## Requisitos

- Node.js 24 ou superior
- pnpm 12.11.2

## Começar

```powershell
pnpm install
Copy-Item apps/api/.env.example apps/api/.env
pnpm dev
```

A API inicia em `http://127.0.0.1:3333`. A rota `GET /health` retorna o estado do serviço.

## Scripts

- `pnpm dev`: inicia a API em modo de desenvolvimento
- `pnpm build`: compila a API para `apps/api/dist`
- `pnpm start`: inicia a versão compilada
- `pnpm typecheck`: verifica os tipos TypeScript
- `pnpm lint`: executa o ESLint
- `pnpm format`: formata os arquivos com Prettier
- `pnpm format:check`: verifica a formatação sem alterar arquivos
