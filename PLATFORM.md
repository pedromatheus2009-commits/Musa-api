# Plataforma Casa Musa — implantação e limites

> Destino atualizado: Vercel de Pedro + Supabase da Laís. Seguir [deployment/MIGRATION.md](deployment/MIGRATION.md) para preservação de dados, migração e bloqueios. O roteiro Railway abaixo descreve a infraestrutura anterior. Confirmações por template agora têm fila persistente; as novas rotinas de implantação prevalecem sobre os limites antigos abaixo.

Esta entrega acrescenta a operação da casa à API existente. O frontend correspondente está no repositório musa-web, branch codex/musa-platform. Nenhuma credencial real foi adicionada e nenhum atendimento real foi ativado.

## Entregue no código

- Minha assistente: conhecimento da casa, tom, atendimento, regras de reservas/eventos/agendamento/pagamento, exemplos, limite diário, preferência por áudio; rascunho, publicação imutável, restauração para rascunho, pausa e teste sem enviar mensagens.
- WhatsApp oficial: verificação de assinatura, filtro pelo número da Musa, recepção persistente e deduplicada, histórico, fila, texto/áudio, transcrição, confirmação de entrega, transferência para humano e resposta manual dentro da janela de atendimento. Envios de resultado incerto não são repetidos automaticamente.
- Aviso por mensagem recebida, caixa de notificações e Web Push para aparelhos de administradores. O aviso na tela bloqueada não contém o texto da cliente. Permissões, conectividade e restrições do sistema operacional afetam a entrega.
- Financeiro: receitas/despesas, centros de custo, taxas, liquidações parciais, vencimentos, edição com controle de concorrência e exportação CSV. Um pagamento Stripe aprovado gera uma conta a receber, não uma liquidação bancária presumida.
- Reservas internas por espaço com proteção contra sobreposição; tarefas, planejamento de conteúdo; estoque com movimentos identificados e proteção contra saldo negativo.
- Instagram: importar as 50 legendas mais recentes por perfil autorizado, guardar link/legenda manualmente, interpretar com IA, revisar e criar evento em rascunho. URLs canônicas evitam duplicar a mesma publicação. Posts diferentes sobre o mesmo evento ainda precisam de revisão humana.
- Checkout existente reforçado: verifica pagamento, sessão, valor e moeda; confirmação concorrente idempotente; pagamentos fora das condições vão para revisão; mantém histórico de eventos com inscrições.

## Implantação

1. Recuperar Railway e confirmar API e PostgreSQL disponíveis. Fazer backup do banco antes das migrations. Não substituir o banco por uma instância vazia.
2. Retomar o Supabase da organização Musa para os uploads existentes. O banco Prisma é Railway, não Supabase.
3. Guardar as variáveis em `.env.platform.example` no Railway. Manter `JWT_SECRET`, `DATABASE_URL`, `CORS_ORIGIN` e configurações existentes. Não disponibilizar chaves privadas no frontend.
4. Subir API com `npm ci`, `npx prisma generate` e `npx prisma migrate deploy`. As migrations novas acrescentam tabelas e `valor_esperado`; não apagam dados existentes. Manter uma réplica de processamento nesta versão; Web Push e os lembretes antigos não coordenam múltiplas réplicas.
5. Confirmar `/api/health` e acesso autenticado `/api/platform/overview`. Publicar frontend com `VITE_API_URL` apontando para a API recuperada. Fazer os dois deploys em conjunto, API primeiro.
6. Meta: cadastrar o número separado da Musa, associar a WABA, configurar `https://api.musacasa.com.br/api/whatsapp/webhook`, validar o verify token e assinar o campo `messages`. O aplicativo da Aliança pode ser aproveitado apenas com autorização e escopos adequados; usar IDs e dados exclusivos da Musa. Mensagens de outros Phone Number IDs são ignoradas. Usar templates aprovados para contatos fora da janela.
7. Stripe: assinar `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` e os eventos de assinatura existentes no endpoint `/api/payments/webhook`. Testar modo sandbox, total, vagas, repetição e recebimento tardio. Confirmar disponibilidade de cartão/PIX na conta.
8. Instagram via Facebook Login: token autorizado, perfis profissionais e IDs na lista explícita; permissões `instagram_basic` e `pages_read_engagement`, além das exigências aplicáveis à conta. Confirmar importação real antes de declarar conectado. A integração atual não publica posts nem lê DMs do Instagram.
9. Gerar VAPID, habilitar notificações no aparelho da Laís e testar mensagens com a tela bloqueada. No iPhone, testar instalado na Tela de Início e em versão compatível. O painel registra o aviso independentemente do push.
10. Laís preenche e publica regras reais; testar respostas e áudios, depois ativar a assistente. O padrão é pausado. Conversas já em modo humano permanecem assim até devolução explícita.

## Validação local

`npm test` executa verificações de assinatura, limite da janela, contas e exportação. Para integração completa, usar PostgreSQL local com migrations aplicadas e `TEST_DATABASE_URL=postgresql://...@127.0.0.1:PORTA/musa_test`. O teste recusa banco externo ou outro nome. Testes criam dados fictícios; nunca apontar produção.

Verificados: autorização pelo papel atual do usuário, conflito de versões, reservas concorrentes, movimentos de estoque idempotentes, post duplicado, evento passado, webhook adulterado, isolamento entre empresas, envio de áudio com provedores simulados, recibos fora de ordem e pagamento duplicado/tardio. Integrações reais exigem credenciais e testes na conta correspondente.

## Escopo ainda necessário para completar o plano

- Chamadas de voz no WhatsApp: elegibilidade Meta, permissão de chamada e infraestrutura de voz em tempo real. Não implementadas nesta versão.
- Comandos privados da Laís pelo WhatsApp: vínculo autenticado entre número e administradora, propostas e confirmação de alterações. Não implementados; a conversa pública não recebe acesso financeiro nem ferramentas administrativas.
- Publicação/agendamento automático nas redes, Instagram DMs/comentários, conexão OAuth autônoma e renovação de tokens.
- Sincronização com Google Calendar, conciliação de extrato bancário, emissão fiscal, fechamento de caixa/PDV, fichas técnicas e baixa automática por venda.
- Reservas da casa e eventos ainda são agendas distintas. Não presumir que um evento bloqueia um espaço no cadastro de reservas.
- Notificações de confirmação por templates antigos ainda são melhor esforço; registrar tentativas duráveis/reconciliação antes de escalar. Push tem até três tentativas por aviso; o histórico permanece no painel.
- Histórico de mensagens em listas é limitado (100 conversas, 150 mensagens por conversa); paginação e política de retenção devem ser implementadas antes de grande volume. Planejamento/agenda mostram até 200 registros, financeiro até 1.000 (CSV completo).
- Financeiro não substitui contabilidade nem conciliação bancária. Estornos devem ser registrados como saída vinculada à venda original; não há reembolso automático.

## Credenciais existentes

O repositório já continha `.env.production.local` versionado. Esta entrega remove o arquivo do controle de versão e adiciona proteção no `.gitignore`. Isso não elimina versões antigas: revisar e trocar a credencial exposta no serviço correspondente antes de retomar produção. Nenhum valor de segredo consta neste documento.

## Referências de integração

- [Meta: mídia do Instagram](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/)
- [Meta: envio de mensagens](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages)
- [OpenAI: Responses](https://developers.openai.com/api/reference/resources/responses/methods/create)
