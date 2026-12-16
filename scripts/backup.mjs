import { mkdirSync, mkdtempSync, linkSync, rmSync, copyFileSync, constants } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

const dir = process.env.DATA_DIR || 'data'
const stamp = new Date().toISOString().replaceAll(':', '-')
const output = resolve(process.argv[2] || join(dir, 'backups', `cmcomp-${stamp}.sqlite`))
const source = new DatabaseSync(join(dir, 'cmcomp.sqlite'), { readOnly: true })
let scratch
try {
  source.exec("PRAGMA busy_timeout = 5000")
  mkdirSync(dirname(output), { recursive: true })
  scratch = mkdtempSync(join(dirname(output), '.cmcomp-backup-'))
  const snapshot = join(scratch, 'cmcomp.sqlite')
  await backup(source, snapshot)
  // Publish only a finished snapshot. Never replace an existing backup or the live database.
  try {
    linkSync(snapshot, output)
  } catch (err) {
    if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV'].includes(err.code)) throw err
    copyFileSync(snapshot, output, constants.COPYFILE_EXCL)
  }
  console.log(output)
} finally {
  source.close()
  if (scratch) rmSync(scratch, { recursive: true, force: true })
}
