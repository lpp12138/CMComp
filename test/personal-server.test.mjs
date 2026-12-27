import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApp } from '../server.mjs'

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-personal-'))
  let server
  async function close() {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  async function start() {
    if (server) await close()
    server = createApp(dir, { CMCOMP_MODE: 'team' }).listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  await start()
  t.after(async () => {
    await close()
    rmSync(dir, { recursive: true, force: true })
  })
  const url = (path) => 'http://127.0.0.1:' + server.address().port + '/api/' + path
  const api = async (token, path, body, status = 200) => {
    const response = await fetch(url(path), {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, status, JSON.stringify(result).slice(0, 200))
    return result
  }
  const { token } = await api('', 'teams', { name: '东馆', nickname: '甲', event: 'C110' })
  return { api, token, start, url }
}
const empty = { revision: 0, booths: [], items: [] }
const booth = { id: 'a', name: '甲社', day: 2, hall: '东1', space: 'A01a', webId: '101' }
const item = { id: 'book', boothId: 'a', name: '新刊', quantity: 2, price: 400, purchased: 1, limit: 2, bundle: '新刊套装' }
const list = { revision: 0, booths: [booth], items: [item] }

test('personal orders survive restart, stay private and never publish a team refresh', async (t) => {
  const { api, token, start, url } = await fixture(t)
  await api('invalid', 'personal', undefined, 401)
  await api('invalid', 'personal', list, 401)
  const { code } = await api(token, 'team')
  const { token: other } = await api('', 'join', { code, nickname: '乙' })
  const team = await api(other, 'team')
  const stream = await fetch(url('stream'), {
    headers: { Authorization: 'Bearer ' + other },
    signal: AbortSignal.timeout(5000),
  })
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader()
  assert.match((await reader.read()).value, /connected/)
  assert.deepEqual(await api(token, 'personal'), empty)
  const snapshot = { ...list, revision: 1 }
  assert.deepEqual(await api(token, 'personal', {
    ...list, memberId: team.me.id,
    booths: [{ ...booth, note: '私人备注', imageUrl: 'blob:local' }],
    items: [{ ...item, requesterId: team.me.id }],
  }), snapshot)
  assert.deepEqual(await api(other, 'personal'), empty)
  assert.deepEqual(await api(other, 'team'), team)
  assert.deepEqual((await api(token, 'team')).items, [])
  // A public mutation is a barrier on the same ordered stream.
  await api(token, 'booths', { name: '共同摊位' })
  assert.equal((await reader.read()).value, 'data: refresh\n\n')
  await reader.cancel()
  await start()
  assert.deepEqual(await api(token, 'personal'), snapshot)
  assert.deepEqual(await api(other, 'personal'), empty)
})

test('concurrent devices cannot silently overwrite changes, including deletes', async (t) => {
  const { api, token } = await fixture(t)
  assert.deepEqual(await api(token, 'personal?revision=0'), { revision: 0 })
  const large = { ...list, items: Array.from({ length: 3000 }, (_, id) => ({ ...item, id: String(id) })) }
  const saved = await api(token, 'personal', large)
  assert.deepEqual(saved, { ...large, revision: 1 })
  assert.deepEqual(await api(token, 'personal?revision=1'), { revision: 1 })
  assert.deepEqual(await api(token, 'personal?revision=0'), saved)
  assert.equal((await api(token, 'personal', empty, 409)).reason, 'revision_conflict')
  assert.deepEqual(await api(token, 'personal'), saved)
  const cleared = { ...empty, revision: 2 }
  assert.deepEqual(await api(token, 'personal', { ...empty, revision: 1 }), cleared)
  await api(token, 'personal', saved, 409)
  assert.deepEqual(await api(token, 'personal'), cleared)
})

test('personal list validation rejects malformed, duplicate, unlinked and out-of-event data atomically', async (t) => {
  const { api, token } = await fixture(t)
  for (const invalid of [
    { revision: undefined }, { booths: [null] }, { items: [null] },
    { booths: [booth, booth] }, { items: [item, item] },
    { booths: [{ ...booth, day: 3 }] }, { booths: [] }, { items: [] },
    { items: [{ ...item, purchased: 3 }] }, { items: [{ ...item, price: Number.MAX_SAFE_INTEGER }] },
  ]) await api(token, 'personal', { ...list, ...invalid }, 400)
  assert.deepEqual(await api(token, 'personal'), empty)
})
