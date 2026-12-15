import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApp } from '../server.mjs'

test('one booth batch adds all item types in order or rolls back the whole submission', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-batch-'))
  const server = createApp(dir, { CMCOMP_MODE: 'team' }).listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const api = async (token, path, body, status = 200) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, status, JSON.stringify(result))
    return result
  }
  const { token } = await api('', 'teams', { name: '东馆', nickname: '甲' })
  const { id: boothId } = await api(token, 'booths', { name: 'A' })
  const { me, code } = await api(token, 'team')
  const { token: teammate } = await api('', 'join', { code, nickname: '乙' })
  const rows = [
    { name: '新刊', quantity: 2, price: 900 },
    { name: '特典', quantity: 1, price: 0 },
  ]
  const { items } = await api(token, 'items/batch', { boothId, rows })
  assert.equal(items.length, rows.length)
  assert.notEqual(items[0].id, items[1].id)
  for (const [i, { id, ...item }] of items.entries()) {
    assert.ok(id)
    assert.deepEqual(item, { ...rows[i], boothId, requesterId: me.id })
  }
  for (const bad of [null, { name: ' ' }, { quantity: 0 }, { price: -1 }, { quantity: 1.5 }]) {
    const last = bad && { ...rows[1], ...bad }
    const error = await api(token, 'items/batch', { boothId, rows: [rows[0], last] }, 400)
    assert.match(error.error, /第 2 行/)
  }
  await api(token, 'items/batch', { boothId, rows: [] }, 400)
  const other = await api('', 'teams', { name: '西馆', nickname: '丙' })
  await api(other.token, 'items/batch', { boothId, rows }, 404)
  assert.deepEqual((await api(teammate, 'team')).items, items)
})
