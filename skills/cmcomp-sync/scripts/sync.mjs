// Node 24+. No packages or credentials stored beside the skill.
import {
  readFileSync,
  mkdirSync,
  rmSync,
  readdirSync,
  statSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const env = process.env
const cache = join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'cmcomp-sync')
const sixHours = 6 * 3600_000

export function profile(value) {
  if (!value) return
  const url = URL.parse(value)
  if (!url) return
  const [, user, actor] = url.pathname.split('/')
  if (url.hostname === 'bsky.app' && user === 'profile' && actor)
    return ['bsky', actor.toLowerCase()]
  if (
    /^(www\.|mobile\.)?(twitter|x)\.com$/.test(url.hostname) &&
    /^\w{1,15}$/.test(user) &&
    !/^(i|intent|search|home|explore|hashtag|share)$/i.test(user)
  )
    return ['x', user.toLowerCase()]
}

export async function posts([site, handle], get) {
  const name = encodeURIComponent(handle)
  if (site === 'bsky') {
    const { feed } = await get(
      'https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?filter=posts_no_replies&limit=30&actor=' +
        name,
    )
    return feed
      .filter(
        ({ post, reason }) =>
          !reason && typeof post?.record?.text === "string" && [post.author.handle.toLowerCase(), post.author.did].includes(handle),
      )
      .map(({ post }) => ({
        menuUrl: 'https://bsky.app/profile/' + name + '/post/' + post.uri.split('/').at(-1),
        text: post.record.text,
        date: post.record.createdAt,
        images: (post.embed?.images || post.embed?.media?.images || []).map((img) => img.fullsize),
      }))
  }
  throw Error('X requires the browser reader')
}

function read(key) {
  try {
    const data = JSON.parse(readFileSync(join(cache, key), 'utf8'))
    // Server-directed cooldowns are independent of the content cache TTL.
    const cooldown = key === 'x-web.json' || key === 'bsky.json'
    if (Number.isFinite(data?.until) && (cooldown || data.until <= Date.now() + sixHours)) return data
  } catch (err) {
    if (!(err instanceof SyntaxError) && err.code !== 'ENOENT') throw err
  }
}

function store(key, data) {
  const file = join(cache, key)
  const tmp = file + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, file)
}

function cleanExpired() {
  mkdirSync(cache, { recursive: true })
  for (const key of readdirSync(cache)) {
    const file = join(cache, key)
    if (
      (key.endsWith('.tmp') && Date.now() - statSync(file, { throwIfNoEntry: false })?.mtimeMs > sixHours) ||
      (key.endsWith('.json') && (read(key)?.until ?? 0) <= Date.now())
    )
      rmSync(file, { force: true })
  }
}

async function social(site, url, signal) {
  const lock = site + '.json'
  while (true) {
    signal?.throwIfAborted()
    const delay = (read(lock)?.until ?? 0) - Date.now()
    if (delay > 15000) throw Error('cooldown active')
    if (delay <= 0) break
    await wait(delay, undefined, { signal })
  }
  store(lock, { until: Date.now() + 10000 })
  const res = await fetch(url, {
    signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]),
  })
  if (!res.ok) {
    if (res.status === 400 || res.status === 404)
      throw Object.assign(Error('HTTP ' + res.status), { code: 'account' })
    const after = res.headers.get('retry-after')
    const retryAt = Number.isFinite(Number(after))
      ? Date.now() + Number(after) * 1000
      : Date.parse(after)
    const resetAt = Number(res.headers.get('x-rate-limit-reset')) * 1000
    store(lock, {
      until: Math.max(Date.now() + 15 * 60_000, ...[retryAt, resetAt].filter(Number.isFinite)),
    })
    throw Error('HTTP ' + res.status)
  }
  return res.json()
}

export async function scan(team, { signal, readX } = {}) {
  signal?.throwIfAborted()
  cleanExpired()
  let left = 10
  const blocked = new Set()
  const results = []
  for (const { id, socialUrl } of team.booths.filter((b) => b.marked)) {
    signal?.throwIfAborted()
    const ref = profile(socialUrl)
    if (!ref || (ref[0] === 'x' && !readX)) {
      results.push({ id, status: 'browser' })
      continue
    }
    const [site] = ref
    const key = createHash('sha256').update(site === 'x' ? 'web/'+ref.join('/') : ref.join('/')).digest('hex') + '.json'
    let entry = read(key)
    if (!Array.isArray(entry?.candidates) || entry.until <= Date.now()) {
      if (blocked.has(site) || left <= 0) {
        results.push({ id, status: 'deferred' })
        continue
      }
      left--
      try {
        if (site === 'x' && read('x-web.json')?.until > Date.now())
          throw Error('X cooldown active')
        const feed = site === 'x' ? await readX(ref[1], signal) : await posts(ref, (url) => social(site, url, signal))
        const candidates = feed.filter((p) =>
          /品書|しながき|品がき|menu|頒布物|価格表|お品かき|ラインナップ/i.test(typeof p?.text === 'string' ? p.text.normalize('NFKC') : ''),
        )
        entry = { until: Date.now() + sixHours, candidates }
        store(key, entry)
      } catch (err) {
        signal?.throwIfAborted()
        const status = ['x-login', 'x-unavailable'].includes(err.code) ? err.code : 'blocked'
        if (status !== 'x-unavailable' && err.code !== 'account') blocked.add(site)
        if (site === 'x' && err.until) store('x-web.json', { until: err.until })
        results.push({ id, status, error: err.message })
        continue
      }
    }
    results.push({ id, candidates: entry.candidates })
  }
  return results
}

async function main(command) {
  if (command === 'clean') {
    rmSync(cache, { recursive: true, force: true })
    return { cleaned: true }
  }
  if (command === 'visit') {
    cleanExpired()
    const url = new URL(process.argv[3])
    const key = 'visit-' + createHash('sha256').update(url.href).digest('hex') + '.json'
    const prior = read(key)
    if (prior?.until > Date.now()) return { visit: false, until: new Date(prior.until) }
    const circle = /(^|\.)circle\.ms$/.test(url.hostname)
    const gate = circle ? 0 : read('browser.json')?.until - Date.now()
    if (gate > 0) await wait(gate)
    if (!circle) store('browser.json', { until: Date.now() + 15000 })
    store(key, { until: Date.now() + sixHours })
    return { visit: true }
  }
  throw Error('Usage: node sync.mjs visit URL|clean')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2])
    .then((result) => {
      console.log(JSON.stringify(result, null, 2))
    })
    .catch((err) => {
      console.error(err.message)
      process.exitCode = 1
    })
}
