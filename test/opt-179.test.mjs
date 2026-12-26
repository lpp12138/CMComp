import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

for (const args of [['server.mjs'], ['scripts/start.mjs', 'web'], ['scripts/start.mjs', 'team']]) {
  test(`${args.join(' ')} reports a busy address and how to change the port`, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'cmcomp-179-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const host = '127.0.0.1'
    const occupied = createServer().listen(0, host)
    await once(occupied, 'listening')
    t.after(() => occupied.close())
    const port = String(occupied.address().port)
    const result = spawnSync(process.execPath, args, {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: { ...process.env, DATA_DIR: dir, HOST: host, PORT: port, CMCOMP_MODE: 'combined' },
      encoding: 'utf8',
      timeout: 30000,
      killSignal: 'SIGKILL',
    })
    assert.ifError(result.error)
    assert.equal(result.status, 1)
    assert.ok(result.stderr.includes(`${host}:${port}`), result.stderr)
    assert.match(result.stderr, /EADDRINUSE/)
    assert.match(result.stderr, /PORT=/)
    assert.doesNotMatch(result.stderr, /Unhandled 'error' event/)
    assert.doesNotMatch(result.stdout, /http:/)
  })
}
