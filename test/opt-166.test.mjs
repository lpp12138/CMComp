import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const localSdk = fileURLToPath(new URL('../.cache/dotnet/dotnet', import.meta.url))
const dotnet = existsSync(localSdk) ? localSdk : 'dotnet'
const sdk = spawnSync(dotnet, ['--list-sdks'], { encoding: 'utf8' })

test('WebView2 startup preserves the original error when logging fails', {
  skip: !/^10\./m.test(sdk.stdout ?? '') && '.NET 10 SDK required'
}, t => {
  const dir = mkdtempSync(join(tmpdir(), 'cmcomp-166-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // Select the same SDK major checked above even when newer SDKs coexist.
  writeFileSync(join(dir, 'global.json'), JSON.stringify({
    sdk: { version: '10.0.100', rollForward: 'latestFeature' }
  }))
  const source = readFileSync(new URL('../windows/Program.cs', import.meta.url), 'utf8')
  const initialize = source.slice(source.indexOf('async void Initialize('), source.indexOf('async void Receive('))
  // Run the production catch block with real filesystem failures and a headless dialog.
  const handler = initialize.match(/catch \(Exception ex\)[\s\S]*\}\s*$/)?.[0]
  assert.ok(handler)
  writeFileSync(join(dir, 'Probe.csproj'), `<Project Sdk="Microsoft.NET.Sdk">
    <PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType>
    <ImplicitUsings>enable</ImplicitUsings></PropertyGroup></Project>`)
  writeFileSync(join(dir, 'Program.cs'), `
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
  const run = spawnSync(dotnet, ['run', '--project', 'Probe.csproj', '-p:NuGetAudit=false'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' }
  })
  assert.equal(run.status, 0, run.stdout + run.stderr)
})
