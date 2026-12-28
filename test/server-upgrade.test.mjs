import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createApp } from '../server.mjs'

const team = { CMCOMP_MODE: 'team' }
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-upgrade-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function open(dir) {
  return new DatabaseSync(join(dir, 'cmcomp.sqlite'))
}
function snapshots(dir) {
  const path = join(dir, 'backups')
  return readdirSync(path).filter(name => name.endsWith('.sqlite')).map(name => join(path,name))
}
function legacy(dir) {
  const db = open(dir)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA wal_autocheckpoint=0;
    CREATE TABLE teams(id TEXT PRIMARY KEY, name TEXT, event TEXT, code TEXT UNIQUE);
    CREATE TABLE members(id TEXT PRIMARY KEY, teamId TEXT REFERENCES teams, name TEXT, token TEXT UNIQUE);
    CREATE TABLE booths(id TEXT PRIMARY KEY, teamId TEXT REFERENCES teams, name TEXT,
      day INTEGER, hall TEXT, space TEXT, x REAL, y REAL, note TEXT, circleUrl TEXT,
      socialUrl TEXT, marked INTEGER, menuUrl TEXT, imageUrl TEXT);
    CREATE TABLE items(id TEXT PRIMARY KEY, boothId TEXT REFERENCES booths, name TEXT,
      price INTEGER, quantity INTEGER, status TEXT, requesterId TEXT REFERENCES members,
      buyerId TEXT REFERENCES members);
    INSERT INTO teams VALUES('t','Team','C109','invite');
    INSERT INTO members VALUES('m','t','Member','old-key');
    INSERT INTO booths(id,teamId,name,day,hall,space) VALUES('b','t','Demo',1,'East','A01');
    INSERT INTO items VALUES('i','b','Book',500,2,'bought','m','m');
  `)
  return db
}
function assertLegacy(db) {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0)
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='personal_lists'").get().n, 0)
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('booths') WHERE name='progress'").get().n, 0)
  assert.equal(db.prepare('SELECT status FROM items').get().status, 'bought')
  assert.equal(db.prepare('SELECT token FROM members').get().token, 'old-key')
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
}
async function serve(dir, mode = 'team') {
  const server = createApp(dir, { CMCOMP_MODE: mode }).listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/team',
      { headers: { authorization: 'Bearer old-key' } })
    assert.equal(response.status, 200)
    const state = await response.json()
    assert.equal(state.code, 'invite')
    assert.equal(state.items[0].purchased, 2)
    assert.equal(state.booths[0].progress, 'bought')
    assert.equal(state.booths[0].creatorId, null)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

test('WAL snapshot precedes every migration step, authenticates old members and is not repeated on restart', async t => {
  const dir = directory(t)
  const writer = legacy(dir)
  try {
    await serve(dir)
  } finally {
    writer.close()
  }
  assert.equal(snapshots(dir).length,1)
  const copy = new DatabaseSync(snapshots(dir)[0], { readOnly: true })
  try { assertLegacy(copy) } finally { copy.close() }
  await serve(dir, 'combined')
  assert.equal(snapshots(dir).length,1)
  const db = open(dir)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,2)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  db.close()
})

test('an unavailable backup path blocks the upgrade before any schema change', t => {
  const dir = directory(t)
  const db = legacy(dir)
  writeFileSync(join(dir,'backups'),'blocked')
  assert.throws(() => createApp(dir, team))
  assertLegacy(db)
  db.close()
})

test('late DDL failure rolls back status conversion and retries reuse one verified snapshot', async t => {
  const dir = directory(t)
  const db = legacy(dir)
  db.exec('CREATE TABLE receipt_cleanup (id TEXT)')
  db.close()
  for (let i=0; i<2; i++) {
    assert.throws(() => createApp(dir,team), /receipt_cleanup/)
    const check = open(dir)
    assertLegacy(check)
    check.close()
    assert.equal(snapshots(dir).length,1)
  }
  const repair = open(dir)
  repair.exec('DROP TABLE receipt_cleanup')
  repair.close()
  await serve(dir)
  assert.equal(snapshots(dir).length,2)
})

test('a killed upgrade reopens in the original schema and can retry without restoring files manually', async t => {
  const dir = directory(t)
  legacy(dir).close()
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { DatabaseSync } from 'node:sqlite'
    import { createApp } from '${new URL('../server.mjs', import.meta.url).href}'
    const exec = DatabaseSync.prototype.exec
    DatabaseSync.prototype.exec = function(sql) {
      const result = exec.call(this,sql)
      if (sql.includes('DROP COLUMN buyerId')) process.kill(process.pid,'SIGKILL')
      return result
    }
    createApp()
  `], { env: {...process.env, DATA_DIR:dir, ...team}, timeout:15000 })
  assert.ifError(result.error)
  assert.equal(result.signal,'SIGKILL')
  const old = open(dir)
  assertLegacy(old)
  old.close()
  await serve(dir)
  assert.equal(snapshots(dir).length,1)
})

test('new installs, client-only mode and future database versions do not create upgrade backups', async t => {
  const dir = directory(t)
  for (const mode of ['web','combined']) {
    const server = createApp(dir,{CMCOMP_MODE:mode}).listen(0,'127.0.0.1')
    await once(server,'listening')
    await new Promise(resolve => server.close(resolve))
    if (mode === 'web') assert.ok(!existsSync(join(dir,'cmcomp.sqlite')))
  }
  const db = open(dir)
  db.exec('PRAGMA user_version=99')
  assert.throws(() => createApp(dir,team), /数据库版本/)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,99)
  db.close()
  assert.ok(!existsSync(join(dir,'backups')))
})

test('failed final integrity checks revert the entire migration and version marker', t => {
  const dir = directory(t)
  const db = legacy(dir)
  db.exec("PRAGMA foreign_keys=OFF; UPDATE items SET requesterId='missing'")
  db.close()
  assert.throws(() => createApp(dir,team), /完整性检查失败/)
  const original = open(dir)
  assertLegacy(original)
  assert.equal(original.prepare('SELECT requesterId FROM items').get().requesterId, 'missing')
  original.close()
  assert.equal(snapshots(dir).length,1)
})
