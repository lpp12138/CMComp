import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { posts } from './sync.mjs'

test('Bluesky ignores reposts and foreign authors', async () => {
  const post = {
    author: { handle: 'alice.test' },
    record: { text: 'C109 しながき' },
    uri: 'at://did:test/x/123',
    embed: { images: [{ fullsize: 'menu' }] },
  }
  const results = await posts(['bsky', 'alice.test'], async () => ({
    feed: [{ post: {...post, record: {text: 1}} }, { post }, { post, reason: {} }, { post: { ...post, author: { handle: 'bob.test' } } }],
  }))
  assert.equal(results.length, 1)
  assert.equal(results[0].menuUrl, 'https://bsky.app/profile/alice.test/post/123')
  assert.deepEqual(results[0].images, ['menu'])
})

test('browser mode remembers visits and cleans only skill data', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = (...args) => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./sync.mjs', import.meta.url)), ...args],
      {
        env: { XDG_CACHE_HOME: dir, CMCOMP_WEB_URL: 'http://127.0.0.1:1' },
        encoding: 'utf8',
      },
    )
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const page = 'https://example.org/alice'
  assert.equal(run('visit', page).visit, true)
  const broken = join(dir, 'cmcomp-sync', 'broken.json')
  writeFileSync(broken, '{')
  assert.equal(run('visit', page).visit, false)
  assert.equal(existsSync(broken), false)
  run('clean')
  assert.equal(run('visit', page).visit, true)
})

test('long X and Bluesky cooldowns survive cache cleanup and expire on schedule', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const previous = process.env.XDG_CACHE_HOME
  process.env.XDG_CACHE_HOME = dir
  let scan
  try {
    scan = (await import('./sync.mjs?cooldown')).scan
  } finally {
    if (previous === undefined) delete process.env.XDG_CACHE_HOME
    else process.env.XDG_CACHE_HOME = previous
  }
  const start = 1000000
  let now = start
  t.mock.method(Date, 'now', () => now)
  const day = 86400000
  const team = { booths: ['https://x.com/user', 'https://bsky.app/profile/a.test']
    .map((socialUrl, id) => ({ id, marked: true, socialUrl })) }
  const readX = t.mock.fn(async () => {
    throw Object.assign(Error('limited'), { until: now + day })
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    new Response('', { status: 429, headers: { 'retry-after': '86400' } }))
  for (const elapsed of [0, 1, day - 20000, day + 1]) {
    now = start + elapsed
    await scan(team, { readX })
    for (const fn of [readX, fetch]) assert.equal(fn.mock.callCount(), elapsed > day ? 2 : 1)
  }
})
