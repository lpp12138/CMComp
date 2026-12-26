import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

function exchange(frames) {
  const entry = fileURLToPath(new URL('../agent/mcp.mjs', import.meta.url))
  const child = spawnSync(process.execPath, [entry], {
    encoding: 'utf8',
    input: frames.join('\n') + '\n',
    timeout: 8000,
    env: { ...process.env, CMCOMP_BRIDGE_KEY: '' },
  })
  assert.equal(child.status, 0, child.stderr || child.error?.message)
  return child.stdout.trim().split('\n').map((line) => JSON.parse(line))
}

test('stdio rejects unsafe numeric IDs and preserves exact string and safe integer IDs', () => {
  // Send raw decimal literals so the test process does not round them first.
  const ids = ['9007199254740993', '-9007199254740993', '"9007199254740993"', '9007199254740991', '0']
  const replies = exchange(ids.map((id) => '{"jsonrpc":"2.0","id":' + id + ',"method":"ping"}'))
  assert.deepEqual(replies.map((reply) => reply.id), [null, null, '9007199254740993', Number.MAX_SAFE_INTEGER, 0])
  for (const reply of replies.slice(0, 2)) assert.equal(reply.error.code, -32600)
  for (const reply of replies.slice(2)) assert.deepEqual(reply.result, {})
})

test('initialize rejects missing and non-string versions while retaining string negotiation', () => {
  const versions = [undefined, null, 42, [], {}, false, '2025-03-26', 'unknown']
  const replies = exchange(
    versions.map((protocolVersion, id) =>
      JSON.stringify({ jsonrpc: '2.0', id, method: 'initialize', params: { protocolVersion } }),
    ),
  )
  assert.equal(replies.length, versions.length)
  for (const reply of replies.slice(0, 6)) assert.equal(reply.error.code, -32602)
  assert.equal(replies[6].result.protocolVersion, '2025-03-26')
  assert.equal(replies[7].result.protocolVersion, '2025-11-25')
})
