import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server.mjs'

async function launch(t, env) {
  const root = mkdtempSync(join(tmpdir(), 'cmcomp-remote-'))
  const dir = join(root, 'db')
  const server = createApp(dir, env).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    rmSync(root, { recursive: true, force: true })
  })
  const url = 'http://127.0.0.1:' + server.address().port
  const request = (path, init) => fetch(url + path, init)
  const config = await request('/api/config').then((r) => r.json())
  return { request, config, dir }
}

test('web client keeps team API and SQLite off its host', async (t) => {
  const { request, dir, config } = await launch(t, {
    CMCOMP_MODE: 'web',
    TEAM_SERVER: 'https://team.example.org/',
  })
  assert.deepEqual(config, { teamServer: 'https://team.example.org' })
  assert.equal((await request('/api/team')).status, 404)
  assert.equal((await request('/media/image')).status, 404)
  assert.equal((await request('/api/teams', { method: 'POST' })).status, 404)
  assert.equal(existsSync(dir), false)
  assert.deepEqual((await launch(t, { CMCOMP_MODE: 'web' })).config, { teamServer: null })
  assert.deepEqual((await launch(t, {})).config, { teamServer: '' })
})

test('team API handles cross-origin preflight, JSON, retired uploads and errors independently of the UI', async (t) => {
  const { request, config } = await launch(t, { CMCOMP_MODE: 'team' })
  assert.deepEqual(config, { teamServer: '' })
  assert.equal((await request('/')).status, 404)
  const origin = 'http://127.0.0.1:4317'
  const check = (r, expected = origin) =>
    assert.equal(r.headers.get('access-control-allow-origin'), expected)
  const preflight = await request('/api/booths', {
    method: 'OPTIONS',
    headers: {
      origin,
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  })
  check(preflight)
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-methods'), /PATCH/)
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/i)
  const err = await request('/api/team', { headers: { origin } })
  assert.equal(err.status, 401)
  check(err)
  const team = await request('/api/teams', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '队伍', nickname: '成员' }),
  })
  check(team)
  const { token } = await team.json()
  const headers = { origin, authorization: 'Bearer ' + token }
  const booth = await request('/api/booths', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: '未定位' }),
  }).then((r) => r.json())
  assert.equal(booth.x, null)
  assert.equal(booth.y, null)
  const upload = await request('/api/map?day=1', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'image/png' },
    body: 'sample',
  })
  check(upload)
  assert.equal(upload.status, 410)
  assert.match((await upload.json()).error, /链接/)
  const localhost = 'http://localhost:4317'
  check(await request('/api/config', { headers: { origin: localhost } }), localhost)
  check(await request('/api/config', { headers: { origin: 'https://unknown.example.org' } }), null)
})

test('team origins can be configured for a separate buyer client', async (t) => {
  const { request } = await launch(t, {
    CMCOMP_MODE: 'team',
    CMCOMP_ORIGINS: 'https://buyer.example.org/, https://buyer2.example.org',
  })
  for (const origin of ['https://buyer.example.org', 'https://buyer2.example.org']) {
    const res = await request('/api/config', { headers: { origin } })
    assert.equal(res.headers.get('access-control-allow-origin'), origin)
  }
})

test('服务端即使收到旧配置也不向浏览器下发 Google OAuth 客户端', async (t) => {
  const googleClientId = 'test-only.apps.googleusercontent.com'
  const { config } = await launch(t, {
    CMCOMP_MODE: 'web',
    GOOGLE_CLIENT_ID: '  ' + googleClientId + ' ',
    GOOGLE_CLIENT_SECRET: 'unused',
  })
  assert.deepEqual(config, { teamServer: null })
  assert.deepEqual((await launch(t, { GOOGLE_CLIENT_ID: ' ' })).config, { teamServer: '' })
})

test('服务端只在指定模板时下发公开复制入口', async (t) => {
  const googleTemplateUrl = 'https://docs.google.com/spreadsheets/d/demo/edit'
  const { config } = await launch(t, { CMCOMP_MODE: 'web', GOOGLE_TEMPLATE_URL: ' '+googleTemplateUrl+' ' })
  assert.deepEqual(config, { teamServer: null, googleTemplateUrl })
})
