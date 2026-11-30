# Musa — instalação nova autorizada

Em 29/11/2026, Pedro autorizou começar com uma base nova, sem condicionar o avanço à importação do Railway. O plano de migração histórica em MIGRATION.md passa a ser opcional. Não apagar a origem nem os arquivos existentes.

## Aplicado na conta da Laís

- Organização Musa, projeto `dvgjfxxdpbtddxtfltbj`, PostgreSQL 17.6 em Oregon.
- Esquema privado `musa`: 33 tabelas da aplicação e `_prisma_migrations`; 17 migrações registradas com checksums SHA-256.
- RLS nas 34 tabelas; anon/authenticated sem USAGE no esquema. Sem usuários, inscrições, vendas ou eventos importados. Apenas 13 categorias de referência das migrações.
- Bucket `musa-private`: privado, 8 MiB, formatos de áudio aceitos pela API.
- Bucket público `musa-uploads`: 75 objetos originais preservados.

## Procedimento reproduzível

`node scripts/build-fresh-database.js` gera `fresh-database.sql` e seu manifesto a partir das migrações versionadas. Executar exclusivamente em banco sem esquema `musa`, através de conexão administrativa no esquema `public` (o Prisma pode criar o esquema indicado na URL antes de executar SQL). Não executar no build Vercel.

O script é transacional, recusa esquema existente, aplica o histórico em ordem, registra checksums das fontes com LF e ativa proteções antes de confirmar. Não executa `prisma/seed.js`. O seed antigo contém demonstrações e agora recusa qualquer banco remoto ou ambiente de produção.

Validação local: bootstrap completo; `prisma migrate status` atualizado; segunda execução recusada sem sobrescrever; 34/34 tabelas com RLS, zero usuários e 13 categorias. Validação remota por SQL: 34 tabelas, 17 migrações, zero usuários; 34 tabelas protegidas, anon/authenticated sem acesso ao esquema, 75 arquivos preservados.

## Próxima etapa: API na Vercel

1. Acesso de runtime criado em 30/11/2026: `musa_runtime`, DML nas 33 tabelas da aplicação com políticas RLS explícitas; sem CREATE, sem acesso a auth/vault e sem leitura de `_prisma_migrations`. Senha aleatória armazenada no Supabase Vault. Conexão real via pool transacional validada. Acesso administrativo para migrações continua separado e não foi provisionado para a Vercel.
2. Configurar DATABASE_URL (pool transacional), DIRECT_URL (sessão/direta), JWT_SECRET, Supabase Storage e domínio/CORS na API. Chaves somente no servidor; nenhum segredo no Git ou VITE_*.
3. Criar a conta administrativa real depois da validação da API; e-mail da Laís solicitado. Não reutilizar o administrador nem as senhas públicas do seed. Vercel exige a primeira publicação do projeto novo como Production; Pedro autorizou em 30/11 publicar apenas a API no endereço separado, sem transferir o domínio do site.
4. Configurar Meta, IA, Stripe e notificações; validar um fluxo controlado por integração. Robô e jobs continuam desligados até essa etapa. Aplicar Cron/Vault depois dos acessos; scheduler.sql começa inativo.
5. Confirmar plano Vercel compatível com uso comercial e capacidade de upload contratada. O Free atual do Supabase aceita arquivos de até 50 MB; a regra existente para novos vídeos é 100 MB. Não prometer essa capacidade sem ajustar configuração ou plano.
6. Publicar API/frontend, transferir domínio e testar no celular. Só então avaliar encerramento do Railway. Nenhum cancelamento, pagamento ou assinatura foi efetuado.

Chamadas ao vivo, comandos administrativos via WhatsApp, publicação social automática, conciliação bancária e PDV permanecem fora do que já está pronto, conforme PLATFORM.md.

## Observações de implantação

- Projeto Vercel `musa-api`, na conta Pedro, Express e Node.js 22. O frontend existente continua no projeto `musa`.
- Use `APP_TIME_ZONE=America/Sao_Paulo`: a Vercel reserva `TZ` e rejeita configurá-la. Lembretes e textos de eventos/WhatsApp usam o fuso de negócio explicitamente, independentemente do fuso do servidor.
- `DATABASE_URL` utiliza o pool transacional (6543). `DIRECT_URL` configurada com o mesmo papel restrito no pool de sessão (5432) não concede privilégios para migrações; builds apenas geram o Prisma Client.
- Validado localmente com o Supabase real: agenda vazia responde 200, áreas administrativas sem login respondem 401, jobs sem credencial respondem 401 e com credencial respondem 503 enquanto pausados. Nenhuma conta demonstrativa ou venda foi criada.
