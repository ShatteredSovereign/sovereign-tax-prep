import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  dollars,
  runCli,
  startLocalUiServer,
} from '../src/index.ts';
import { detectInstallMode, getBuildAgeHint, isInteractiveTty } from '../src/cli/update-notice.ts';
import { getCrossHintForInputPath } from '../src/cli/help-links.ts';

describe('Standalone CLI (stax) & Local Web UI', () => {
  it('supports zero-telemetry update hints, install-mode detection, and neutral diagnostic cross-hints', () => {
    assert.equal(isInteractiveTty({ CI: 'true' }, true), false);
    assert.equal(isInteractiveTty({}, false), false);
    assert.equal(isInteractiveTty({}, true), true);
    assert.equal(getBuildAgeHint(new Date('2027-01-01T00:00:00Z')), null);
    assert.ok(getBuildAgeHint(new Date('2027-06-01T00:00:00Z'))?.includes('stax check-update'));
    assert.equal(detectInstallMode('/usr/local/lib/node_modules/sovereign-tax-prep/dist/cli/bin.js'), 'global');
    assert.equal(detectInstallMode('/workspace/project/dist/cli/bin.js'), 'local');
    assert.ok(getCrossHintForInputPath('w2.pdf')?.includes('sovereign-pdf-extract'));
    assert.ok(getCrossHintForInputPath('ledger.xlsx')?.includes('sovereign-ooxml-text-extract'));
    assert.ok(getCrossHintForInputPath('export.txf')?.includes('sovereign-tax-export'));
    assert.equal(getCrossHintForInputPath('return.json'), null);
  });

  it('executes stax CLI commands standalone (help, version, states, packs, manifest, terms, compute, mef, copies)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cli-'));
    try {
      const inputPath = join(dir, 'return.json');
      writeFileSync(inputPath, JSON.stringify({
        taxYear: 2025,
        filingStatus: 'single',
        filingMode: 'diy',
        selfSelectPin: { method: 'self-select-pin', taxpayerPin: '12345', taxpayerDob: '1990-01-01', priorYearAgiCents: dollars(80_000) },
        taxpayer: { firstName: 'Tyler', lastName: 'Tolbert', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main', city: 'Lake Charles', state: 'LA', zip: '70601' },
        w2s: [{ employerName: 'Co', employerEin: '72-1234567', wagesCents: dollars(90_000), federalWithheldCents: dollars(13_000), socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000) }],
      }));

      const run = async (argv: string[], interactive = false) => {
        const out: string[] = [];
        const err: string[] = [];
        const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t), interactive });
        return { code, stdout: out.join('\n'), stderr: err.join('\n') };
      };

      assert.equal((await run(['--version'])).code, 0);
      assert.ok((await run(['--help'], true)).stdout.includes('Star on GitHub'));
      assert.ok(!(await run(['--help'], false)).stdout.includes('Star on GitHub'));
      assert.equal(JSON.parse((await run(['states'])).stdout).totalJurisdictions, 51);
      assert.equal(JSON.parse((await run(['packs'])).stdout).length, 3);
      assert.equal(JSON.parse((await run(['manifest'])).stdout).moduleContractTag, 'sovereign.tax-prep.v1');
      const update = await run(['check-update']);
      assert.equal(update.code, 0);
      assert.ok(update.stdout.includes("What's New") || update.stdout.includes('Zero-telemetry mode'));
      assert.equal((await run(['feedback'])).code, 0);
      assert.equal(JSON.parse((await run(['terms', '--data-dir', dir, '--accept', 'Tyler'])).stdout).acceptedBy, 'Tyler');
      assert.equal(JSON.parse((await run(['compute', inputPath, '--state', 'LA'])).stdout).state.formId, 'IT-540');
      assert.equal(JSON.parse((await run(['client-copy', inputPath, '--state', 'LA'])).stdout).copyType, 'client-copy');
      assert.equal(JSON.parse((await run(['accountant-copy', inputPath])).stdout).copyType, 'accountant-preparer-copy');
      assert.equal(JSON.parse((await run(['mef', inputPath, '--software-id', '12345678', '--etin', '54321', '--efin', '720001'])).stdout).valid, true);
      assert.equal((await run(['compute', 'bad.pdf'])).code, 1);
      assert.equal((await run(['unknown-cmd'])).code, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves standalone Local Web UI with 4-pointed crown icon, Terms gate, and live compute API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ui-'));
    const started = await startLocalUiServer({ dataDir: dir, port: 0 });
    try {
      const htmlRes = await fetch(`${started.url}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('Sovereign Tax Prep'));
      assert.ok(html.includes('/icon.png'));

      const iconRes = await fetch(`${started.url}/icon.png`);
      assert.equal(iconRes.status, 200);
      assert.equal(iconRes.headers.get('content-type'), 'image/png');

      assert.equal(((await (await fetch(`${started.url}/api/health`)).json()) as { ok: boolean }).ok, true);
      assert.equal(((await (await fetch(`${started.url}/api/manifest`)).json()) as { id: string }).id, 'tax-prep');
      assert.equal(((await (await fetch(`${started.url}/api/states`)).json()) as { count: number }).count, 51);
      assert.equal(((await (await fetch(`${started.url}/api/terms`)).json()) as { accepted: boolean }).accepted, false);

      const acc = await fetch(`${started.url}/api/terms/accept`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ acceptedBy: 'Tyler Tolbert', accepted: true }),
      });
      assert.equal(acc.status, 200);

      const calc = await fetch(`${started.url}/api/quick-compute`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ taxYear: 2025, filingMode: 'diy', filingStatus: 'single', stateCode: 'LA', wagesDollars: 90_000, fedWithheldDollars: 13_000, stateWithheldDollars: 2_500 }),
      });
      assert.equal(calc.status, 200);
      const calcJson = (await calc.json()) as { state: { formId: string; stateTaxCents: number } };
      assert.equal(calcJson.state.formId, 'IT-540');
      assert.equal(calcJson.state.stateTaxCents, dollars(2_325));

      assert.equal((await fetch(`${started.url}/api/missing`)).status, 404);
    } finally {
      await started.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
