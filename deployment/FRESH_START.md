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

1. Provisionar acesso dedicado de backend, limitado ao esquema `musa`, e acesso separado para migrações. Nenhum dos dois foi criado nesta instalação. Como as tabelas têm RLS sem políticas, um papel restrito precisará de políticas explícitas antes de funcionar. Não usar a chave pública do Supabase para acessar tabelas privadas.
2. Configurar DATABASE_URL (pool transacional), DIRECT_URL (sessão/direta), JWT_SECRET, Supabase Storage e domínio/CORS na API. Chaves somente no servidor; nenhum segredo no Git ou VITE_*.
3. Validar a API em preview e criar a conta administrativa real. Não reutilizar o administrador nem as senhas públicas do seed.
4. Configurar Meta, IA, Stripe e notificações; validar um fluxo controlado por integração. Robô e jobs continuam desligados até essa etapa. Aplicar Cron/Vault depois dos acessos; scheduler.sql começa inativo.
5. Confirmar plano Vercel compatível com uso comercial e capacidade de upload contratada. O Free atual do Supabase aceita arquivos de até 50 MB; a regra existente para novos vídeos é 100 MB. Não prometer essa capacidade sem ajustar configuração ou plano.
6. Publicar API/frontend, transferir domínio e testar no celular. Só então avaliar encerramento do Railway. Nenhum cancelamento, pagamento ou assinatura foi efetuado.

Chamadas ao vivo, comandos administrativos via WhatsApp, publicação social automática, conciliação bancária e PDV permanecem fora do que já está pronto, conforme PLATFORM.md.
