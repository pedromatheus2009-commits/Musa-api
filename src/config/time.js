// Business time must not depend on the server's reserved TZ setting.
const TIME_ZONE = process.env.APP_TIME_ZONE || 'America/Sao_Paulo'

function formatDateTime(value, options = {}) {
  return new Date(value).toLocaleString('pt-BR', {
    ...options,
    timeZone: TIME_ZONE,
  })
}

module.exports = { TIME_ZONE, formatDateTime }
