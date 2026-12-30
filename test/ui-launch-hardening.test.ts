/**
 * Local UI launch hardening: loopback host, port parsing, and shell-free browser open.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertSafeUiOpenUrl,
  openLocalUiBrowser,
  planBrowserOpen,
  runCli,
} from '../src/index.ts';
import { executeUiCommand, launchUiFromCli } from '../src/cli/ui-command.ts';

describe('Local UI launch hardening', () => {
  it('plans shell-free browser open commands for Linux, macOS, and Windows', () => {
    const url = 'http://127.0.0.1:4173';
    assert.deepEqual(planBrowserOpen(url, 'linux'), { file: 'xdg-open', args: [url] });
    assert.deepEqual(planBrowserOpen(url, 'darwin'), { file: 'open', args: [url] });
    assert.deepEqual(planBrowserOpen(url, 'win32'), { file: 'cmd.exe', args: ['/d', '/s', '/c', 'start', '', url] });
    assert.deepEqual(planBrowserOpen('http://[::1]:4173', 'linux').args, ['http://[::1]:4173']);
    assert.equal(assertSafeUiOpenUrl(url), url);
    assert.throws(() => assertSafeUiOpenUrl('http://0.0.0.0:4173'), /non-loopback/);
    assert.throws(() => planBrowserOpen('https://example.com', 'linux'), /non-loopback/);
    assert.throws(() => planBrowserOpen('http://127.0.0.1:4173 & calc.exe', 'win32'), /non-loopback/);
    let detached = false;
    openLocalUiBrowser(url, {
      platform: 'win32',
      spawnFn: (file, args, options) => {
        assert.equal(file, 'cmd.exe');
        assert.deepEqual(args, ['/d', '/s', '/c', 'start', '', url]);
        assert.equal(options.shell, false);
        return { unref: () => { detached = true; } };
      },
    });
    assert.equal(detached, true);
  });

  it('opens the browser with spawn options that disable the shell and detach the child', () => {
    const calls: { file: string; args: readonly string[]; shell: boolean; detached: boolean; timeout: number }[] = [];
    let unrefCount = 0;
    openLocalUiBrowser('http://127.0.0.1:4173', {
      platform: 'linux',
      spawnFn: (file, args, options) => {
        calls.push({ file, args, shell: options.shell, detached: options.detached, timeout: options.timeout });
        return { unref: () => { unrefCount += 1; } };
      },
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.file, 'xdg-open');
    assert.equal(calls[0]?.shell, false);
    assert.equal(calls[0]?.detached, true);
    assert.equal(calls[0]?.timeout, 15_000);
    assert.equal(unrefCount, 1);
  });

  it('rejects invalid ports, conflicting open flags, and non-loopback hosts from the CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ui-launch-'));
    try {
      const run = async (argv: string[]) => {
        const out: string[] = [];
        const err: string[] = [];
        const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
        return { code, stdout: out.join('\n'), stderr: err.join('\n') };
      };
      assert.equal((await run(['ui', '--data-dir', dir, '--port', 'abc'])).code, 1);
      assert.ok((await run(['ui', '--data-dir', dir, '--port', 'abc'])).stderr.includes('integer'));
      assert.equal((await run(['ui', '--data-dir', dir, '--host', '0.0.0.0', '--port', '0'])).code, 1);
      assert.equal((await run(['ui', '--data-dir', dir, '--open', '--no-open', '--port', '0'])).code, 1);
      assert.equal((await run(['ui', '--data-dir', '--port', '0'])).code, 1);
      assert.equal((await run(['ui', '--entity-profile', '--port', '0'])).code, 1);
      assert.equal(await executeUiCommand(['ui', '--port', 'abc'], { stdout: () => undefined, stderr: () => undefined }).catch(() => 1), 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('starts the UI with --no-open and default loopback host without launching a browser', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ui-noopen-'));
    const out: string[] = [];
    const err: string[] = [];
    const started = await launchUiFromCli(
      ['ui', '--data-dir', dir, '--port', '0', '--host', '127.0.0.1', '--no-open'],
      { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    );
    try {
      assert.ok(out.join('\n').includes('http://127.0.0.1:'));
      const health = await fetch(`${started.url}/api/health`);
      assert.equal(health.status, 200);
      await health.json();
      assert.equal(err.length, 0);
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
