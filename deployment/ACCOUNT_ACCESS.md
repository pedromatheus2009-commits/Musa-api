# Acesso e troca de senha

O painel oferece Minha conta para administradoras e clientes. A alteração exige sessão válida, senha atual, nova senha com pelo menos 8 caracteres e no máximo 72 bytes UTF-8. Há limite persistente de cinco tentativas em 15 minutos por conta. A troca usa atualização condicional transacional e apaga links de recuperação anteriores.

As sessões HS256 incluem uma versão derivada da senha por HMAC. O servidor consulta a credencial e o papel atuais a cada requisição autenticada, sem incluir o hash bcrypt no JWT. Alterar ou redefinir a senha invalida as sessões antigas. A primeira implantação desta versão também invalida JWTs legados: basta entrar novamente com a senha existente. Não modifica senhas nem exige uma migração de banco.

Recuperação por e-mail exige RESEND_API_KEY, FRONTEND_URL HTTPS e remetente verificado no Resend. Sem configuração, retorna 503 para todos os e-mails antes de consultar a conta; nunca registra links ou senhas no console. Tokens são armazenados como SHA-256, expiram em uma hora e são consumidos atomicamente. Falha do serviço de e-mail elimina o token daquela tentativa. O envio real ainda deve ser testado após configuração; testes locais simulam o provedor e não enviam mensagens.

Validação: testes de senha atual incorreta, ausência de autenticação, limite de bytes, invalidação de senha/sessão antigas, remoção de links anteriores, tokens armazenados como hash, consumo concorrente único e falha de envio. A suíte completa usa somente PostgreSQL local musa_test e recusa banco remoto.
