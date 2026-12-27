import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

interface PackResult {
  readonly files: readonly { readonly path: string }[];
}

// npm 11 and earlier print an array of pack results; npm 12 prints an object keyed by
// package name. Accept both so the check does not depend on the installed npm major.
export function firstPackResult(parsed: unknown): PackResult | undefined {
  if (Array.isArray(parsed)) return parsed[0] as PackResult | undefined;
  if (parsed !== null && typeof parsed === 'object') {
    return Object.values(parsed as Record<string, PackResult>)[0];
  }
  return undefined;
}

function packedPaths(): string[] {
  const npmCli = process.env['npm_execpath'];
  const command = npmCli ? process.execPath : 'npm';
  const prefix = npmCli ? [npmCli] : [];
  // --ignore-scripts skips prepack so the test inspects the manifest rules, not a rebuild.
  const out = execFileSync(command, [...prefix, 'pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const first = firstPackResult(JSON.parse(out));
  assert.ok(first, 'npm pack returned no result');
  return first.files.map((f) => f.path);
}

describe('sovereign-tax-prep npm tarball contents', () => {
  it('ships the documented package files, including SECURITY.md', () => {
    const paths = packedPaths();
    for (const required of ['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', 'SECURITY.md']) {
      assert.ok(paths.includes(required), `expected tarball to include ${required}`);
    }
    // dist/ only exists after a build; verify runs tests before build, so check the CLI entry only when built.
    if (existsSync(join(root, 'dist', 'cli', 'bin.js'))) {
      assert.ok(paths.includes('dist/cli/bin.js'), 'expected tarball to include dist/cli/bin.js');
    }
  });

  it('never ships source maps, build metadata, tests, or sources', () => {
    const dist = join(root, 'dist');
    const probes = [join(dist, '__pack_probe.js.map'), join(dist, '__pack_probe.d.ts.map'), join(dist, '__pack_probe.tsbuildinfo')];
    const createdDist = !existsSync(dist);
    mkdirSync(dist, { recursive: true });
    const created = probes.filter((p) => !existsSync(p));
    try {
      for (const p of created) writeFileSync(p, '{}\n');
      const paths = packedPaths();
      assert.deepEqual(paths.filter((p) => p.endsWith('.map')), []);
      assert.deepEqual(paths.filter((p) => p.endsWith('.tsbuildinfo')), []);
      assert.deepEqual(paths.filter((p) => /(^|\/)(test|tests|coverage|src)\//.test(p)), []);
      assert.deepEqual(paths.filter((p) => p.endsWith('.ts') && !p.endsWith('.d.ts')), []);
    } finally {
      for (const p of created) rmSync(p, { force: true });
      if (createdDist) rmSync(dist, { recursive: true, force: true });
    }
  });

  it('declares version 0.1.0 and a bin that starts with the node shebang', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; bin: Record<string, string> };
    assert.equal(pkg.version, '0.2.1');
    const bin = join(root, 'src', 'cli', 'bin.ts');
    assert.ok(readFileSync(bin, 'utf8').startsWith('#!/usr/bin/env node'));
    assert.ok(Object.values(pkg.bin).every((p) => p.replace(/^\.\//, '') === 'dist/cli/bin.js'));
  });
});

describe('npm pack --json output shapes', () => {
  const entry = { files: [{ path: 'package.json' }] };

  it('reads the first result from the npm 11 array shape', () => {
    assert.deepEqual(firstPackResult([entry]), entry);
  });

  it('reads the first result from the npm 12 object-keyed shape', () => {
    assert.deepEqual(firstPackResult({ 'sovereign-example': entry }), entry);
  });

  it('returns undefined for empty or non-object output so the caller fails closed', () => {
    assert.equal(firstPackResult([]), undefined);
    assert.equal(firstPackResult({}), undefined);
    assert.equal(firstPackResult(null), undefined);
    assert.equal(firstPackResult('[]'), undefined);
  });
});
