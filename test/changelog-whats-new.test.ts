/**
 * Keep a Changelog delta aggregation, user-initiated check-update notes,
 * and dismissible first-launch What's New state.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  changelogDeltaHasNotes,
  compareSemver,
  computeChangelogDelta,
  formatChangelogDelta,
  isVaultPath,
  markVersionSeen,
  normalizeVersion,
  parseChangelogMarkdown,
  parseGitHubReleases,
  readLastSeenVersion,
  runCli,
  shouldShowWhatsNew,
  startLocalUiServer,
} from '../src/index.ts';
import { readLocalChangelogMarkdown } from '../src/cli/changelog-load.ts';
import { executeCheckUpdateCommand, executeWhatsNewCommand, resolveWhatsNewStatePath } from '../src/cli/whats-new-command.ts';
import { buildWhatsNewView, dismissWhatsNew, renderWhatsNewBanner } from '../src/ui/whats-new-panel.ts';

const MULTI_VERSION = `# Changelog

## [Unreleased]

### Features

- Unreleased note that What's New includes at the latest release.

## [0.3.0] - 2026-12-26

### Features

- Added collated print packages.

### Tax-law updates

- TY2026 OBBBA senior deduction on Form 1040 line 13a.

## [0.2.0] - 2026-12-25

### Bug fixes

- Fixed Louisiana withholding credit.

### Features

- Added entity-to-owner K-1 flow-through.

## [0.1.0] - 2026-12-24

### Features

- Initial release.
`;

describe('Changelog delta and What\'s New state', () => {
  it('parses Keep a Changelog sections and aggregates skipped versions', () => {
    const releases = parseChangelogMarkdown(MULTI_VERSION);
    assert.equal(releases[0]?.version, 'unreleased');
    const delta = computeChangelogDelta(MULTI_VERSION, '0.1.0', '0.3.0');
    assert.deepEqual(delta.releases.map((r) => r.version), ['unreleased', '0.3.0', '0.2.0']);
    assert.ok(delta.features.includes('Added collated print packages.'));
    assert.ok(delta.features.includes('Added entity-to-owner K-1 flow-through.'));
    assert.ok(delta.bugFixes.includes('Fixed Louisiana withholding credit.'));
    assert.ok(delta.taxLawUpdates.includes('TY2026 OBBBA senior deduction on Form 1040 line 13a.'));
    assert.ok(delta.features.includes('Unreleased note that What\'s New includes at the latest release.'));
    assert.equal(delta.releases[0]?.version, 'unreleased');
    const text = formatChangelogDelta(delta, 'text');
    assert.ok(text.includes("What's New (v0.1.0 -> v0.3.0)"));
    assert.ok(text.includes('Tax-Law / Statutory Updates'));
    assert.equal(computeChangelogDelta('not a changelog', '0.1.0', '0.2.0').features.length, 0);
    assert.equal(computeChangelogDelta(MULTI_VERSION, 'nope', '0.2.0').releases.length, 0);
  });

  it('includes Unreleased notes when the package version is still the latest release', () => {
    const currentChangelog = `# Changelog

## [Unreleased]

### Features

- Shared entity-profile.json import landed after 0.1.0.

## [0.1.0] - 2026-12-25

### Features

- Initial release.
`;
    const current = computeChangelogDelta(currentChangelog, '0.1.0', '0.1.0');
    assert.equal(current.releases[0]?.version, 'unreleased');
    assert.ok(current.features.includes('Shared entity-profile.json import landed after 0.1.0.'));
    assert.equal(changelogDeltaHasNotes(current), true);
    const fromScratch = computeChangelogDelta(currentChangelog, '0.0.0', '0.1.0');
    assert.ok(fromScratch.features.includes('Shared entity-profile.json import landed after 0.1.0.'));
    assert.ok(fromScratch.features.includes('Initial release.'));
    const historical = computeChangelogDelta(MULTI_VERSION, '0.1.0', '0.2.0');
    assert.equal(historical.features.includes('Unreleased note that What\'s New includes at the latest release.'), false);
    assert.deepEqual(historical.releases.map((r) => r.version), ['0.2.0']);
    const onlyUnreleased = computeChangelogDelta('## [Unreleased]\n\n### Features\n\n- Draft highlight.\n', '0.1.0', '0.1.0');
    assert.ok(onlyUnreleased.features.includes('Draft highlight.'));
  });

  it('parses GitHub Release objects and formats markdown or json', () => {
    const delta = computeChangelogDelta([
      { tag_name: 'v0.2.0', body: '### Features\n\n- Added K-1 flow-through.\n', published_at: '2026-12-25T00:00:00Z' },
      { tag_name: 'v0.1.0', body: '- Initial release.\n', published_at: '2026-12-24T00:00:00Z' },
    ], '0.1.0', '0.2.0');
    assert.ok(delta.features.includes('Added K-1 flow-through.'));
    assert.ok(formatChangelogDelta(delta, 'markdown').includes('## What\'s New'));
    assert.ok(formatChangelogDelta(delta, 'json').includes('"fromVersion"'));
    assert.equal(parseGitHubReleases(null).length, 0);
  });

  it('refuses vault paths and persists dismissible first-launch state', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-whats-new-'));
    try {
      const statePath = join(dir, 'whats-new.json');
      assert.equal(isVaultPath(join(dir, 'vault', 'whats-new.json')), true);
      assert.equal(isVaultPath(join(dir, '.sovereign-vault', 'state.json')), true);
      assert.equal(readLastSeenVersion(join(dir, 'vault', 'whats-new.json')), null);
      assert.equal(markVersionSeen(join(dir, 'vault', 'whats-new.json'), '0.1.0'), false);
      assert.equal(shouldShowWhatsNew(join(dir, 'sovereign-vault', 'whats-new.json'), '0.1.0'), false);
      assert.equal(shouldShowWhatsNew(statePath, '0.1.0'), true);
      assert.equal(markVersionSeen(statePath, '0.1.0'), true);
      assert.equal(readLastSeenVersion(statePath), '0.1.0');
      assert.equal(shouldShowWhatsNew(statePath, '0.1.0'), false);
      assert.equal(shouldShowWhatsNew(statePath, '0.2.0'), true);
      writeFileSync(statePath, '{not json');
      assert.equal(readLastSeenVersion(statePath), null);
      assert.equal(resolveWhatsNewStatePath({ SOVEREIGN_WHATS_NEW_STATE: statePath }, dir), statePath);
      assert.ok(resolveWhatsNewStatePath({ XDG_CONFIG_HOME: dir }, dir).includes('sovereign-tax-prep'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('prints a local changelog delta from user-initiated check-update and whats-new', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-update-cli-'));
    const statePath = join(dir, 'whats-new.json');
    const prev = process.env['SOVEREIGN_WHATS_NEW_STATE'];
    process.env['SOVEREIGN_WHATS_NEW_STATE'] = statePath;
    try {
      const run = async (argv: string[]) => {
        const out: string[] = [];
        const err: string[] = [];
        const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t), argv1: join(process.cwd(), 'src/cli/bin.ts'), env: process.env, cwd: process.cwd() });
        return { code, stdout: out.join('\n'), stderr: err.join('\n') };
      };
      const check = await run(['check-update', '--from', '0.0.0']);
      assert.equal(check.code, 0);
      assert.ok(check.stdout.includes('Zero-telemetry mode'));
      assert.ok(check.stdout.includes("What's New"));
      assert.ok(check.stdout.includes('entity-profile.json'));
      assert.equal(readLastSeenVersion(statePath), null);

      const sameVersion = await run(['check-update', '--from', '0.1.0']);
      assert.equal(sameVersion.code, 0);
      assert.ok(sameVersion.stdout.includes('entity-profile.json'));

      const first = await run(['whats-new']);
      assert.equal(first.code, 0);
      assert.ok(first.stdout.includes("What's New"));
      assert.equal(readLastSeenVersion(statePath), '0.2.1');

      const second = await run(['whats-new']);
      assert.equal(second.stdout, 'No unseen release notes.');
      const peek = await run(['whats-new', '--peek', '--all']);
      assert.equal(peek.code, 0);
      assert.ok(peek.stdout.includes("What's New"));
      const json = await run(['whats-new', '--json', '--all']);
      assert.equal(JSON.parse(json.stdout).version, '0.2.1');
      assert.equal((await run(['whats-new', '--bogus'])).code, 1);
      assert.equal((await run(['check-update', '--from'])).code, 1);

      const vaultOut: string[] = [];
      const vaultErr: string[] = [];
      const vaultCode = executeWhatsNewCommand([], {
        stdout: (t) => vaultOut.push(t),
        stderr: (t) => vaultErr.push(t),
        statePath: join(dir, 'vault', 'whats-new.json'),
        changelogMarkdown: MULTI_VERSION,
      });
      assert.equal(vaultCode, 1);
      assert.ok(vaultErr.join('\n').includes('vault'));

      const injected: string[] = [];
      executeCheckUpdateCommand(['--from', '0.1.0'], {
        stdout: (t) => injected.push(t),
        stderr: () => undefined,
        changelogMarkdown: MULTI_VERSION,
        statePath,
      });
      assert.ok(injected.join('\n').includes('No documented changes') || injected.join('\n').includes("What's New"));
    } finally {
      if (prev === undefined) delete process.env['SOVEREIGN_WHATS_NEW_STATE'];
      else process.env['SOVEREIGN_WHATS_NEW_STATE'] = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shows a dismissible first-launch What\'s New banner in the local Web UI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ui-whats-new-'));
    const started = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const html = await (await fetch(`${started.url}/`)).text();
      assert.ok(html.includes('id="whats-new-banner"'));
      assert.ok(html.includes("What's New"));
      const panels = ['deadlines', 'esign', 'entity', 'govform', 'clientreturn', 'compute', 'package', 'whatif', 'estimates', 'worksheets', 'compliance', 'license'];
      const rendered = Array.from(html.matchAll(/<button [^>]*data-tab="([a-z]+)"/g), m => m[1]);
      assert.deepEqual(rendered, panels);
      for (const id of panels) {
        assert.ok(html.includes(`aria-controls="panel-${id}"`));
        assert.ok(html.includes(`id="panel-${id}"`));
      }
      const status = await (await fetch(`${started.url}/api/whats-new`)).json() as { show: boolean };
      assert.equal(status.show, true);
      const dismissed = await fetch(`${started.url}/api/whats-new/dismiss`, { method: 'POST' });
      assert.equal(dismissed.status, 200);
      const after = await (await fetch(`${started.url}/`)).text();
      assert.equal(after.includes('id="whats-new-banner"'), false);
      const hidden = await (await fetch(`${started.url}/api/whats-new`)).json() as { show: boolean };
      assert.equal(hidden.show, false);
      const changelog = readFileSync(join(process.cwd(), 'CHANGELOG.md'), 'utf8');
      assert.ok(changelog.includes('## [Unreleased]'));
      assert.ok(changelog.includes('### Tax-law updates'));
      assert.ok(changelog.includes('TY2025 / TY2026 OBBBA `$6,000`'));
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers fail-safe parser, formatter, loader, and state branches', () => {
    assert.deepEqual(parseChangelogMarkdown(null), []);
    assert.deepEqual(parseChangelogMarkdown('   '), []);
    assert.deepEqual(parseGitHubReleases(null), []);
    const classified = parseChangelogMarkdown([
      '## [0.4.0] - 2026-12-26',
      '- Added a feature without a section.',
      '- New helper without a section.',
      '- Fixed a bug without a section.',
      '- Fix another bug without a section.',
      '- Tax-law note without a section.',
      '- Statutory note without a section.',
      '- Ordinary changed note.',
      '-   ',
      '### Features:',
      '- Sectioned feature.',
      '### Unknown heading',
      '- Mapped to changed.',
      '## not-a-version',
    ].join('\r\n'));
    assert.ok(classified[0]?.features.includes('Added a feature without a section.'));
    assert.ok(classified[0]?.features.includes('New helper without a section.'));
    assert.ok(classified[0]?.bugFixes.includes('Fixed a bug without a section.'));
    assert.ok(classified[0]?.bugFixes.includes('Fix another bug without a section.'));
    assert.ok(classified[0]?.taxLawUpdates.includes('Tax-law note without a section.'));
    assert.ok(classified[0]?.taxLawUpdates.includes('Statutory note without a section.'));
    assert.ok(classified[0]?.changed.includes('Ordinary changed note.'));
    assert.ok(classified[0]?.changed.includes('Mapped to changed.'));

    const stamped = parseGitHubReleases([
      { tag_name: 'v0.2.0', body: '## [0.2.0]\n\n### Features\n\n- Dated from GitHub.\n', published_at: '2026-12-25T12:00:00Z' },
      { tag_name: 'v0.2.0', body: '- duplicate skipped.\n' },
      { tag_name: 'not-semver', body: '- ignored.\n' },
      { body: '- missing tag.\n' },
      { tag_name: '   ', body: '- blank tag.\n' },
      'nope',
      { tag_name: 'v0.5.0', body: null, published_at: 'not-a-date' },
      { tag_name: 'v0.6.0', body: '## [0.6.0] - 2026-12-20\n\n### Features\n\n- Already dated.\n', published_at: '2026-12-25T00:00:00Z' },
      { tag_name: 'v0.7.0', body: '## [0.7.0]\n\n### Features\n\n- No published date.\n' },
    ]);
    assert.equal(stamped[0]?.date, '2026-12-25');
    assert.equal(stamped.find((r) => r.version === '0.6.0')?.date, '2026-12-20');
    assert.equal(stamped.find((r) => r.version === '0.7.0')?.date, null);
    assert.equal(stamped.some((r) => r.version === '0.5.0'), true);

    assert.equal(computeChangelogDelta(42, '0.1.0', '0.2.0').releases.length, 0);
    assert.equal(computeChangelogDelta(MULTI_VERSION, 1, '0.3.0').releases.length, 0);
    assert.equal(changelogDeltaHasNotes(computeChangelogDelta('', '0.1.0', '0.2.0')), false);
    assert.equal(computeChangelogDelta([{ tag_name: 'v0.3.0', body: MULTI_VERSION }], '0.2.0', '0.3.0').releases[0]?.version, 'unreleased');
    assert.ok(formatChangelogDelta(null).includes('No documented changes'));
    assert.ok(formatChangelogDelta({ features: ['Only feature.'] }, 'markdown').includes('### New Features'));
    assert.ok(formatChangelogDelta({ fromVersion: 'custom', toVersion: 'also-custom', changed: ['Keep raw.'] }).includes('custom -> also-custom'));
    assert.ok(formatChangelogDelta({ features: ['Json feature.'] }, 'json').includes('Json feature.'));
    assert.ok(formatChangelogDelta({ features: ['Unknown format.'] }, 'yaml' as 'text').includes('Unknown format.'));
    assert.equal(normalizeVersion(1), null);
    assert.equal(normalizeVersion('v1.2.3'), '1.2.3');
    assert.equal(compareSemver('1.2.3', '1.2.3'), 0);
    assert.equal(compareSemver('1.2.2', '1.2.3'), -1);
    assert.equal(compareSemver('v2.0.0', '1.9.9'), 1);
    assert.equal(compareSemver('1.0.0', '1.1.0'), -1);
    assert.equal(isVaultPath(1), false);
    assert.equal(isVaultPath('   '), false);

    const dir = mkdtempSync(join(tmpdir(), 'stax-cov-'));
    try {
      assert.equal(readLastSeenVersion(''), null);
      assert.equal(readLastSeenVersion('bad\0path'), null);
      assert.equal(shouldShowWhatsNew(join(dir, 'missing.json'), 'nope'), false);
      assert.equal(shouldShowWhatsNew(join(dir, 'vault', 'state.json'), '0.1.0'), false);
      assert.equal(markVersionSeen(join(dir, 'state.json'), 'nope'), false);
      mkdirSync(join(dir, 'as-dir.json'));
      assert.equal(readLastSeenVersion(join(dir, 'as-dir.json')), null);
      writeFileSync(join(dir, 'huge.json'), 'x'.repeat(5000));
      assert.equal(readLastSeenVersion(join(dir, 'huge.json')), null);
      writeFileSync(join(dir, 'bad-ver.json'), JSON.stringify({ lastSeenVersion: 'nope' }));
      assert.equal(readLastSeenVersion(join(dir, 'bad-ver.json')), null);
      writeFileSync(join(dir, 'bad-json.json'), '{');
      assert.equal(readLastSeenVersion(join(dir, 'bad-json.json')), null);
      writeFileSync(join(dir, 'blocked'), 'x');
      assert.equal(markVersionSeen(join(dir, 'blocked', 'state.json'), '0.1.0'), false);
      assert.equal(markVersionSeen(join(dir, 'no-parent', 'nested', 'state.json'), '0.1.0'), true);
      assert.equal(shouldShowWhatsNew(join(dir, 'no-parent', 'nested', 'state.json'), '0.1.0'), false);
      assert.equal(shouldShowWhatsNew(join(dir, 'no-parent', 'nested', 'state.json'), '0.2.0'), true);

      assert.equal(readLocalChangelogMarkdown(undefined, ''), null);
      assert.equal(readLocalChangelogMarkdown('', dir), null);
      assert.equal(readLocalChangelogMarkdown(join(dir, 'missing-bin.js'), dir), null);
      assert.equal(readLocalChangelogMarkdown('/', dir), null);
      mkdirSync(join(dir, 'pkg'));
      writeFileSync(join(dir, 'pkg', 'package.json'), '{"name":"x"}\n');
      assert.equal(readLocalChangelogMarkdown(join(dir, 'pkg', 'bin.js'), join(dir, 'pkg')), null);
      mkdirSync(join(dir, 'pkg', 'CHANGELOG.md'));
      assert.equal(readLocalChangelogMarkdown(join(dir, 'pkg', 'bin.js'), join(dir, 'pkg')), null);
      rmSync(join(dir, 'pkg', 'CHANGELOG.md'), { recursive: true, force: true });
      writeFileSync(join(dir, 'pkg', 'CHANGELOG.md'), 'x'.repeat(1_048_577));
      assert.equal(readLocalChangelogMarkdown(join(dir, 'pkg', 'bin.js'), join(dir, 'pkg')), null);
      writeFileSync(join(dir, 'pkg', 'CHANGELOG.md'), '# Changelog\n');
      const linkedTarget = join(dir, 'pkg', 'CHANGELOG.real.md');
      writeFileSync(linkedTarget, '# linked changelog\n');
      rmSync(join(dir, 'pkg', 'CHANGELOG.md'));
      symlinkSync(linkedTarget, join(dir, 'pkg', 'CHANGELOG.md'));
      assert.equal(readLocalChangelogMarkdown(join(dir, 'pkg', 'bin.js'), join(dir, 'pkg')), null);
      rmSync(join(dir, 'pkg', 'CHANGELOG.md'));
      writeFileSync(join(dir, 'pkg', 'CHANGELOG.md'), '# Changelog\n');
      mkdirSync(join(dir, 'cwd-notes'));
      writeFileSync(join(dir, 'cwd-notes', 'CHANGELOG.md'), '# from cwd\n');
      assert.equal(readLocalChangelogMarkdown(join(dir, 'pkg', 'bin.js'), join(dir, 'cwd-notes')), '# Changelog\n');
      rmSync(join(dir, 'pkg', 'CHANGELOG.md'));
      assert.equal(readLocalChangelogMarkdown(join(dir, 'pkg', 'bin.js'), join(dir, 'cwd-notes')), '# from cwd\n');
      const nested = join(dir, 'a', 'b', 'c', 'd', 'e', 'f', 'g');
      mkdirSync(nested, { recursive: true });
      assert.equal(readLocalChangelogMarkdown(join(nested, 'bin.js'), dir), null);

      const emptyNotes: string[] = [];
      executeWhatsNewCommand([], {
        stdout: (t) => emptyNotes.push(t),
        stderr: () => undefined,
        statePath: join(dir, 'empty-notes.json'),
        changelogMarkdown: '# Changelog\n',
      });
      assert.ok(emptyNotes.join('\n').includes('No documented changes'));

      const vaultDir = join(dir, 'vault');
      mkdirSync(vaultDir);
      assert.equal(buildWhatsNewView(vaultDir).show, false);
      assert.equal(dismissWhatsNew(vaultDir, '0.1.0'), false);
      assert.equal(renderWhatsNewBanner({ show: false, version: '0.1.0', text: '' }), '');

      const uiDir = join(dir, 'ui-data');
      mkdirSync(uiDir);
      const first = buildWhatsNewView(uiDir);
      assert.equal(first.show, true);
      assert.ok(first.text.length > 0);
      assert.equal(dismissWhatsNew(uiDir, first.version), true);
      assert.equal(buildWhatsNewView(uiDir).show, false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
