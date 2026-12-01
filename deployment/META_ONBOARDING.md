# WhatsApp da Musa com provedor existente

É possível aproveitar um aplicativo de provedor aprovado, mantendo o número e a conta WhatsApp Business (WABA) da Musa separados das outras empresas. Aprovação do aplicativo não significa que o número da Musa já esteja conectado.

## Sequência de ativação

1. Confirmar o número separado da Musa, sua titularidade, o uso atual do WhatsApp Business e a WABA a ser autorizada. Confirmar o fluxo oferecido pela Meta para o número; não migrar nem desconectar um número existente por suposição.
2. Preparar cadastro incorporado específico da Musa com retorno para a plataforma. Preservar o cadastro incorporado e o callback padrão usados pelas outras empresas. A titular deve concluir consentimentos e verificações da Meta.
3. Guardar o token autorizado somente no servidor; preencher WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_VERSION, META_APP_SECRET e WHATSAPP_VERIFY_TOKEN. Nunca usar o identificador do telefone de outra empresa.
4. Disponibilizar o endpoint HTTPS da API `/api/whatsapp/webhook`. A proteção de login Vercel da prévia impede a entrega pela Meta; o gateway de preview não expõe esse endpoint. Resolver acesso público apropriado e plano de hospedagem antes da ativação, sem inserir segredo de bypass na URL do webhook.
5. Para uma WABA separada no mesmo app, avaliar a inscrição com `override_callback_uri` e `verify_token` em `/{WABA-ID}/subscribed_apps`, conforme documentação oficial. Não substituir o callback global do app em uso. Conferir a inscrição efetiva por GET após autorização. Se as empresas compartilharem WABA, resolver a separação antes de encaminhar mensagens.
6. Confirmar assinatura do campo `messages`, desafio GET, assinatura HMAC do POST, filtro de Phone Number ID, persistência e deduplicação. Os testes não devem enviar mensagens a clientes reais.
7. Configurar IA e modelos, áudio, notificações e agendamento durável de jobs. Revisar limites de consumo; publicar as regras reais da Laís e testar uma conversa autorizada antes de ativar respostas automáticas.

## Critérios de conclusão

- Mensagem de teste chega apenas ao histórico da Musa e gera um aviso.
- Repetição do webhook não duplica mensagem nem resposta.
- Áudio é entendido e responde segundo a preferência publicada.
- Pausa e transferência para humano impedem resposta automática.
- O atendimento das outras empresas continua funcionando.
- Pagamentos são validados separadamente antes de oferecer venda automática.

Referência oficial da Meta: [Override Callback URL](https://www.postman.com/meta/whatsapp-business-platform/request/l6a09ow/override-callback-url) e [WABA subscribed_apps](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/subscribed_apps).
