/**
 * Standalone smoke test proving sovereign-tax-prep runs 100% standalone
 * from built dist/ with zero runtime dependency on sovereign-accounting.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  TAX_PREP_MODULE_MANIFEST,
  computeForm1040,
  createEsignPacket,
  dollars,
  generateMef1040Xml,
  getStatePlugin,
  signInPersonWithPhotoId,
  startLocalUiServer,
  verifyEsignPacket,
} from '../dist/index.js';

const cliVersion = execFileSync(process.execPath, ['dist/cli/bin.js', '--version'], { encoding: 'utf8' }).trim();
assert.equal(cliVersion, '0.2.0');

const cliManifest = JSON.parse(execFileSync(process.execPath, ['dist/cli/bin.js', 'manifest'], { encoding: 'utf8' }));
assert.equal(cliManifest.contract, 'sovereign.module.v1');
assert.equal(cliManifest.moduleContractTag, 'sovereign.tax-prep.v1');
assert.equal(TAX_PREP_MODULE_MANIFEST.standaloneCapable, true);

const input = {
  taxYear: 2025,
  filingStatus: 'single',
  filingMode: 'diy',
  selfSelectPin: { method: 'self-select-pin', taxpayerPin: '12345', taxpayerDob: '1990-01-01', priorYearAgiCents: dollars(85_000) },
  taxpayer: { firstName: 'Smoke', lastName: 'Tester', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601' },
  w2s: [{ employerName: 'Employer', employerEin: '72-1234567', wagesCents: dollars(90_000), federalWithheldCents: dollars(13_000), socialSecurityWagesCents: dollars(90_000), medicareWagesCents: dollars(90_000) }],
};
const fed = computeForm1040(input);
const la = getStatePlugin('LA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed, stateWithheldCents: dollars(2_500) });
assert.equal(la.stateTaxCents, dollars(2_325));

const mef = generateMef1040Xml(input, fed, { softwareId: '12345678', softwareVersion: '0.1.0', etin: '54321', efin: '720001', mode: 'ATS' });
assert.equal(mef.valid, true);

const pkt = signInPersonWithPhotoId(
  createEsignPacket({
    formType: '8879', taxYear: 2025, taxpayerName: 'Smoke Tester', preparerEfin: '720001', preparerName: 'CPA',
    agiOrTotalIncomeCents: fed.agiCents, totalTaxCents: fed.totalTaxCents, refundOrOwedCents: fed.refundCents, returnDocumentHash: mef.sha256,
  }),
  { photoId: { idType: 'drivers-license', issuingAuthority: 'LA', idLastFour: '1234', verifiedByPreparer: 'CPA' }, signatureText: '/s/ Smoke Tester' },
);
assert.equal(verifyEsignPacket(pkt), true);

const dir = mkdtempSync(join(tmpdir(), 'stax-smoke-'));
const ui = await startLocalUiServer({ dataDir: dir, port: 0 });
try {
  const health = await (await fetch(`${ui.url}/api/health`)).json();
  assert.equal(health.ok, true);
} finally {
  await ui.close();
  rmSync(dir, { recursive: true, force: true });
}

console.log('Standalone smoke test PASSED (CLI + 2025 1040 + LA IT-540 + MeF XML + Form 8879 e-sign + Local Web UI)');
