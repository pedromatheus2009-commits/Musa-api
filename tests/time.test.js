const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const path = require('node:path')

test('Musa dates retain the correct business day on UTC serverless hosts', () => {
  const results = ['UTC', 'America/Los_Angeles'].map((TZ) =>
    JSON.parse(execFileSync(process.execPath, ['-e', `
      const {TIME_ZONE, formatDateTime} = require('./src/config/time');
      console.log(JSON.stringify({zone: TIME_ZONE, text: formatDateTime('2026-12-01T01:30:00Z', {dateStyle:'short', timeStyle:'short'})}));
    `], { cwd: path.resolve(__dirname, '..'), env: {...process.env, TZ, APP_TIME_ZONE: ''}, encoding: 'utf8' })),
  )
  assert.deepEqual(results[0], results[1])
  assert.equal(results[0].zone, 'America/Sao_Paulo')
  assert.match(results[0].text, /30\/11\/2026/)
  assert.match(results[0].text, /22:30/)
})
