import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { createApp } from '../server.mjs'

test('online SQLite backup restores an independent team, token and booth links in an empty directory', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-backup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  async function start(path) {
    const server = createApp(path).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise((resolve) => server.close(resolve)))
    return 'http://127.0.0.1:' + server.address().port
  }

  const live = await start(dir)
  const { token } = await (
    await fetch(live + '/api/teams', {
      method: 'POST',
      body: JSON.stringify({ name: '受け取り', nickname: 'A', event: 'C109' }),
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + token }
  const booth = await (
    await fetch(live + '/api/booths', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: '新刊',
        imageUrl: 'https://example.org/menu.png',
        progress: 'queued',
      }),
    })
  ).json()
  const target = join(dir, 'restore')
  execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL('../scripts/backup.mjs', import.meta.url)),
      join(target, 'cmcomp.sqlite'),
    ],
    { env: { ...process.env, DATA_DIR: dir } },
  )
  await fetch(live + '/api/booths/' + booth.id, { method: 'DELETE', headers })
  const restored = await start(target)
  const team = await (await fetch(restored + '/api/team', { headers })).json()
  assert.equal(team.name, '受け取り')
  assert.equal(booth.imageUrl, 'https://example.org/menu.png')
  assert.deepEqual(team.booths, [booth])
  assert.deepEqual(team.maps, {})
})
