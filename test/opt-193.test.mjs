import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createApp } from '../server.mjs'

test('team refresh shares reads and serialization but authenticates each member', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-193-'))
  const server = createApp(dir, { CMCOMP_MODE: 'team' })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const other = new DatabaseSync(join(dir, 'cmcomp.sqlite'))
  t.after(async () => {
    other.close()
    await new Promise(resolve => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  async function request(token, path = '/api/team', body, status = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
    const data = await response.json()
    assert.equal(response.status, status)
    return data
  }
  const a = (await request('', '/api/teams', { name: 'A', nickname: 'A1' })).token
  const b = (await request('', '/api/teams', { name: 'B', nickname: 'B1' })).token
  const { code } = await request(a)
  const c = (await request('', '/api/join', { code, nickname: 'C"猫' })).token
  let reads = 0, serializations = 0
  const prepare = DatabaseSync.prototype.prepare
  t.mock.method(DatabaseSync.prototype, 'prepare', function(sql) {
    if (/SELECT id,name FROM members WHERE teamId/i.test(sql)) reads++
    return prepare.call(this, sql)
  })
  const stringify = JSON.stringify
  t.mock.method(JSON, 'stringify', function(value, ...args) {
    if (value?.members && value?.booths && value?.items && !args.length) serializations++
    return stringify(value, ...args)
  })
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => request(i % 2 ? a : c)))
  for (const [i, data] of results.entries()) {
    assert.equal(data.members.length, 2)
    assert.equal(data.me.name, i % 2 ? 'A1' : 'C"猫')
    assert.deepEqual(data.me, data.members.find(m => m.id === data.me.id))
    assert.equal(data.code, code)
  }
  assert.equal(reads, 1)
  assert.equal(serializations, 1)
  await request('bad', '/api/team', undefined, 401)
  assert.equal((await request(b)).members.length, 1)
  assert.equal(reads, 2)
  await request(a, '/api/join', { code, nickname: 'A3' })
  assert.equal((await request(b)).name, 'B')
  assert.equal(reads, 2)
  assert.equal((await request(c)).members.length, 3)
  assert.equal(reads, 3)
  const booth = { name: 'A1 booth', operationId: 'add-1' }
  const created = await request(a, '/api/booths', booth)
  assert.deepEqual((await request(c)).booths.map(row => row.id), [created.id])
  assert.deepEqual(await request(a, '/api/booths', booth), created)
  await request(a, '/api/booths', { name: '' }, 400)
  assert.equal((await request(a)).booths.length, 1)
  assert.equal((await request(b)).booths.length, 0)
  assert.equal(reads, 4)
  assert.equal(serializations, 4)
  other.prepare('UPDATE teams SET name=? WHERE code=?').run('A renamed', code)
  assert.equal((await request(a)).name, 'A renamed')
  other.prepare('DELETE FROM members WHERE token=?').run(c)
  await request(c, '/api/team', undefined, 401)
  assert.equal((await request(a)).members.length, 2)
})
