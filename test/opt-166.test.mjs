import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const localSdk = fileURLToPath(new URL('../.cache/dotnet/dotnet', import.meta.url))
const dotnet = existsSync(localSdk) ? localSdk : 'dotnet'
const sdk = spawnSync(dotnet, ['--list-sdks'], { encoding: 'utf8' })

const net10 = [...(sdk.stdout ?? '').matchAll(/^(10\.\S+) \[(.+)\]/gm)].at(-1)

test('WebView2 startup preserves the original error when logging fails', {
  skip: !net10 && '.NET 10 SDK required'
}, t => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-166-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = readFileSync(new URL('../windows/Program.cs', import.meta.url), 'utf8')
  const initialize = source.slice(source.indexOf('async void Initialize('), source.indexOf('async void Receive('))
  // Run the production catch block with real filesystem failures and a headless dialog.
  const handler = initialize.match(/catch \(Exception ex\)[\s\S]*\}\s*$/)?.[0]
  assert.ok(handler)
  writeFileSync(join(dir, 'Program.cs'), `
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Diagnostics;
class Probe {
    static class Environment {
        public enum SpecialFolder { LocalApplicationData }
        public static string GetFolderPath(SpecialFolder _) => Directory.GetCurrentDirectory();
    }
    enum MessageBoxButtons { OK }
    enum MessageBoxIcon { Error }
    static class MessageBox {
        public static void Show(Probe owner, string message, string title, MessageBoxButtons buttons, MessageBoxIcon icon)
            => owner.events.Add(message);
    }
    readonly List<string> events = new();
    bool IsDisposed => false;
    void Close() => events.Add("closed");
    void Start() {
        try { throw new InvalidOperationException("original WebView2 error"); }
        ${handler}
    static void Check() {
        var window = new Probe();
        window.Start();
        if (!window.events.SequenceEqual(new[] { "original WebView2 error", "closed" }))
            throw new Exception("Lost original dialog or close");
    }
    static void Main() {
        File.WriteAllText("CMComp", "blocks directory creation");
        Check();
        File.Delete("CMComp");
        Directory.CreateDirectory("CMComp/startup.log");
        Check();
        Directory.Delete("CMComp/startup.log");
        Check();
        if (!File.ReadAllText("CMComp/startup.log").Contains("original WebView2 error"))
            throw new Exception("Missing startup log");
    }
}`)
  // This headless probe only uses the BCL. Compile against the SDK's
  // reference assemblies without a project restore or a NuGet feed.
  const [, version, sdkDir] = net10
  const compiler = join(sdkDir, version, 'Roslyn', 'bincore', 'csc.dll')
  const packs = join(sdkDir, '..', 'packs', 'Microsoft.NETCore.App.Ref')
  const pack = readdirSync(packs).filter(v => v.startsWith('10.0.'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
  assert.ok(pack, 'Missing .NET 10 reference assemblies')
  const refs = join(packs, pack, 'ref', 'net10.0')
  function run(...args) {
    const result = spawnSync(dotnet, args, {
      cwd: dir, encoding: 'utf8', env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' }
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stdout + result.stderr)
  }
  run(compiler, '-noconfig', '-nostdlib', '-out:Probe.dll',
    ...readdirSync(refs).filter(f => f.endsWith('.dll')).map(f => '-r:' + join(refs, f)), 'Program.cs')
  writeFileSync(join(dir, 'Probe.runtimeconfig.json'), JSON.stringify({
    runtimeOptions: { tfm: 'net10.0', framework: { name: 'Microsoft.NETCore.App', version: '10.0.0' } }
  }))
  run('Probe.dll')
})
