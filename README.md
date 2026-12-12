# Site pessoal — Eduardo Alves

Site pessoal público de Eduardo Alves, de Ribeirão das Neves – MG, para
divulgar no perfil: apresentação, Instagram, WhatsApp e os serviços
(desbloqueio de PS2, desbloqueio de Xbox 360 e limpeza de eletrônicos) em
cards. Só o Eduardo edita o conteúdo, numa área de administração com senha
criada por ele no primeiro acesso.

## Como rodar (desenvolvimento local)

```bash
npm ci
npm run build
npm start
```

O site fica em `http://localhost:3000` e a administração em
`http://localhost:3000/admin`.

Sem `DATABASE_URL`, o servidor usa SQLite local em `data/site.db` (só para
desenvolvimento e verificação local). Em produção, `DATABASE_URL` aponta
para o Postgres (Neon) e é sempre usada.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `PORT` | não (padrão `3000`) | Porta do servidor |
| `SESSION_SECRET` | sim em produção | Segredo para assinar os cookies de sessão |
| `DATABASE_URL` | sim em produção | Connection string do Postgres (Neon) |
| `DATABASE_PATH` | não (padrão `data/site.db`) | Caminho do SQLite local (dev) |

Veja `.env.example`.

## Administração

No primeiro acesso a `/admin`, o Eduardo cria a senha (mínimo 8
caracteres). Depois, o login usa essa senha. A sessão dura 7 dias. Na
administração dá para editar o perfil (nome, bio, cidade, Instagram,
WhatsApp e foto) e criar, editar, apagar, reordenar e mostrar/ocultar os
cards.

## Deploy

Build com `npm run build` e início com `npm start` (`node dist/server.js`).
Defina `PORT`, `SESSION_SECRET` e `DATABASE_URL` no ambiente de produção
(`NODE_ENV=production` ativa o flag `Secure` no cookie de sessão).
