import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../server.mjs'

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-test-'))
  let server, base
  async function start() {
    server = createApp(dir).listen(0, '127.0.0.1')
    await once(server, 'listening')
    base = 'http://127.0.0.1:' + server.address().port
  }
  const stop = () => new Promise((resolve) => server.close(resolve))
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  await start()
  const request = (token, method, path, body) =>
    fetch(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': Buffer.isBuffer(body) ? 'image/png' : 'application/json',
      },
      body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    })
  const api = async (token, method, path, body, status = 200) => {
    const res = await request(token, method, '/api/' + path, body)
    const data = await res.json()
    assert.equal(res.status, status, JSON.stringify(data))
    if (status >= 400) assert.ok(data.error)
    return data
  }
  const { token: a } = await api('', 'POST', 'teams', {
    name: '队伍',
    nickname: '甲',
    event: 'C110',
  })
  const team = await api(a, 'GET', 'team')
  const { token: b } = await api('', 'POST', 'join', {
    code: team.code.toLowerCase(),
    nickname: '乙',
  })
  return {
    api,
    a,
    b,
    team,
    request,
    origin: () => base,
    restart: async (prepare) => {
      await stop()
      prepare?.(join(dir, 'cmcomp.sqlite'))
      await start()
    },
  }
}

test('team state persists across restart and partial booth updates', async (t) => {
  const { api, a, b, team, restart } = await setup(t)
  assert.deepEqual(team.booths, [])
  assert.deepEqual(team.items, [])
  assert.deepEqual(team.maps, {})
  assert.equal(team.event, 'C110')
  const booth = await api(a, 'POST', 'booths', {
    name: '新刊',
    day: 2,
    hall: '東',
    space: 'A-42a',
    x: 0,
    y: 100,
    marked: true,
  })
  await api(b, 'PATCH', 'booths/' + booth.id, { x: 101 }, 400)
  await api(b, 'PATCH', 'booths/' + booth.id, {
    socialUrl: 'https://example.com/p',
    note: '要排队',
  })
  await restart()
  const other = await api(b, 'GET', 'team')
  assert.deepEqual(other.booths, [{ ...booth, socialUrl: 'https://example.com/p', note: '要排队' }])
  assert.equal(other.members.length, 2)
  assert.notEqual(other.me.id, team.me.id)
  assert.equal(other.id, team.id)
  const { token: c } = await api('', 'POST', 'teams', { name: '另一队', nickname: '丙' })
  await api(c, 'PATCH', 'booths/' + booth.id, { marked: false }, 404)
  await api(c, 'POST', 'items', { boothId: booth.id, name: '书' }, 404)
  await api('', 'GET', 'team', undefined, 401)
})

test('teammates edit items without changing the requester or owning the booth', async (t) => {
  const { api, a, b, team } = await setup(t)
  const { id } = await api(a, 'POST', 'booths', { name: '新刊' })
  const item = await api(a, 'POST', 'items', {
    name: '设定集',
    quantity: 2,
    price: 900,
    boothId: id,
  })
  assert.equal(item.requesterId, team.me.id)
  const path = 'items/' + item.id
  const edited = await api(b, 'PATCH', path, {
    quantity: 1,
    requesterId: 'unknown',
    status: 'claimed',
    buyerId: 'unknown',
  })
  assert.deepEqual(edited, { ...item, quantity: 1 })
  assert.equal((await api(a, 'GET', 'team')).booths[0].progress, 'pending')
  await api(b, 'DELETE', path)
  await api(a, 'POST', 'items', { name: '新刊', boothId: id })
  await api(b, 'DELETE', 'booths/' + id)
  assert.deepEqual((await api(a, 'GET', 'team')).items, [])
})

test('booth progress and notes record only meaningful changes by the signed-in member', async (t) => {
  const { api, a, b, restart } = await setup(t)
  const booth = await api(a, 'POST', 'booths', { name: '新刊', progressBy: '乙' })
  assert.equal(booth.progress, 'pending')
  assert.equal(booth.progressNote, '')
  assert.equal(booth.progressBy, '')
  assert.equal(booth.progressAt, '')
  const path = 'booths/' + booth.id
  await api(a, 'PATCH', path, { progress: 'claimed' }, 400)
  await api(a, 'PATCH', path, { progressNote: null }, 400)
  const queued = await api(a, 'PATCH', path, {
    progress: 'queued',
    progressBy: '乙',
    progressAt: 'fake',
  })
  assert.equal(queued.progress, 'queued')
  assert.equal(queued.progressBy, '甲')
  assert.equal(new Date(queued.progressAt).toISOString(), queued.progressAt)
  const other = await api(b, 'PATCH', path, { progress: 'other', progressNote: '  上午场售罄  ' })
  assert.equal(other.progressNote, '上午场售罄')
  assert.equal(other.progressBy, '乙')
  const updated = await api(a, 'PATCH', path, { progressNote: '下午补货' })
  assert.equal(updated.progressBy, '甲')
  assert.equal(updated.progress, 'other')
  const noChange = await api(b, 'PATCH', path, {
    progressNote: ' 下午补货 ',
    progress: 'other',
    progressBy: '乙',
    progressAt: 'fake',
    note: '买两份',
  })
  assert.deepEqual(noChange, { ...updated, note: '买两份' })
  const bought = await api(b, 'PATCH', path, { progress: 'bought', progressNote: '' })
  assert.equal(bought.progress, 'bought')
  assert.equal(bought.progressBy, '乙')
  await restart()
  assert.deepEqual((await api(a, 'GET', 'team')).booths, [bought])
})

test('old item status rolls up to booth progress once, preserving contents and requester', async (t) => {
  const { api, a, b, team, restart } = await setup(t)
  const cases = [
    [[], 'pending'],
    [['open', 'bought'], 'pending'],
    [['bought', 'bought'], 'bought'],
    [['claimed', 'open'], 'queued'],
    [['soldout', 'claimed', 'soldout'], 'other', '完售：品1、品3'],
  ]
  const booths = []
  for (const [index] of cases.entries()) {
    booths.push(await api(a, 'POST', 'booths', { name: '摊' + index, note: '原备注' }))
  }
  await restart((file) => {
    const db = new DatabaseSync(file)
    try {
      db.exec(`
        ALTER TABLE booths DROP COLUMN progress;
        ALTER TABLE booths DROP COLUMN progressNote;
        ALTER TABLE booths DROP COLUMN progressBy;
        ALTER TABLE booths DROP COLUMN progressAt;
        DROP TABLE items;
        CREATE TABLE items(
          id TEXT PRIMARY KEY, boothId TEXT REFERENCES booths ON DELETE CASCADE,
          name TEXT, price INTEGER, quantity INTEGER, status TEXT,
          requesterId TEXT REFERENCES members, buyerId TEXT REFERENCES members);
      `)
      const insert = db.prepare('INSERT INTO items VALUES (?,?,?,500,1,?,?,?)')
      cases.forEach(([statuses], i) =>
        statuses.forEach((status, j) => {
          insert.run(i + '-' + j, booths[i].id, '品' + (j + 1), status, team.me.id, team.me.id)
        }),
      )
    } finally {
      db.close()
    }
  })
  const state = await api(b, 'GET', 'team')
  for (const [i, [, progress, progressNote = '']] of cases.entries()) {
    const booth = state.booths.find(({ id }) => id === booths[i].id)
    assert.deepEqual(booth, { ...booths[i], progress, progressNote })
  }
  assert.equal(state.items.length, 9)
  assert.deepEqual(state.items.filter(i => i.purchased).map(i => [i.id, i.purchased]),
    [['1-1', 1], ['2-0', 1], ['2-1', 1]])
  assert.ok(
    state.items.every(
      (item) => item.requesterId === team.me.id && !('buyerId' in item) && !('status' in item),
    ),
  )
  await api(b, 'PATCH', 'items/3-0', { quantity: 2 })
  await api(b, 'PATCH', 'booths/' + booths[3].id, { progress: 'pending' })
  const edited = await api(a, 'GET', 'team')
  await restart()
  assert.deepEqual(await api(a, 'GET', 'team'), edited)
})

test('fresh team servers persist links only and have no binary media table', async (t) => {
  const { api, a, b, request, restart } = await setup(t)
  const booth = await api(a, 'POST', 'booths', {
    name: '小摊',
    imageUrl: 'https://example.org/menu.png',
  })
  const path = 'booths/' + booth.id
  for (const route of [path + '/image', 'map?day=2']) {
    await api(a, 'POST', route, Buffer.from('photo'), 410)
    await api(b, 'DELETE', route, undefined, 410)
  }
  for (const imageUrl of [
    'data:image/png;base64,YQ==',
    'blob:https://example.org/id',
    '/media/id',
  ]) {
    await api(a, 'PATCH', path, { imageUrl }, 400)
  }
  const updated = await api(b, 'PATCH', path, { imageUrl: 'http://example.org/menu2.png' })
  await restart((file) => {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      assert.equal(
        db.prepare("SELECT name FROM sqlite_schema WHERE name='images'").get(),
        undefined,
      )
    } finally {
      db.close()
    }
  })
  const state = await api(a, 'GET', 'team')
  assert.deepEqual(state.booths, [updated])
  assert.equal(updated.imageUrl, 'http://example.org/menu2.png')
  assert.deepEqual(state.maps, {})
  assert.equal((await request('', 'GET', '/media/unknown')).status, 404)
  await api(a, 'PATCH', path, { imageUrl: '' })
})

test('member snapshots merge by slot, retain independent orders and withdraw only their own items', async (t) => {
  const { api, a, b, restart } = await setup(t)
  const payload = {
    event: 'C110',
    source: 'local',
    booth: { name: '新刊', day: 2, space: 'A-01a', hall: '東1', socialUrls: ['https://x.com/A'] },
    items: [
      {
        id: 'book',
        name: '设定集',
        quantity: 3,
        price: 1500,
        limit: 2,
        purchased: 1,
        bundle: '附特典',
      },
    ],
  }
  const { id } = await api(a, 'POST', 'share', payload)
  const second = structuredClone(payload)
  second.booth.space = 'Ａ０１ａ'
  second.booth.hall = '东1'
  assert.equal((await api(b, 'POST', 'share', second)).id, id)
  assert.equal((await api(a, 'POST', 'share', payload)).id, id)
  let snapshot = await api(a, 'GET', 'team')
  assert.equal(snapshot.booths.length, 1)
  assert.deepEqual(snapshot.booths[0].socialUrls, ['https://x.com/A'])
  assert.equal(snapshot.items.length, 2)
  assert.equal(snapshot.shares.length, 2)
  const first = snapshot.items[0]
  assert.equal(first.limit, 2)
  assert.equal(first.purchased, 1)
  assert.equal(first.bundle, '附特典')
  payload.items[0].quantity = 2
  await api(a, 'POST', 'share', payload)
  await restart()
  const edited = await api(b, 'GET', 'team')
  assert.equal(edited.items.find((i) => i.id === first.id).quantity, 2)
  assert.equal(edited.items[1].quantity, 3)
  await api(a, 'POST', 'share', { event: 'C109', source: 'local', remove: true }, 409)
  await api(a, 'POST', 'share', { event: 'C110', source: 'local', remove: true })
  snapshot = await api(a, 'GET', 'team')
  assert.equal(snapshot.items.length, 1)
  assert.equal(snapshot.items[0].requesterId, edited.me.id)
  assert.equal(snapshot.booths.length, 1)
  await api(b, 'POST', 'share', { event: 'C110', source: 'local', remove: true })
  assert.equal((await api(a, 'GET', 'team')).booths.length, 0)
  await api(a, 'POST', 'booths', { name: '不存在的第三天', day: 3 }, 400)
})

test('team SSE, conditional progress and replay after lost response', async (t) => {
  const { api, a, b, request } = await setup(t)
  const stream = await request(a, 'GET', '/api/stream')
  assert.equal(stream.headers.get('content-type'), 'text/event-stream')
  const reader = stream.body.getReader()
  await reader.read()
  const body = { name: 'shared', operationId: 'operation-1' }
  const row = await api(b, 'POST', 'booths', body)
  assert.match(new TextDecoder().decode((await reader.read()).value), /data: refresh/)
  await reader.cancel()
  assert.deepEqual(await api(b, 'POST', 'booths', body), row)
  const path = 'booths/' + row.id
  const update = await api(b, 'PATCH', path, { progress: 'queued', expectedProgressAt: '' })
  await api(a, 'PATCH', path, { progress: 'other', expectedProgressAt: '' }, 409)
  const bought = await api(a, 'PATCH', path, {
    progress: 'bought',
    expectedProgressAt: update.progressAt,
  })
  assert.equal(bought.progressBy, '甲')
  assert.ok(update.progressAt < bought.progressAt)
  const items = {
    operationId: 'book-1',
    boothId: row.id,
    rows: [{ name: 'book', quantity: 1, price: 500 }],
  }
  await api(a, 'POST', 'items/batch', items)
  await api(a, 'POST', 'items/batch', items)
  assert.equal((await api(a, 'GET', 'team')).items.length, 1)
})

test('offline share remaps provisional booth and item IDs before replaying dependent edits', async (t) => {
  await import('fake-indexeddb/auto')
  const { createServerBoard, newAction, storage } = await import('../src/teamBoard.js')
  const { api, a, b } = await setup(t)
  const store = storage(['offline', a])
  let online = true
  const request = (path, method, body) => {
    if (!online) throw new TypeError('Failed to fetch')
    return api(a, method, path, body)
  }
  const board = createServerBoard({ store, request })
  await board.get()
  online = false
  const booth = {
    name: '双摊',
    color: 5,
    day: 1,
    hall: '东1',
    space: 'A-03ab',
    thumbnailUrl: 'https://example.com/a.png',
    secondThumbnailUrl: 'https://example.com/b.png',
  }
  await board.send(
    newAction('share', 'POST', {
      event: 'C110',
      booth,
      source: 'local',
      items: [{ id: 'local-copy', name: '新刊', price: 500, quantity: 1 }],
    }),
  )
  const preview = await board.get()
  const boothId = preview.booths[0].id
  assert.equal(preview.booths[0].priority, 5)
  await board.send(newAction('booths/' + boothId, 'PATCH', { priorityOverride: 3 }))
  assert.equal((await board.get()).booths[0].priority, 3)
  await board.send(newAction('booths/' + boothId, 'PATCH', { progress: 'queued' }))
  await board.send(newAction('items/' + preview.items[0].id, 'PATCH', { quantity: 3 }))
  await board.send(
    newAction('items/batch', 'POST', {
      boothId,
      rows: [{ name: '赠品', price: 0, quantity: 1 }],
    }),
  )
  // A second person adds the same booth while this client is offline.
  const other = await api(b, 'POST', 'booths', {
    name: booth.name,
    space: booth.space,
    day: 1,
    hall: booth.hall,
  })
  online = true
  const warnings = []
  const synced = await createServerBoard({
    store,
    request,
    report: (v) => {
      if (v) warnings.push(v)
    },
  }).get()
  assert.deepEqual(warnings, [])
  assert.equal(synced.booths.length, 1)
  assert.equal(synced.booths[0].id, other.id)
  assert.equal(synced.booths[0].priority, 3)
  assert.equal(synced.booths[0].color, 5)
  assert.equal(synced.booths[0].progress, 'queued')
  assert.equal(synced.booths[0].thumbnailUrl, booth.thumbnailUrl)
  assert.equal(synced.booths[0].secondThumbnailUrl, booth.secondThumbnailUrl)
  assert.equal(synced.items.length, 2)
  assert.ok(synced.items.every((i) => i.boothId === other.id))
  assert.equal(synced.items.find((i) => i.name === '新刊').quantity, 3)
  await api(a, 'PATCH', 'booths/' + other.id, { thumbnailUrl: 'blob:temporary' }, 400)
  assert.equal((await store.list()).length, 0)
})

test('operation ids are normalized and client ids can collide across teams', async (t) => {
  const { api, a, request } = await setup(t)
  const booth = { name: 'Circle', clientId: 'offline', operationId: '  retry ' }
  const created = await api(a, 'POST', 'booths', booth)
  assert.deepEqual(await api(a, 'POST', 'booths', { ...booth, operationId: 'retry' }), created)
  const { token } = await api('', 'POST', 'teams', { name: 'other', nickname: 'B' })
  const other = await api(token, 'POST', 'booths', booth)
  assert.notEqual(other.id, created.id)
  assert.equal((await request(a, 'GET', '/%GG')).status, 400)
})

test('a bad final booth rolls back the import and retry reuses its receipt', async t => {
  const { api, a } = await setup(t)
  const body = { operationId: 'batch', rows: [{name:'first'}, {name:'second', day:3}] }
  await api(a, 'POST', 'booths/batch', body, 400)
  assert.equal((await api(a,'GET','team')).booths.length,0)
  body.rows[1].day = 2
  const first = await api(a,'POST','booths/batch',body)
  assert.deepEqual(await api(a,'POST','booths/batch',body),first)
  assert.equal((await api(a,'GET','team')).booths.length,2)
})

test('reducing demand preserves purchases recorded while the requester was away', async t => {
  const { api, a, b } = await setup(t)
  const data = {
    event: 'C110', source: 'source', booth: { name: 'A', space: 'A01a' },
    items: [{ id: 'book', name: 'Book', price: 1, quantity: 5 }],
  }
  const { itemIds } = await api(a, 'POST', 'share', data)
  await api(b, 'PATCH', 'items/' + itemIds[0].id, { purchased: 4 })
  await api(a, 'POST', 'share', { ...data, previous: {} }, 400)
  await api(a, 'POST', 'share', { ...data, previous: data.items, items: [{ ...data.items[0], quantity: 2 }] })
  const [item] = (await api(a, 'GET', 'team')).items
  assert.equal(item.quantity, 4)
  assert.equal(item.purchased, 4)
})

async function queuedTeam(t) {
  await import('fake-indexeddb/auto')
  const { api: client } = await import('../src/client.js')
  const { createServerBoard, newAction, storage } = await import('../src/teamBoard.js')
  const setupResult = await setup(t)
  const { a, origin } = setupResult
  const store = storage(['retry', a])
  let drop = false
  const warnings = []
  function connect() {
    return createServerBoard({
      store,
      report: value => { if (value) warnings.push(value) },
      async request(path, method, body, confirmed) {
        const result = await client(path, method, body, a, origin(), confirmed)
        if (drop) {
          drop = false
          throw new TypeError('Failed to fetch')
        }
        return result
      },
    })
  }
  return { ...setupResult, connect, newAction, store, warnings, loseReply() { drop = true } }
}

test('lost progress replies advance only the next local revision across restart', async t => {
  const { api, a, b, connect, store, loseReply, newAction, warnings } = await queuedTeam(t)
  const booth = await api(a, 'POST', 'booths', { name: 'A' })
  const path = 'booths/' + booth.id
  const progress = (value, expectedProgressAt = '') =>
    newAction(path, 'PATCH', { progress: value, expectedProgressAt })
  loseReply()
  const first = progress('queued')
  await connect().send(first)
  const second = progress('bought')
  const bought = await connect().send(second)
  assert.equal(bought.progress, 'bought')
  assert.equal((await store.list()).length, 0)
  assert.equal(await store.read('confirmed'), second.id)
  assert.equal((await api(a, 'GET', 'team')).booths[0].progress, 'bought')
  loseReply()
  await connect().send(progress('queued', bought.progressAt))
  await api(b, 'PATCH', path, { progress: 'other' })
  await assert.rejects(connect().send(progress('pending', bought.progressAt)), { status: 409 })
  assert.equal((await connect().get()).booths[0].progress, 'other')
  assert.ok(warnings.some(v => v.includes('队友')))
})

test('only durably acknowledged receipts expire, including single and batch inserts', async t => {
  const { api, a, b, restart, connect, newAction, loseReply } = await queuedTeam(t)
  const { id: boothId } = await api(a, 'POST', 'booths', { name: 'A' })
  const row = { name: 'Book', price: 500, quantity: 1 }
  let prior
  for (const batch of [false, true]) {
    const action = batch
      ? newAction('items/batch', 'POST', { boothId, rows: [row, row] })
      : newAction('items', 'POST', { boothId, ...row })
    loseReply()
    await connect().send(action)
    await restart(file => {
      const db = new DatabaseSync(file)
      try {
        db.exec('UPDATE receipts SET created=unixepoch()-691200, acknowledged=acknowledged-691200')
      } finally {
        db.close()
      }
    })
    await api(b, 'PATCH', 'booths/' + boothId, { marked: true, operationId: action.id })
    const team = await connect().get()
    assert.equal(team.items.length, batch ? 3 : 1)
    await restart(file => {
      const db = new DatabaseSync(file)
      try {
        const get = db.prepare('SELECT acknowledged FROM receipts WHERE memberId=? AND operationId=?')
        assert.equal(get.get(team.me.id, action.id).acknowledged, null)
        if (prior) assert.equal(get.get(team.me.id, prior), undefined)
      } finally {
        db.close()
      }
    })
    prior = action.id
  }
})

test('deleted targets leave reviewable edits without blocking independent queued work', async t => {
  const { api, a, b, connect, newAction, store } = await queuedTeam(t)
  const booth = await api(a, 'POST', 'booths', { name: 'A' })
  const item = await api(a, 'POST', 'items', { name: 'book', boothId: booth.id })
  const path = 'booths/' + booth.id
  await api(b, 'DELETE', path)
  const edits = [
    newAction(path, 'PATCH', { progress: 'bought' }),
    newAction('items/' + item.id, 'PATCH', { quantity: 2 }),
    newAction('items/batch', 'POST', { boothId: booth.id, rows: [{ name: 'B', quantity: 2, price: 10 }] }),
  ]
  for (const action of edits) await store.put('op:' + action.id, action)
  const board = connect()
  const added = await board.send(newAction('booths', 'POST', { name: 'independent' }))
  assert.equal((await board.get()).booths[0].id, added.id)
  assert.deepEqual(await board.send(newAction(path, 'DELETE')), { ok: true })
  assert.deepEqual(await store.list(), [])
  assert.equal(await board.forget(), 3)
  assert.deepEqual((await store.list(true)).map(row => row.data), edits.map(row => row.data))
  await connect().dismiss(edits[0].id)
  assert.equal((await store.list(true)).length, 2)
  assert.equal((await connect().get()).booths.length, 1)
})

test('an unrelated JSON 404 keeps the original operation queued for retry', async () => {
  const { storage, createServerBoard, newAction } = await import('../src/teamBoard.js')
  await import('fake-indexeddb/auto')
  const store = storage(['gateway-404'])
  const action = newAction('booths/test', 'DELETE')
  const board = createServerBoard({ store, request: async () => {
    throw Object.assign(Error('not found'), { status: 404 })
  } })
  await assert.rejects(board.send(action), { status: 404 })
  assert.deepEqual(await store.list(), [action])
  assert.deepEqual(await store.list(true), [])
})

test('a teammate can recover a shared company map ID after a server restart', async t => {
  const { api, restart } = await setup(t)
  const { shareAction } = await import('../src/teamCloud.js')
  const { withCompanyArt } = await import('../src/companyArt.js')
  const { token: owner } = await api('', 'POST', 'teams', { name: 'Test', nickname: 'A', event: 'C109' })
  const { code } = await api(owner, 'GET', 'team')
  const { token: other } = await api('', 'POST', 'join', { code, nickname: 'B' })
  const b = { id: 'corp-1-ms-987', corporate: true, boothId: '987', name: 'Sample', day: 1, space: '', hall: '' }
  const payload = shareAction(b, { event: 'C109', items: [] })
  await api(owner, 'POST', 'share', payload)
  await restart()
  const { booths } = await api(other, 'GET', 'team')
  assert.equal(booths.length, 1)
  assert.equal(withCompanyArt(booths[0]).corporate, true)
  assert.equal(withCompanyArt(booths[0]).boothId, '987')
})

test('team priority follows the lowest shared Circle color until overridden or reset', async (t) => {
  const { api, a, b, restart } = await setup(t)
  const share = (token, color) => api(token, 'POST', 'share', {
    event: 'C110', source: 'local', items: [],
    booth: { name: 'Demo', hall: '东1', space: 'A01', color },
  })
  const { id } = await share(a, 8)
  const path = 'booths/' + id
  const read = async () => (await api(b, 'GET', 'team')).booths[0]
  assert.equal((await read()).priority, 8)
  await share(b, 2)
  assert.equal((await read()).priority, 2)
  await api(a, 'PATCH', path, { priorityOverride: 19 }, 400)
  await api(a, 'PATCH', path, { priorityOverride: 2.5 }, 400)
  await api(a, 'PATCH', path, { priorityOverride: 16 })
  await share(b, 4)
  await restart()
  const saved = await read()
  assert.equal(saved.priority, 16)
  assert.equal(saved.color, 4)
  assert.equal(saved.progressAt, '')
  await api(b, 'PATCH', path, { expectedPriority: null, priorityOverride: 7 }, 409)
  assert.equal((await read()).priority, 16)
  assert.equal((await api(b, 'PATCH', path, { expectedPriority: 16, priorityOverride: 0 })).priority, 0)
  assert.equal((await api(b, 'PATCH', path, { priorityOverride: null })).priority, 4)
  await api(b, 'POST', 'share', { event: 'C110', source: 'local', remove: true })
  assert.equal((await read()).priority, 8)
  await share(a, 0)
  assert.equal((await read()).priority, 0)
})
