import {
  chmodSync, closeSync, constants, copyFileSync, createReadStream, fsyncSync, linkSync,
  mkdirSync, mkdtempSync, openSync, rmSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

const dir = process.env.DATA_DIR || 'data'
const upgrade = process.argv[2] === '--before-upgrade'
const version = process.argv[3]
if (upgrade && !/^\d+$/.test(version)) throw Error('缺少升级目标版本')
const stamp = new Date().toISOString().replaceAll(':', '-')
const folder = resolve(dir, 'backups')
let output = upgrade ? null : resolve(process.argv[2] || join(folder, `cmcomp-${stamp}.sqlite`))

async function digest(file) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  return hash.digest('hex')
}

function sync(file) {
  const fd = openSync(file, 'r')
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

const source = new DatabaseSync(join(dir, 'cmcomp.sqlite'), { readOnly: true })
let scratch
try {
  source.exec('PRAGMA busy_timeout = 5000')
  const parent = upgrade ? folder : dirname(output)
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  scratch = mkdtempSync(join(parent, '.cmcomp-backup-'))
  const snapshot = join(scratch, 'cmcomp.sqlite')
  await backup(source, snapshot)
  chmodSync(snapshot, 0o600)
  let hash
  if (upgrade) {
    const check = new DatabaseSync(snapshot, { readOnly: true })
    try {
      if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
        throw Error('升级前备份完整性检查失败')
    } finally {
      check.close()
    }
    // Docker restart loops must not leave a new copy of the same failed
    // migration on every attempt. Never trust the name of an existing file.
    hash = await digest(snapshot)
    output = join(parent, `cmcomp-before-v${version}-${hash}.sqlite`)
  }
  // Publish only a finished snapshot. Never replace an existing backup or the live database.
  try {
    try {
      linkSync(snapshot, output)
    } catch (err) {
      if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(err.code)) throw err
      copyFileSync(snapshot, output, constants.COPYFILE_EXCL)
    }
  } catch (err) {
    if (!upgrade || err.code !== 'EEXIST') throw err
  }
  if (upgrade) {
    if (await digest(output) !== hash) throw Error('升级前备份内容不一致')
    sync(output)
    if (process.platform !== 'win32') {
      sync(parent)
      sync(resolve(dir))
    }
  }
  console.log(output)
} finally {
  source.close()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
}
