import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { createApp } from '../server.mjs'

test('local menu gateway reads approved pages via Ollama and returns original post links', async (t) => {
  const server = createApp(undefined, { CMCOMP_MODE: 'web' }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const localFetch = globalThis.fetch
  const read = (url, base = 'https://ollama.com/v1') =>
    localFetch(origin + '/api/agent/webfetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ base, key: 'fixture-key', url }),
    })

  const post = 'https://x.com/fixture/status/123'
  const requests = []
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    requests.push({ endpoint, options })
    return Response.json({
      title: 'Fixture',
      content: 'C109 お品書き',
      links: [post, 'https://example.org/unrelated'],
    })
  })

  for (const url of ['https://www.pixiv.net/users/123', 'https://fixture.fanbox.cc/posts/456']) {
    const response = await read(url + '#section')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { url, title: 'Fixture', content: 'C109 お品書き', links: [post] })
    const { endpoint, options } = requests.at(-1)
    assert.equal(endpoint, 'https://ollama.com/api/web_fetch')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.deepEqual(JSON.parse(options.body), { url })
  }
  assert.equal((await read('https://localhost/')).status, 400)
  assert.equal((await read('https://www.pixiv.net/users/123', 'https://example.org')).status, 400)
  assert.equal(requests.length, 2)
})
