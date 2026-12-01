// Read-only migration gate. Credentials come from environment, never command arguments or reports.
const { PrismaClient } = require('@prisma/client')
const { writeFileSync } = require('node:fs')
const quote = (name) => '"' + name.replaceAll('"', '""') + '"'

async function manifest(db, schema) {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
      const tables =
        await tx.$queryRaw`SELECT table_name FROM information_schema.tables
      WHERE table_schema = ${schema} AND table_type = 'BASE TABLE' ORDER BY table_name`
      if (!tables.length) throw new Error('Schema vazio: comparação recusada.')
      const result = { tables: {}, sequences: {}, invalidConstraints: 0 }
      for (const { table_name } of tables) {
        const [row] = await tx.$queryRawUnsafe(`SELECT count(*)::text AS count,
        md5(COALESCE(string_agg(row_hash, '' ORDER BY row_hash), '')) AS fingerprint
        FROM (SELECT md5(row_to_json(t)::text) AS row_hash FROM ${quote(schema)}.${quote(table_name)} t) rows`)
        result.tables[table_name] = row
      }
      const sequences =
        await tx.$queryRaw`SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = ${schema} ORDER BY sequence_name`
      for (const { sequence_name } of sequences) {
        const [row] = await tx.$queryRawUnsafe(
          `SELECT last_value::text, is_called FROM ${quote(schema)}.${quote(sequence_name)}`,
        )
        result.sequences[sequence_name] = row
      }
      const [constraints] =
        await tx.$queryRaw`SELECT count(*)::int AS invalid FROM pg_constraint c
      JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname=${schema} AND NOT c.convalidated`
      result.invalidConstraints = constraints.invalid
      return result
    },
    { isolationLevel: 'RepeatableRead', timeout: 300000 },
  )
}

function differences(source, target) {
  const issues = []
  for (const group of ['tables', 'sequences']) {
    for (const name of new Set([
      ...Object.keys(source[group]),
      ...Object.keys(target[group]),
    ])) {
      if (
        JSON.stringify(source[group][name]) !==
        JSON.stringify(target[group][name])
      )
        issues.push(`${group}:${name}`)
    }
  }
  if (source.invalidConstraints || target.invalidConstraints)
    issues.push('invalid-constraints')
  return issues
}

async function main() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL,
    targetUrl = process.env.TARGET_DATABASE_URL
  if (!sourceUrl || !targetUrl || sourceUrl === targetUrl)
    throw new Error(
      'Informe origem e destino distintos nas variáveis de ambiente.',
    )
  const source = new PrismaClient({ datasources: { db: { url: sourceUrl } } })
  const target = new PrismaClient({ datasources: { db: { url: targetUrl } } })
  try {
    const a = await manifest(
      source,
      new URL(sourceUrl).searchParams.get('schema') || 'public',
    )
    const b = await manifest(
      target,
      new URL(targetUrl).searchParams.get('schema') || 'public',
    )
    const issues = differences(a, b)
    const report = {
      generatedAt: new Date().toISOString(),
      identical: !issues.length,
      differences: issues,
      source: a,
      target: b,
    }
    if (!process.env.MIGRATION_REPORT_PATH)
      throw new Error(
        'Defina MIGRATION_REPORT_PATH em uma pasta privada de backups.',
      )
    writeFileSync(
      process.env.MIGRATION_REPORT_PATH,
      JSON.stringify(report, null, 2),
      { flag: 'wx' },
    )
    console.log(
      issues.length
        ? 'BLOQUEADO: dados ou sequências divergem. Consulte o relatório local.'
        : 'Conferência aprovada: dados e sequências iguais nesta captura. Verifique também arquivos e integrações.',
    )
    if (issues.length) process.exitCode = 1
  } finally {
    await Promise.all([source.$disconnect(), target.$disconnect()])
  }
}
if (require.main === module)
  main().catch(() => {
    console.error(
      'Conferência interrompida. Verifique acesso, esquema e destino do relatório; nenhuma alteração foi executada.',
    )
    process.exitCode = 1
  })
module.exports = { manifest, differences }
