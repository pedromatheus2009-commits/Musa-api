const { Prisma } = require('@prisma/client')

// Qualify raw queries explicitly; a transaction pool must not depend on a previous
// connection's search_path. Table names are internal constants, never request data.
function sqlTable(name) {
  const schema =
    new URL(process.env.DATABASE_URL).searchParams.get('schema') || 'public'
  const quote = (value) => '"' + value.replaceAll('"', '""') + '"'
  return Prisma.raw(`${quote(schema)}.${quote(name)}`)
}
module.exports = { sqlTable }
