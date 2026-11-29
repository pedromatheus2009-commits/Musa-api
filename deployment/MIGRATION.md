# Musa — Vercel de Pedro + Supabase da Laís

29/11/2026. Preparação em `codex/musa-platform`; produção ainda não migrada.

Atualização: o usuário autorizou começar com uma base nova. A instalação efetivamente aplicada está em [FRESH_START.md](FRESH_START.md). Recuperar o banco histórico deixou de ser requisito; este documento permanece como referência para eventual importação e para o corte de infraestrutura.

## Arquitetura

```mermaid
flowchart TD
  C[Clientes e Laís] --> WEB[Site e painel · Vercel Pedro]
  WEB --> API[API Express · Vercel Pedro]
  META[WhatsApp e Instagram] --> API
  PAY[Stripe · confirmação assinada] --> API
  API --> DB[(PostgreSQL privado · Supabase Laís)]
  API --> AI[IA · texto e áudio]
  API --> META
  API --> PUSH[Notificações no celular]
  WEB -->|Upload autorizado direto| STORAGE[Storage · Supabase Laís]
  CRON[Supabase Cron + pg_net] -->|Chamada autenticada| API
  DB -->|Pendências| CRON
```

- Site no projeto Vercel `musa`, conta Pedro `pedromatheus2009-1743s-projects`. Novo projeto separado para a API Express, preservando `/api/*` e `api.musacasa.com.br`.
- Banco/arquivos no projeto existente da Laís, organização Musa, referência `dvgjfxxdpbtddxtfltbj`. Não usar Aliança Saúde.
- Manter Prisma e autenticação atual: preservar IDs, hashes de senhas, inscrições, valores e IDs Stripe; não migrar para Supabase Auth nesta etapa.
- Esquema privado `musa`, não exposto pela Data API. Usuário runtime sem DDL; conta de migração separada. Pool transacional para runtime, conexão direta/pool de sessão para migrações. SQL manual qualificado, sem depender de estado anterior da conexão.
- Arquivos públicos em `musa-uploads`; áudios de orientação em `musa-private`, privado. Meta/IA/Stripe/Resend continuam integrações externas: dois serviços substituem a hospedagem.

## Acessos e custo: condições de publicação

| Item | Verificado | Falta |
|---|---|---|
| Vercel Pedro | Site ativo; Hobby; prévia do PR pronta | Resolver uso comercial; validar API na plataforma |
| Supabase Laís | Projeto correto pausado, dados/objetos preservados segundo painel | Retomar e conectar integração do chat à conta dela |
| Integração atual | Conta Pedro; inclui Aliança, não inclui Musa | Não executar migração nessa conta |
| Railway | Fatura antiga paga; serviços ainda parados na última inspeção | Obter backup legível; exportação sem reativação ainda não confirmada |
| Credencial antiga | Já existia em arquivo publicamente versionado | Rotacionar antes de retomar origem; não reutilizar no destino |

Vercel publica restrição de uso comercial no Hobby. Supabase Free tem 500 MB de banco, 1 GB de arquivos, limites de tráfego e pausa por inatividade. Limite individual de upload Free: 50 MB; código atual aceita vídeos de 100 MB. Preservar essa capacidade exige plano compatível; não reduzir silenciosamente nem apagar arquivos. Nenhum upgrade foi contratado. Economia ainda depende dessas decisões.

## 1. Inventário e proteção

1. Retomar projeto Laís; confirmar organização, referência, versão PostgreSQL, região, extensões, tabelas, políticas e buckets.
2. Inventariar dados além do Storage; nunca sobrescrever `auth`, `storage`, `public` ou outro aplicativo no destino.
3. Exportar Railway com `pg_dump` custom, binário compatível com servidor. Guardar cópia, versão, data e SHA-256 fora do Git. Credenciais somente em ambiente privado, nunca argumentos ou chat.
4. Restaurar cópia em base isolada e testar leitura. Inventariar arquivos separadamente: caminhos, tamanhos, tipos, quantidade e downloads de amostra. O dump da aplicação não contém os arquivos Storage.
5. Conferir cadastros, IDs, senhas, inscrições, vínculos e totais financeiros. Não excluir Railway/volume antes de validar recuperação.

## 2. Ensaio de restauração

1. Restaurar esquema da aplicação e histórico Prisma em base temporária isolada, sem proprietários/permissões Railway.
2. Nessa cópia, renomear o esquema da aplicação `public` para `musa`, caso confirmado na origem; reexportar somente `musa`. Revisar views, funções, sequências e referências qualificadas. Não substituir texto cegamente no dump.
3. Confirmar que `musa` não existe no destino; se existir, reconciliar. Restaurar exclusivamente esse esquema. Não usar `--clean`, `migrate reset` ou `db push` em produção.
4. Antes das novas migrações, executar `node scripts/compare-databases.js` com `SOURCE_DATABASE_URL`, `TARGET_DATABASE_URL`, `MIGRATION_REPORT_PATH` privados. Só leitura: compara contagens, impressão digital de todas as linhas, sequências e constraints inválidas; recusa esquema vazio. Relatório sem linhas/credenciais. Exigir `identical: true` na conferência final sem escritas na origem.
5. Aplicar migrações via `DIRECT_URL`; nenhuma migração roda no build Vercel.
6. Revogar acesso público/anon/authenticated ao esquema privado e conferir que não está exposto na Data API. Runtime: uso do esquema, DML necessário e sequências, sem DDL. Rodar advisors e testar acesso anônimo. Preservar políticas Storage até revisar seu uso.

## 3. API e uploads

- Novo projeto Vercel Express, raiz deste repo, `npm ci`, `npm run vercel-build`, entrada `src/app.js`, duração máxima 300s. Validar detecção, Prisma e assinatura de webhooks com corpo bruto em preview. Configuração ainda não testada remotamente.
- Variáveis em `.env.vercel.example` e `.env.platform.example`; segredos nunca em `VITE_*`. Preservar JWT_SECRET por transferência segura se possível; rotacioná-lo exige novo login, sem perder senhas/cadastros.
- Preview com banco de ensaio, Stripe de teste, bot desligado. Não ligar preview ao atendimento real. Região próxima do banco conforme plano; medir latência.
- `DISABLE_JOBS=true`, `JOBS_ENABLED=false`, `DIRECT_UPLOADS_ENABLED=false` até validar. Agendamento no Supabase, não em timers Vercel.
- Upload direto navegador→Storage: URL temporária para caminho aleatório; chave de serviço só no backend. Validar dono e metadados reais. Ticket de aplicação 15min com chave diferente do login; autorização Storage dura 2h e não permite listar/sobrescrever.
- Bucket público: MIME e tamanho contratado restritos. Bucket privado de áudio: máximo 8 MB; API recusa bucket público. Remover áudio após transcrição; configurar limpeza de órfãos pela Storage API/lifecycle, nunca apagando só linhas `storage.objects`.
- Ativar `VITE_DIRECT_UPLOADS=true` junto da API nova. Flag desligada mantém upload antigo para rollback Railway; não publicar esse modo na Vercel para arquivos grandes.
- Testar no celular foto 5 MB, vídeo no limite contratado, áudio 8 MB e falha/reenvio. Upload anônimo antigo de avaliações não aparece no frontend inspecionado: verificar consumidores externos e adaptá-los antes do corte se existirem. Vídeos em conexão instável podem precisar upload retomável.

## 4. Automações

- Fila já existe no PostgreSQL; webhook persiste antes de confirmar à Meta. Não manter duas filas paralelas.
- Cron consulta pendências e chama `POST /api/internal/jobs/{job}` via pg_net. Origem fixa HTTPS e JOBS_SECRET aleatório no Vault; nunca segredo na URL/frontend. Validar versões das extensões. Agendamentos começam desligados.
- Bloqueio no banco por 10min, acima dos 5min máximos da função; concorrente retorna busy. WhatsApp: uma entrada/saída por execução; push: cinco avisos; templates: cinco. Medir backlog e escalar quando necessário.
- Lembretes no dia de São Paulo, recorrentes depois de 09h para drenar pendências. Estado persistente evita repetir tentativa incerta. Push pode repetir após falha parcial, com mesma tag; não prometer entrega única no aparelho.
- Stripe grava inscrição, financeiro, aviso e fila de templates na mesma transação. Falha Meta não desfaz venda. Tentativas ambíguas vão para revisão; pagamento em revisão não confirma vaga.
- Manter URLs, assinaturas e IDs. Testar webhook repetido/atrasado, PIX assíncrono, última vaga e falha/retomada. Limites de login, avaliações, uploads e testes IA compartilhados no banco.

## 5. Corte

1. Conferir backup restaurado, relatório, planos/orçamento, permissões, arquivos e provedores reais.
2. Pausar novas vendas/alterações e workers antigos. Webhooks também escrevem: desligar só o frontend não basta.
3. Cópia final consistente. Se houve escrita desde o ensaio, refazer sob manutenção ou reconciliar delta validado.
4. Subir API com automações desligadas; testar login/dados. Transferir domínio; conferir DNS/TLS, CORS e webhooks. Evitar duas APIs escrevendo em bases diferentes durante propagação.
5. Publicar frontend com upload direto e ativar apenas cron Supabase. Testar mensagem e pagamento controlado; conciliar o intervalo com provedores, depois reabrir operação.
6. Observar 48–72h: erros, pagamentos, filas antigas, envios incertos, cron/pg_net, conexões/espaço, uploads e custos. Push real no aparelho bloqueado.

## Retorno sem perda

Antes de novas escritas, retornar à origem preservada. Depois de novas escritas no Supabase, voltar ao dump antigo perderia dados: reverter só código mantendo banco atual, ou exportar/reconciliar alterações sob manutenção. Preservar versão da API compatível com Supabase; nunca workers Railway e Vercel simultâneos. Só encerrar Railway quando dados, domínio, integrações e tarefas não dependerem dele.

## Aplicado e pendente

Aplicado no código: runtime Vercel sem timers, tarefas autenticadas com bloqueios/limites compartilhados, fila de confirmações e lembretes persistentes, esquema explícito, upload direto com flag e script de conferência. Testes locais cobrem concorrência, isolamento, autenticação, comparação e regressões.

Pendentes: acesso Laís; backup/restauração real; papéis/políticas/buckets/Vault/cron; plano/API Vercel; preview remoto; inventário dos arquivos; possível upload externo anônimo; provedores reais; domínio e observação. Chamadas ao vivo e demais funções ainda não implementadas permanecem em PLATFORM.md.

## Fontes

- https://vercel.com/docs/frameworks/backend/express
- https://vercel.com/docs/functions/limitations
- https://vercel.com/docs/limits/fair-use-guidelines
- https://supabase.com/docs/guides/database/prisma
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/storage/uploads/file-limits
- https://supabase.com/pricing
