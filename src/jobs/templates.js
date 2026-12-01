const prisma = require('../config/database')
const whatsapp = require('../services/whatsapp')

async function tick({ deadline = Infinity } = {}) {
  if (!whatsapp.configured) return
  await prisma.templateDispatch.updateMany({
    where: {
      status: 'sending',
      updatedAt: { lt: new Date(Date.now() - 600000) },
    },
    data: { status: 'uncertain' },
  })
  const items = await prisma.templateDispatch.findMany({
    where: { status: 'pending' },
    orderBy: { createdAt: 'asc' },
    take: 5,
  })
  for (const item of items) {
    if (Date.now() >= deadline) break
    const claimed = await prisma.templateDispatch.updateMany({
      where: { id: item.id, status: 'pending' },
      data: { status: 'sending' },
    })
    if (!claimed.count) continue
    try {
      const insc = await prisma.inscricao.findUnique({
        where: { id: item.inscriptionId },
        include: { evento: true },
      })
      if (!insc || insc.status !== 'confirmada') {
        await prisma.templateDispatch.update({
          where: { id: item.id },
          data: { status: 'cancelled' },
        })
        continue
      }
      const handlers = {
        confirmation: () => whatsapp.enviarConfirmacaoCompra(insc, insc.evento),
        'admin-registration': () =>
          whatsapp.notificarAdminNovaInscricao(insc, insc.evento),
        'sold-out': () => whatsapp.notificarAdminLotado(insc.evento),
      }
      if (!handlers[item.kind]) throw new Error('Unsupported template')
      const sent = await handlers[item.kind]()
      if (!sent) throw new Error('Template not configured')
      await prisma.templateDispatch.update({
        where: { id: item.id },
        data: { status: 'sent' },
      })
    } catch {
      await prisma.templateDispatch.update({
        where: { id: item.id },
        data: { status: 'uncertain' },
      })
      await prisma.platformNotification.create({
        data: {
          title: 'Confira uma confirmação de inscrição',
          body: 'O pagamento está registrado; o envio da mensagem precisa de revisão.',
          target: item.inscriptionId,
        },
      })
    }
  }
}
module.exports = { tick }
