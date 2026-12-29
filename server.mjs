import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve, extname, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const dist = fileURLToPath(new URL('./dist', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

function fail(status, message, reason) {
  throw Object.assign(new Error(message), { status, reason })
}

function text(value, required = false) {
  if (typeof value !== 'string' || (required && !value.trim())) fail(400, '请填写必填信息')
  return value.trim()
}

function number(value, min, max, integer = true) {
  if (
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isInteger(value))
  ) {
    fail(400, `请输入 ${min} 到 ${max} 之间的${integer ? '整数' : '数字'}`)
  }
  return value
}

function link(value) {
  const url = text(value)
  if (url && (!URL.canParse(url) || !/^https?:\/\//i.test(url)))
    fail(400, '请填写完整的 http 或 https 链接')
  return url
}

async function readBody(req, limit = 256 * 1024) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > limit) fail(413, '数据过长')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  try {
    const body = JSON.parse(bytes)
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {}
  fail(400, '请求数据格式有误')
}

// Increment this whenever a migration changes persisted state. A schema
// version belongs to the database, not to each Docker image or UI release.
const schemaVersion = 2

// CREATE TABLE IF NOT EXISTS cannot detect an incompatible table left by
// an older or interrupted deployment. Check the required columns before
// declaring the migration successful, including on previously stamped files.
function hasStoreSchema(db) {
  const required = {
    teams: 'id name event code',
    members: 'id name teamId token',
    booths: 'id teamId name day hall space x y note circleUrl socialUrl marked menuUrl imageUrl progress progressNote progressBy progressAt managed creatorId color priorityOverride socialUrls thumbnailUrl secondThumbnailUrl',
    items: 'id boothId name price quantity requesterId purchaseLimit bundle purchased source sourceItem',
    shares: 'memberId boothId source color',
    receipts: 'memberId operationId response created acknowledged',
    personal_lists: 'memberId revision payload',
  }
  return Object.entries(required).every(([table, fields]) => {
    const columns = new Set(db.prepare('PRAGMA table_info(' + table + ')').all().map(row => row.name))
    return fields.split(' ').every(name => columns.has(name))
  })
}

function openStore(dir) {
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'cmcomp.sqlite'))
  let snapshot
  try {
    db.exec('PRAGMA busy_timeout=30000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL')
    if (db.prepare('PRAGMA user_version').get().user_version > schemaVersion)
      throw Error('数据库版本高于当前服务，请更新镜像')
    db.exec('PRAGMA journal_mode=WAL')
    transact(db, true, () => {
      // Recheck under the writer lock: another instance may have upgraded first.
      const version = db.prepare('PRAGMA user_version').get().user_version
      if (version > schemaVersion) throw Error('数据库版本高于当前服务，请更新镜像')
      const tables = new Set(db.prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      ).all().map(row => row.name))
      if (tables.size && !['teams', 'members', 'booths', 'items'].every(name => tables.has(name)))
        throw Error('无法识别队伍数据库，请检查数据卷')
      if (version === schemaVersion && hasStoreSchema(db)) return
      if (tables.size) {
        // The synchronous server factory needs a separate SQLite reader. The
        // parent holds BEGIN IMMEDIATE through backup, validation and commit.
        const script = fileURLToPath(new URL('./scripts/backup.mjs', import.meta.url))
        snapshot = execFileSync(process.execPath, [script, '--before-upgrade', String(schemaVersion)], {
          env: { ...process.env, DATA_DIR: resolve(dir) },
          encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
        }).trim()
        if (!snapshot) throw Error('升级前备份未完成')
        console.info('CMComp 升级前备份已验证：' + snapshot)
      }
      migrateStore(db)
      if (!hasStoreSchema(db) || db.prepare('PRAGMA foreign_key_check').get() ||
          db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
        throw Error('迁移后数据库完整性检查失败')
      db.exec('PRAGMA user_version=' + schemaVersion)
    })
    if (snapshot) console.info('CMComp 数据库已升级至 v' + schemaVersion)
    db.exec('PRAGMA busy_timeout=5000')
    return db
  } catch (error) {
    db.close()
    if (snapshot) console.error('CMComp 迁移未提交，已回滚。升级前备份：' + snapshot)
    else console.error('CMComp 数据库启动检查或备份失败，未执行升级。')
    throw error
  }
}

function migrateStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS teams(
      id TEXT PRIMARY KEY, name TEXT, event TEXT, code TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS members(
      id TEXT PRIMARY KEY, teamId TEXT REFERENCES teams ON DELETE CASCADE, name TEXT, token TEXT UNIQUE);
    CREATE INDEX IF NOT EXISTS members_team ON members(teamId);
    CREATE TABLE IF NOT EXISTS personal_lists(
      memberId TEXT PRIMARY KEY REFERENCES members ON DELETE CASCADE,
      revision INTEGER NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS booths(
      id TEXT PRIMARY KEY, teamId TEXT REFERENCES teams ON DELETE CASCADE,
      name TEXT, day INTEGER, hall TEXT, space TEXT, x REAL, y REAL, note TEXT,
      circleUrl TEXT, socialUrl TEXT, marked INTEGER, menuUrl TEXT, imageUrl TEXT,
      progress TEXT NOT NULL DEFAULT 'pending', progressNote TEXT NOT NULL DEFAULT '',
      progressBy TEXT NOT NULL DEFAULT '', progressAt TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS booths_team ON booths(teamId);
    CREATE TABLE IF NOT EXISTS items(
      id TEXT PRIMARY KEY, boothId TEXT REFERENCES booths ON DELETE CASCADE,
      name TEXT, price INTEGER, quantity INTEGER, requesterId TEXT REFERENCES members);
    CREATE INDEX IF NOT EXISTS items_booth ON items(boothId);
  `)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('booths') WHERE name='progress'").get()) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name='purchased'").get())
      db.exec('ALTER TABLE items ADD COLUMN purchased INTEGER')
    db.exec(`
      UPDATE items SET purchased=quantity WHERE status='bought' AND purchased IS NULL;
      ALTER TABLE booths ADD COLUMN progress TEXT NOT NULL DEFAULT 'pending';
      ALTER TABLE booths ADD COLUMN progressNote TEXT NOT NULL DEFAULT '';
      ALTER TABLE booths ADD COLUMN progressBy TEXT NOT NULL DEFAULT '';
      ALTER TABLE booths ADD COLUMN progressAt TEXT NOT NULL DEFAULT '';
      UPDATE booths SET progress=summary.progress, progressNote=summary.note
      FROM (
        SELECT boothId, CASE
          WHEN count(*) FILTER (WHERE status='soldout') > 0 THEN 'other'
          WHEN count(*) FILTER (WHERE status='claimed') > 0 THEN 'queued'
          WHEN count(*) FILTER (WHERE status='bought') = count(*) THEN 'bought'
          ELSE 'pending'
        END AS progress,
        coalesce('完售：' || group_concat(name, '、' ORDER BY rowid)
          FILTER (WHERE status='soldout'), '') AS note
        FROM items GROUP BY boothId
      ) AS summary WHERE booths.id=summary.boothId;
      ALTER TABLE items DROP COLUMN status;
      ALTER TABLE items DROP COLUMN buyerId;
    `)
  }
  for (const [table, fields] of Object.entries({
    booths: {
      managed: 'INTEGER DEFAULT 0',
      creatorId: 'TEXT',
      color: 'INTEGER NOT NULL DEFAULT 0',
      priorityOverride: 'INTEGER',
      socialUrls: "TEXT DEFAULT '[]'",
      thumbnailUrl: "TEXT DEFAULT ''",
      secondThumbnailUrl: "TEXT DEFAULT ''",
    },
    items: {
      purchaseLimit: 'INTEGER',
      bundle: 'TEXT',
      purchased: 'INTEGER',
      source: 'TEXT',
      sourceItem: 'TEXT',
    },
  })) {
    const columns = new Set(
      db
        .prepare('PRAGMA table_info(' + table + ')')
        .all()
        .map((r) => r.name),
    )
    for (const [key, type] of Object.entries(fields)) {
      if (!columns.has(key)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + key + ' ' + type)
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS shares(
      memberId TEXT REFERENCES members ON DELETE CASCADE,
      boothId TEXT REFERENCES booths ON DELETE CASCADE,
      source TEXT NOT NULL, PRIMARY KEY(memberId,source));
    CREATE INDEX IF NOT EXISTS shares_booth ON shares(boothId);
    CREATE TABLE IF NOT EXISTS receipts(
      memberId TEXT REFERENCES members ON DELETE CASCADE,
      operationId TEXT, response TEXT, created INTEGER DEFAULT (unixepoch()),
      PRIMARY KEY(memberId, operationId));
  `)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('shares') WHERE name='color'").get())
    db.exec('ALTER TABLE shares ADD COLUMN color INTEGER')
  if (!db.prepare("SELECT 1 FROM pragma_table_info('receipts') WHERE name='acknowledged'").get()) {
    db.exec('ALTER TABLE receipts ADD COLUMN acknowledged INTEGER; DROP INDEX IF EXISTS receipt_cleanup')
  }
  db.exec('CREATE INDEX IF NOT EXISTS receipt_cleanup ON receipts(acknowledged) WHERE acknowledged IS NOT NULL')
}

// Parse requests before opening a transaction. Read and update team state
// under the same short SQLite lock.
function transact(db, write, work) {
  db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

// Only the booth identity needed to restore an order travels with it.
// Never persist request credentials, local media URLs or unrelated favourites.
function personalList(db, memberId, data, knownRevision, withHistory) {
  const revision = db.prepare('SELECT revision FROM personal_lists WHERE memberId=?').get(memberId)?.revision ?? 0
  if (!data && knownRevision === String(revision)) return { revision }
  // Newest first. Each ID belongs to one committed revision, including writes
  // by older clients. Keep the ancestry in the same SQLite row as the list.
  const current = revision
    ? JSON.parse(db.prepare('SELECT payload FROM personal_lists WHERE memberId=?').get(memberId).payload)
    : { booths: [], items: [] }
  const history = current.history ?? []
  const snapshot = (revision, booths, items) =>
    ({ revision, booths, items, ...(withHistory && { history }) })
  if (!data) return snapshot(revision, current.booths, current.items)
  if (number(data.revision, 0, Number.MAX_SAFE_INTEGER) !== revision ||
      (data.version !== undefined && data.version !== (history[0] ?? null)))
    fail(409, '个人购买需求已在其他设备修改，请重新同步', 'revision_conflict')
  if (!Array.isArray(data.booths) || !Array.isArray(data.items)) fail(400, '请检查个人购买清单')
  const { event } = db.prepare('SELECT event FROM teams JOIN members ON members.teamId=teams.id WHERE members.id=?').get(memberId)
  function uniqueId(ids, value) {
    const id = text(value, true)
    if (ids.has(id)) fail(400, '编号重复')
    ids.add(id)
    return id
  }
  const boothIds = new Set(), itemIds = new Set(), used = new Set()
  const booths = data.booths.map((b) => {
    const booth = {
      id: uniqueId(boothIds, b?.id),
      name: text(b.name, true),
      day: number(b.day, 1, event === 'C110' ? 2 : 3),
    }
    for (const key of ['hall', 'space']) {
      if (b[key] != null) booth[key] = text(b[key])
    }
    for (const key of ['webId', 'sourceId', 'boothId']) {
      if (b[key] != null) booth[key] = Number.isSafeInteger(b[key]) ? b[key] : text(b[key])
    }
    if (typeof b.corporate === 'boolean') booth.corporate = b.corporate
    return booth
  })
  let total = 0
  const items = data.items.map((i) => {
    const item = {
      id: uniqueId(itemIds, i?.id),
      boothId: text(i.boothId, true),
      name: text(i.name, true),
      price: number(i.price, 0, Number.MAX_SAFE_INTEGER),
      quantity: number(i.quantity, 1, Number.MAX_SAFE_INTEGER),
    }
    if (!boothIds.has(item.boothId)) fail(400, '购买项缺少对应摊位')
    used.add(item.boothId)
    if (i.limit != null) item.limit = number(i.limit, 0, Number.MAX_SAFE_INTEGER)
    if (i.purchased != null) item.purchased = number(i.purchased, 0, item.quantity)
    if (i.bundle != null) item.bundle = text(i.bundle)
    total += item.price * item.quantity
    if (!Number.isSafeInteger(total)) fail(400, '金额超限，请检查价格和数量')
    return item
  })
  if (used.size !== booths.length) fail(400, '仅可同步有购买需求的摊位')
  history.unshift(randomUUID())
  if (history.length > 64) history.length = 64
  db.prepare(`INSERT INTO personal_lists(memberId,revision,payload) VALUES (?,?,?)
    ON CONFLICT(memberId) DO UPDATE SET revision=excluded.revision,payload=excluded.payload`)
    .run(memberId, revision + 1, JSON.stringify({ booths, items, history }))
  return snapshot(revision + 1, booths, items)
}

function publicBooth({ teamId, managed, marked, imageUrl, socialUrls, ...booth }) {
  return {
    ...booth,
    priority: booth.priorityOverride ?? booth.color,
    marked: Boolean(marked),
    imageUrl: /^https?:\/\//i.test(imageUrl) ? imageUrl : '',
    socialUrls: JSON.parse(socialUrls || '[]'),
  }
}

// No image bodies or local-only paths can enter a shared roster.
function publicItem({ purchaseLimit, source, sourceItem, bundle, purchased, ...item }) {
  if (purchaseLimit != null) item.limit = purchaseLimit
  if (bundle) item.bundle = bundle
  if (purchased != null) item.purchased = purchased
  if (source) Object.assign(item, { source, sourceItem })
  return item
}

function locationKey({ day = 1, hall = '', space = '', name }) {
  const clean = (s) =>
    String(s)
      .normalize('NFKC')
      .replace(/東/g, '东')
      .replace(/[\s「」『』‐ー–—−·・-]/gu, '')
  return JSON.stringify([Number(day), clean(hall), clean(space), clean(space) ? null : clean(name)])
}

const insertItem = `INSERT INTO items(id,boothId,name,price,quantity,purchaseLimit,bundle,purchased,requesterId,source,sourceItem)
  VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING *`

function itemFields(item) {
  const quantity = number(item?.quantity, 1, 9999)
  return [
    text(item?.name, true),
    number(item.price, 0, 1e9),
    quantity,
    item.limit == null || item.limit === '' || item.limit === 0
      ? null
      : number(item.limit, 1, 9999),
    text(item.bundle ?? ''),
    item.purchased == null ? null : number(item.purchased, 0, quantity),
  ]
}

// Cache the UTF-8 portion common to all members. Local commits invalidate
// one team; SQLite's data_version also detects commits on other connections.
function teamSnapshots(db) {
  const version = db.prepare('PRAGMA data_version')
  const entries = new Map()
  const budget = 16 * 1024 * 1024
  let seen, bytes = 0
  function invalidate(id) {
    bytes -= entries.get(id)?.length || 0
    entries.delete(id)
  }
  return {
    invalidate,
    get(id) {
      const current = version.get().data_version
      if (seen !== current) {
        entries.clear()
        bytes = 0
        seen = current
      }
      const hit = entries.get(id)
      if (hit) {
        entries.delete(id)
        entries.set(id, hit)
      }
      return hit
    },
    encode(id, team) {
      // Leave the object open for the authenticated member's "me" field.
      const prefix = Buffer.from(JSON.stringify(team).slice(0, -1))
      if (prefix.length <= budget) {
        while (bytes + prefix.length > budget || entries.size >= 128)
          invalidate(entries.keys().next().value)
        entries.set(id, prefix)
        bytes += prefix.length
      }
      return prefix
    },
  }
}

function api(db, method, path, token, data, batchLocations, snapshots) {
  const query = (sql) => db.prepare(sql)
  if (method === 'POST' && (path === '/api/teams' || path === '/api/join')) {
    let teamId
    if (path === '/api/teams') {
      teamId = randomUUID()
      const code = randomBytes(5).toString('hex').toUpperCase()
      query('INSERT INTO teams VALUES (?,?,?,?)').run(
        teamId,
        text(data.name, true),
        text(data.event ?? 'C109'),
        code,
      )
    } else {
      teamId = query('SELECT id FROM teams WHERE code=?').get(
        text(data.code, true).toUpperCase(),
      )?.id
      if (!teamId) fail(404, '邀请码无效，请向队友确认')
    }
    const newToken = randomBytes(32).toString('base64url')
    query('INSERT INTO members VALUES (?,?,?,?)').run(
      randomUUID(),
      teamId,
      text(data.nickname, true),
      newToken,
    )
    return { token: newToken }
  }

  const member = query('SELECT id,name,teamId FROM members WHERE token=?').get(token)
  if (!member) fail(401, '请先创建或加入队伍')
  const { teamId, ...me } = member

  if (method === 'GET' && path === '/api/team') {
    const prefix = snapshots.get(teamId)
    if (prefix) return { prefix, me }
    const team = query('SELECT * FROM teams WHERE id=?').get(teamId)
    const members = query('SELECT id,name FROM members WHERE teamId=?').all(teamId)
    const booths = query('SELECT * FROM booths WHERE teamId=?').all(teamId).map(publicBooth)
    const items = query(
      'SELECT i.* FROM items i JOIN booths b ON b.id=i.boothId WHERE b.teamId=? ORDER BY i.rowid',
    )
      .all(teamId)
      .map(publicItem)
    const shares = query(`SELECT s.* FROM shares s JOIN booths b ON s.boothId=b.id
      WHERE b.teamId=?`).all(teamId)
    const shared = { ...team, members, booths, items, shares, maps: {} }
    return { prefix: snapshots.encode(teamId, shared), me }
  }

  function newId(table, clientId) {
    if (!clientId) return randomUUID()
    const id = text(clientId, true)
    return query('SELECT 1 FROM ' + table + ' WHERE id=?').get(id) ? randomUUID() : id
  }
  const getBooth = (id) =>
    query('SELECT * FROM booths WHERE teamId=? AND id=?').get(teamId, text(id, true)) ??
    fail(404, '摊位不存在', 'missing_booth')

  const event = query('SELECT event FROM teams WHERE id=?').get(teamId).event
  const existingSpace = (b) =>
    b.space &&
    query('SELECT * FROM booths WHERE teamId=?')
      .all(teamId)
      .find((row) => locationKey(row) === locationKey(b))

  // Each source is one member's local booth ID. Full snapshots replace only its
  // linked items. Independent orders created on the shared board survive.
  if (method === 'POST' && path === '/api/share') {
    const source = text(data.source, true)
    if (event && data.event !== event) fail(409, '队伍活动已更改，请重新选择')
    const previous = query('SELECT * FROM shares WHERE memberId=? AND source=?').get(me.id, source)
    function refreshColor(id) {
      query(`UPDATE booths SET color=coalesce(
        (SELECT min(color) FROM shares WHERE boothId=? AND color>0), 0) WHERE id=?`).run(id, id)
    }
    function withdraw() {
      if (!previous) return
      const id = previous.boothId
      query('DELETE FROM items WHERE source=? AND requesterId=? AND boothId=?').run(
        source,
        me.id,
        id,
      )
      query('DELETE FROM shares WHERE memberId=? AND source=?').run(me.id, source)
      refreshColor(id)
      query(`DELETE FROM booths WHERE id=? AND managed=1
        AND NOT EXISTS(SELECT 1 FROM shares WHERE boothId=?)
        AND NOT EXISTS(SELECT 1 FROM items WHERE boothId=?)`).run(id, id, id)
    }
    if (data.remove) {
      withdraw()
      return { ok: true }
    }
    const { booth, items } = data
    if (!booth || !Array.isArray(items)) fail(400, '缺少摊位或购买需求')
    const old = previous && getBooth(previous.boothId)
    let target = old && locationKey(old) === locationKey(booth) ? old : existingSpace(booth)
    if (previous && target?.id !== old.id) withdraw()
    if (!target) {
      target = api(db, 'POST', '/api/booths', token, booth)
      query('UPDATE booths SET managed=1,creatorId=NULL WHERE id=?').run(target.id)
    } else {
      const patch = {}
      for (const prop of [
        'circleUrl',
        'socialUrl',
        'menuUrl',
        'imageUrl',
        'thumbnailUrl',
        'secondThumbnailUrl',
      ]) {
        if (!target[prop] && booth[prop]) patch[prop] = booth[prop]
      }
      if (booth.socialUrls?.length && !publicBooth(target).socialUrls.length)
        patch.socialUrls = booth.socialUrls
      if (Object.keys(patch).length) api(db, 'PATCH', '/api/booths/' + target.id, token, patch)
    }
    query(`INSERT INTO shares(memberId,boothId,source,color) VALUES (?,?,?,?)
      ON CONFLICT(memberId,source) DO UPDATE SET color=excluded.color`).run(
      me.id, target.id, source, number(booth.color ?? 0, 0, 18),
    )
    refreshColor(target.id)
    const mine = query('SELECT * FROM items WHERE source=? AND requesterId=? AND boothId=?').all(
      source,
      me.id,
      target.id,
    )
    const remaining = new Map(mine.map((r) => [r.sourceItem, r]))
    if (data.previous != null && (!Array.isArray(data.previous) || data.previous.some(r => !r?.id)))
      fail(400, '上次分享记录无效')
    const baseline = new Map((data.previous || []).map((r) => [r.id, r]))
    const insert = query(insertItem)
    const update = query(
      'UPDATE items SET name=?,price=?,quantity=?,purchaseLimit=?,bundle=?,purchased=? WHERE id=?',
    )
    const seen = new Set()
    for (const item of items) {
      const key = text(item?.id, true)
      if (seen.has(key)) fail(400, '同一物品编号重复')
      seen.add(key)
      if (remaining.has(key)) {
        const current = remaining.get(key)
        const prior = baseline.get(key)
        const merged = publicItem(current)
        for (const field of ['name', 'price', 'quantity', 'limit', 'bundle', 'purchased']) {
          if (!prior || prior[field] !== item[field]) merged[field] = item[field]
        }
        // A concurrent purchase is already real. Preserve it when the requester
        // reduces demand without editing the purchased count.
        if (prior && prior.purchased === item.purchased && current.purchased > merged.quantity) {
          number(merged.quantity, 1, 9999)
          merged.quantity = current.purchased
        }
        update.run(...itemFields(merged), current.id)
        remaining.delete(key)
      } else if (!baseline.has(key) || target.id !== previous?.boothId) {
        insert.get(randomUUID(), target.id, ...itemFields(item), me.id, source, key)
      }
    }
    for (const { id } of remaining.values()) query('DELETE FROM items WHERE id=?').run(id)
    const itemIds = query(
      'SELECT sourceItem,id FROM items WHERE source=? AND requesterId=? AND boothId=?',
    ).all(source, me.id, target.id)
    return { id: target.id, itemIds }
  }

  if (method === 'POST' && path === '/api/booths/batch') {
    if (!Array.isArray(data.rows) || !data.rows.length) fail(400, '请至少填写一个摊位')
    const locations = new Map(query('SELECT * FROM booths WHERE teamId=?').all(teamId)
      .filter(b => b.space).map(b => [locationKey(b), publicBooth(b)]))
    let added = 0
    const booths = data.rows.map((row, index) => {
      try {
        if (!row?.name) fail(400, '请填写摊位名')
        const booth = api(db, 'POST', '/api/booths', token, row, locations)
        if (!booth.space || !locations.has(locationKey(booth))) added++
        if (booth.space) locations.set(locationKey(booth), booth)
        return booth
      } catch (error) {
        if (error.status === 400) fail(400, `第 ${index + 1} 行，${error.message}`)
        throw error
      }
    })
    return { booths, added }
  }

  if (method === 'POST' && path === '/api/items/batch') {
    const boothId = getBooth(data.boothId).id
    if (!Array.isArray(data.rows) || !data.rows.length) fail(400, '请至少填写一种物品')
    const insert = query(insertItem)
    const items = data.rows.map((row, index) => {
      try {
        return publicItem(
          insert.get(
            newId('items', row?.clientId),
            boothId,
            ...itemFields(row),
            me.id,
            null,
            null,
          ),
        )
      } catch (error) {
        if (error.status === 400) fail(400, `第 ${index + 1} 行，${error.message}`)
        throw error
      }
    })
    return { items }
  }

  // Never cascade a card removal into orders added since the last refresh.
  const emptyBooth = path.match(/^\/api\/empty-booths\/([^/]+)$/)
  if (method === 'DELETE' && emptyBooth) {
    const { id } = getBooth(emptyBooth[1])
    const result = query(`DELETE FROM booths WHERE id=? AND teamId=? AND creatorId=? AND managed=0
      AND NOT EXISTS(SELECT 1 FROM shares WHERE boothId=?)
      AND NOT EXISTS(SELECT 1 FROM items WHERE boothId=?)`).run(id, teamId, me.id, id, id)
    if (!result.changes) fail(409, '仅能移除自己创建且没有分享或购买需求的摊位')
    return { ok: true }
  }

  const route = path.match(/^\/api\/(booths|items)(?:\/([^/]+))?$/)
  if (!route) fail(404, '接口不存在')
  const [, kind, existingId] = route
  if (existingId ? !['PATCH', 'DELETE'].includes(method) : method !== 'POST')
    fail(405, '请求方法错误')
  const id = existingId || newId(kind, data.clientId)

  if (kind === 'booths') {
    if (!existingId) {
      if (batchLocations && data.space && batchLocations.has(locationKey(data)))
        return batchLocations.get(locationKey(data))
      const match = !batchLocations && existingSpace(data)
      if (match) return publicBooth(match)
    }
    const current = existingId ? publicBooth(getBooth(id)) : {}
    if (method === 'DELETE') {
      query('DELETE FROM booths WHERE id=?').run(id)
      return { ok: true }
    }
    const b = {
      day: 1,
      hall: '',
      space: '',
      x: null,
      y: null,
      note: '',
      circleUrl: '',
      socialUrl: '',
      marked: false,
      menuUrl: '',
      imageUrl: '',
      thumbnailUrl: '',
      secondThumbnailUrl: '',
      socialUrls: [],
      progress: 'pending',
      progressNote: '',
      ...current,
      ...data,
    }
    if (!['pending', 'queued', 'bought', 'other'].includes(b.progress)) fail(400, '摊位进度错误')
    const progressNote = text(b.progressNote)
    if (Object.hasOwn(data, 'expectedPriority') &&
        data.expectedPriority !== (current.priorityOverride ?? null) &&
        data.priorityOverride !== (current.priorityOverride ?? null)) {
      fail(409, '队伍数据已变更，已拉取最新版本，请核对后重试', 'priority_conflict')
    }
    if (data.expectedProgressAt != null && data.expectedProgressAt !== (current.progressAt ?? '')) {
      fail(409, '队友已修改摊位进度，已拉取最新状态，请核对后重试')
    }
    if (!Array.isArray(b.socialUrls)) fail(400, '社交链接应为列表')
    const socialUrls = JSON.stringify([...new Set(b.socialUrls.map(link).filter(Boolean))])
    const progressChanged =
      b.progress !== (current.progress ?? 'pending') ||
      progressNote !== (current.progressNote ?? '')
    const unplaced = b.x == null && b.y == null
    const values = [
      text(b.name, true),
      number(b.day, 1, event === 'C110' ? 2 : event === 'C109' ? 3 : 9),
      text(b.hall),
      text(b.space),
      unplaced ? null : number(b.x, 0, 100, false),
      unplaced ? null : number(b.y, 0, 100, false),
      text(b.note),
      link(b.circleUrl),
      link(b.socialUrl),
      +Boolean(b.marked),
      link(b.menuUrl),
      link(b.imageUrl),
      b.progress,
      progressNote,
      progressChanged ? me.name : (current.progressBy ?? ''),
      progressChanged
        ? new Date(Math.max(Date.now(), (Date.parse(current.progressAt) || 0) + 1)).toISOString()
        : (current.progressAt ?? ''),
      socialUrls,
      link(b.thumbnailUrl),
      link(b.secondThumbnailUrl),
      b.priorityOverride == null ? null : number(b.priorityOverride, 0, 18),
    ]
    if (existingId) {
      query(`UPDATE booths SET name=?,day=?,hall=?,space=?,x=?,y=?,note=?,circleUrl=?,socialUrl=?,
        marked=?,menuUrl=?,imageUrl=?,progress=?,progressNote=?,progressBy=?,progressAt=?,socialUrls=?,thumbnailUrl=?,secondThumbnailUrl=?,priorityOverride=?
        WHERE id=?`).run(...values, id)
    } else {
      query(`INSERT INTO booths(id,teamId,name,day,hall,space,x,y,note,circleUrl,socialUrl,marked,menuUrl,imageUrl,
        progress,progressNote,progressBy,progressAt,socialUrls,thumbnailUrl,secondThumbnailUrl,priorityOverride,creatorId) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        id,
        teamId,
        ...values,
        me.id,
      )
    }
    return publicBooth(getBooth(id))
  }

  const current = existingId
    ? (query(
        'SELECT i.* FROM items i JOIN booths b ON i.boothId=b.id WHERE i.id=? AND b.teamId=?',
      ).get(id, teamId) ?? fail(404, '购买项不存在', 'missing_item'))
    : { price: 0, quantity: 1 }
  if (method === 'DELETE') {
    query('DELETE FROM items WHERE id=?').run(id)
    return { ok: true }
  }
  const item = { ...publicItem(current), ...data }
  const values = [getBooth(item.boothId).id, ...itemFields(item)]
  if (existingId) {
    query(
      'UPDATE items SET boothId=?,name=?,price=?,quantity=?,purchaseLimit=?,bundle=?,purchased=? WHERE id=?',
    ).run(...values, id)
  } else {
    query(insertItem).get(id, ...values, me.id, null, null)
  }
  return publicItem(query('SELECT * FROM items WHERE id=?').get(id))
}

async function serveFile(path, req, res) {
  let file
  try {
    file = resolve(dist, '.' + decodeURIComponent(path))
  } catch {
    fail(400, '路径编码无效')
  }
  if (file !== dist && !file.startsWith(dist + sep)) fail(404, '文件不存在')
  if (!extname(file)) file = join(dist, 'index.html')
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) fail(404, '文件不存在，请确认已构建前端')
  // Only Vite fingerprinted assets survive a release. Revalidate the shell,
  // icons and service worker so an update never pins an older entry point.
  const fingerprinted = /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(path)
  const shell = file === join(dist, 'index.html') ? await readFile(file) : null
  const version = shell
    ? createHash('sha256').update(shell).digest('base64url')
    : [info.ino, info.size, info.mtimeMs, info.ctimeMs].join('-')
  const tag = '"' + version + '"'
  const headers = {
    'Cache-Control': fingerprinted ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: 'W/' + tag,
  }
  const read = req.method === 'GET' || req.method === 'HEAD'
  const matches = req.headers['if-none-match']?.split(',').some((value) => {
    const candidate = value.trim()
    return candidate === '*' || candidate === headers.ETag || candidate === tag
  })
  if (read && matches) {
    res.writeHead(304, headers)
    return res.end()
  }
  res.writeHead(200, {
    ...headers,
    'Content-Type': types[extname(file)] || 'application/octet-stream',
    'Content-Length': shell?.length ?? info.size,
  })
  if (req.method === 'HEAD') return res.end()
  if (shell) return res.end(shell)
  createReadStream(file)
    .on('error', (error) => res.destroy(error))
    .pipe(res)
}

const localOrigins = 'http://127.0.0.1:4317,http://localhost:4317'

function cors(req, res, origins) {
  const origin = req.headers.origin
  res.setHeader('Vary', 'Origin')
  if (origin && (origins.has(origin) || origins.has('*'))) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CMComp-Ack')
      res.setHeader('Access-Control-Max-Age', '600')
    }
  }
}

export function createApp(dir = process.env.DATA_DIR || 'data', env = process.env) {
  const mode = env.CMCOMP_MODE || 'combined'
  if (!['team', 'web', 'combined'].includes(mode)) {
    throw Error('CMCOMP_MODE 可选值为 team、web 或 combined')
  }
  const origins = new Set(
    (env.CMCOMP_ORIGINS || localOrigins).split(',').map((s) => s.trim().replace(/\/+$/, '')),
  )
  const teamServer = env.TEAM_SERVER?.trim().replace(/\/+$/, '') || (mode === 'web' ? null : '')
  const googleTemplateUrl = env.GOOGLE_TEMPLATE_URL?.trim()
  const db = mode === 'web' ? null : openStore(dir)
  // Restoring an older database can reuse revisions from before the restart.
  const instance = randomUUID()
  const snapshots = db && teamSnapshots(db)
  const streams = new Map()
  function notify(client, message) {
    if (client.destroyed || client.writableEnded) return
    try { client.write(message) } catch { client.destroy() }
  }
  function subscribe(teamId, res) {
    res.on('error', () => res.destroy())
    if (!streams.has(teamId)) streams.set(teamId, new Set())
    const subscribers = streams.get(teamId)
    subscribers.add(res)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    })
    res.write(': connected\n\n')
    const timer = setInterval(() => notify(res, ': heartbeat\n\n'), 20000).unref()
    res.once('close', () => {
      clearInterval(timer)
      subscribers.delete(res)
      if (!subscribers.size) streams.delete(teamId)
    })
  }
  let gateway
  const server = createServer(async (req, res) => {
    const json = (status, body, prefix) => {
      if (res.headersSent || res.destroyed) return
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      if (prefix) {
        res.write(prefix)
        return res.end(',"me":' + JSON.stringify(body) + '}')
      }
      res.end(JSON.stringify(body))
    }
    try {
      const { pathname: path, searchParams } = new URL(req.url, 'http://localhost')
      if (mode !== 'team' && path.startsWith('/api/agent/')) {
        gateway ??= import('./agent/gateway.mjs').then((m) => m.createGateway())
        return await (await gateway).handle(req, res, path, json, readBody)
      }
      if (path.startsWith('/api/') || path.startsWith('/media/')) {
        cors(req, res, origins)
        if (req.method === 'OPTIONS') {
          res.writeHead(204)
          return res.end()
        }
        if (req.method === 'GET' && path === '/api/config') {
          return json(200, { teamServer, ...(googleTemplateUrl ? { googleTemplateUrl } : {}) })
        }
        if (!db) fail(404, '此站点仅提供本地客户端，请连接队伍服务器')
        if (path.startsWith('/media/')) fail(404, '图片不存在')
        const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || ''
        if (path === '/api/map' || /^\/api\/booths\/[^/]+\/image$/.test(path)) {
          fail(410, '队伍服务器不再接收图片，请使用 http 或 https 链接')
        }
        const member = db.prepare('SELECT teamId,id FROM members WHERE token=?')
        // Private writes do not enter the shared receipt cache or team event stream.
        if (path === '/api/personal') {
          const owner = member.get(token)
          if (!owner) fail(401, '请先创建或加入队伍')
          const writing = req.method === 'POST'
          if (!writing && req.method !== 'GET') fail(405, '不支持此操作')
          res.setHeader('X-CMComp-Instance', instance)
          res.setHeader('Access-Control-Expose-Headers', 'X-CMComp-Instance')
          const data = writing ? await readBody(req, 8 * 1024 * 1024) : null
          if (writing && data.instance !== undefined && data.instance !== instance)
            fail(409, '个人购买需求已在其他设备修改，请重新同步', 'revision_conflict')
          const knownRevision = searchParams.has('instance') && searchParams.get('instance') !== instance
            ? null : searchParams.get('revision')
          return json(200, transact(db, writing, () =>
            personalList(db, owner.id, data, knownRevision, req.headers.accept === 'application/json; history=1')))
        }
        if (path === '/api/stream' && req.method === 'GET') {
          const owner = member.get(token)
          if (!owner) fail(401, '请先创建或加入队伍')
          return subscribe(owner.teamId, res)
        }
        const writing = req.method !== 'GET'
        const data =
          writing && (req.method !== 'DELETE' || Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding'])
            ? await readBody(req)
            : null
        let updated
        const result = transact(db, writing, () => {
          const receiptId = data?.operationId && text(data.operationId, true)
          const owner = writing && member.get(token)
          if (receiptId && owner) {
            // Only the client that durably removed a queued operation can retire
            // its receipt. Offline time alone never authorizes a second write.
            const ack = req.headers['x-cmcomp-ack']
            if (ack && ack !== receiptId)
              db.prepare('UPDATE receipts SET acknowledged=unixepoch() WHERE memberId=? AND operationId=? AND acknowledged IS NULL')
                .run(owner.id, ack)
            const prior = db
              .prepare('SELECT response FROM receipts WHERE memberId=? AND operationId=?')
              .get(owner.id, receiptId)
            if (prior) return JSON.parse(prior.response)
          }
          const value = api(db, req.method, path, token, data, undefined, snapshots)
          if (receiptId && owner) {
            db.prepare('DELETE FROM receipts WHERE rowid IN (SELECT rowid FROM receipts WHERE acknowledged < unixepoch()-604800 LIMIT 64)').run()
            db.prepare('INSERT INTO receipts(memberId,operationId,response) VALUES(?,?,?)').run(
              owner.id,
              receiptId,
              JSON.stringify(value),
            )
          }
          if (writing) updated = value.token ? member.get(value.token)?.teamId : owner?.teamId
          return value
        })
        if (updated) snapshots.invalidate(updated)
        if (!writing && path === '/api/team') return json(200, result.me, result.prefix)
        json(200, result)
        if (updated)
          for (const client of streams.get(updated) || []) notify(client, 'data: refresh\n\n')
      } else {
        if (mode === 'team') fail(404, '此站点仅提供队伍服务')
        await serveFile(path, req, res)
      }
    } catch (error) {
      if (!error.status) console.error(error)
      json(error.status || 500, {
        error: error.status ? error.message : '服务器出错，请稍后重试',
        reason: error.status && error.reason,
      })
    }
  })
  const close = server.close.bind(server)
  server.close = (callback) => {
    gateway?.then((g) => g.close())
    for (const subscribers of streams.values()) for (const res of subscribers) res.end()
    return close(callback)
  }
  server.on('close', () => db?.close())
  return server
}

function listenAddress(host, port) {
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`
}

export function startServer(app, host, port, label = 'CMComp') {
  function onListenError(error) {
    if (error.code === 'EADDRINUSE') {
      const address = listenAddress(error.address ?? host, error.port ?? port)
      console.error(`${label} 无法启动，${address} 已被占用 (EADDRINUSE)。请设置环境变量 PORT 后重试，例如 PORT=0 可自动选择空闲端口。`)
    } else {
      console.error(error)
    }
    process.exitCode = 1
    app.close()
  }
  app.once('error', onListenError)
  app.listen(port, host, () => {
    app.off('error', onListenError)
    console.log(`${label} http://${listenAddress(host, app.address().port)}`)
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close())
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  startServer(createApp(), process.env.HOST || '127.0.0.1', Number(process.env.PORT || 4317))
}
