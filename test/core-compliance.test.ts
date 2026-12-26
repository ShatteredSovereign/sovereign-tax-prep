import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  TAX_PREP_MODULE_MANIFEST,
  SOVEREIGN_MODULE_CONTRACT,
  TAX_PREP_CONTRACT_TAG,
  createStandaloneContext,
  resolveTaxPrepStorageDir,
  checkTermsStatus,
  recordTermsAcceptance,
  assertTermsAccepted,
  TERMS_VERSION,
  createPreFilingAttestation,
  verifyPreFilingAttestation,
  evaluateIrc7216Warning,
  assertCents,
  dollars,
  toWholeDollars,
  roundToDollarCents,
  applyRateBps,
  computeBracketTax,
  formatUsd,
  sanitizeText,
  neutralizeSpreadsheetCell,
  assertSafeJsonObject,
  assertContainedPath,
  readSafeTextOrNull,
  writeTextAtomic,
} from '../src/index.ts';

describe('Core money, sanitizer, atomic FS, module contract & compliance', () => {
  it('enforces integer cents and whole-dollar IRS rounding (FM-023, FM-029)', () => {
    assert.equal(dollars(100), 10_000);
    assert.equal(toWholeDollars(10_049), 100);
    assert.equal(toWholeDollars(10_050), 101);
    assert.equal(toWholeDollars(-10_050), -101);
    assert.equal(roundToDollarCents(12_350), 12_400);
    assert.equal(formatUsd(123_456), '$1,234.56');
    assert.equal(formatUsd(-5_005), '-$50.05');
    assert.throws(() => assertCents(Number.NaN), /finite safe integer/);
    assert.throws(() => assertCents(12.34), /finite safe integer/);
    assert.throws(() => dollars(1.5), /finite safe integer/);
    assert.throws(() => applyRateBps(1000, -1), /non-negative/);
    assert.equal(computeBracketTax(0, [{ upToCents: null, rateBps: 1000 }]), 0);
  });

  it('sanitizes invisible Unicode, bidi overrides, formula injection, and prototype pollution (FM-012, FM-014, FM-016)', () => {
    assert.equal(sanitizeText('  Alice\u200B\u202EBob\uFEFF  '), 'AliceBob');
    assert.equal(neutralizeSpreadsheetCell('=CMD|calc'), "'=CMD|calc");
    assert.equal(neutralizeSpreadsheetCell('  +SUM(A1)'), "'+SUM(A1)");
    assert.equal(neutralizeSpreadsheetCell('Normal Text'), 'Normal Text');
    assert.throws(() => assertSafeJsonObject(JSON.parse('{"__proto__":{"polluted":true}}')), /forbidden key/);
    assert.throws(() => assertSafeJsonObject(JSON.parse('{"a":{"constructor":{}}}')), /forbidden key/);
    let deep: unknown = { x: 1 };
    for (let i = 0; i < 40; i += 1) deep = { n: deep };
    assert.throws(() => assertSafeJsonObject(deep), /nesting depth/);
  });

  it('rejects symlinks and path traversal (FM-008, FM-031)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-fs-'));
    try {
      const target = join(dir, 'real.txt');
      const link = join(dir, 'link.txt');
      writeTextAtomic(target, 'hello');
      assert.equal(readSafeTextOrNull(target), 'hello');
      assert.equal(readSafeTextOrNull(join(dir, 'missing.txt')), null);
      symlinkSync(target, link);
      assert.throws(() => readSafeTextOrNull(link), /symbolic link/);
      assert.throws(() => assertContainedPath(dir, '../outside.txt'), /escapes storage root/);
      assert.throws(() => readSafeTextOrNull(target, 2), /exceeds maxBytes/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exports sovereign.module.v1 manifest and non-destructive tax-prep/ storage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-mod-'));
    try {
      assert.equal(TAX_PREP_MODULE_MANIFEST.contract, SOVEREIGN_MODULE_CONTRACT);
      assert.equal(TAX_PREP_MODULE_MANIFEST.moduleContractTag, TAX_PREP_CONTRACT_TAG);
      assert.equal(TAX_PREP_MODULE_MANIFEST.id, 'tax-prep');
      assert.equal(TAX_PREP_MODULE_MANIFEST.standaloneCapable, true);
      const ctx = createStandaloneContext({ companyName: 'Solo LLC', dataDir: dir, taxYear: 2025 });
      assert.equal(ctx.activeCompanyId, 'standalone');
      const storage = resolveTaxPrepStorageDir(dir);
      assert.ok(storage.endsWith('tax-prep'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces decoupled TERMS_VERSION clickwrap, tamper detection, pre-filing attestation, and IRC 7216 warning', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-terms-'));
    try {
      assert.equal(checkTermsStatus(dir).reason, 'not_accepted');
      assert.throws(() => assertTermsAccepted(dir), /Terms of Use must be accepted/);
      assert.throws(() => recordTermsAcceptance(dir, { acceptedBy: 'Tyler', accepted: false }), /Explicit click-to-accept/);
      assert.throws(() => recordTermsAcceptance(dir, { acceptedBy: '   ', accepted: true }), /acceptedBy/);

      const rec = recordTermsAcceptance(dir, { acceptedBy: 'Tyler Tolbert', firmOrOrganization: 'Infinite Systems LLC', accepted: true });
      assert.equal(rec.termsVersion, TERMS_VERSION);
      assert.equal(checkTermsStatus(dir).accepted, true);
      assert.equal(assertTermsAccepted(dir).acceptedBy, 'Tyler Tolbert');

      // Tamper with recordHash
      writeFileSync(join(dir, 'terms-acceptance.json'), JSON.stringify({ ...rec, acceptedBy: 'Forged' }));
      assert.equal(checkTermsStatus(dir).reason, 'tampered');

      // Pre-filing attestation
      assert.throws(() => createPreFilingAttestation({ verifiedBy: 'Tyler', role: 'taxpayer', targetAction: 'mef-xml', returnHash: 'abc', acknowledged: false }), /checkbox/);
      const att = createPreFilingAttestation({ verifiedBy: 'Tyler', role: 'cpa-preparer', targetAction: 'mef-xml', returnHash: 'abc', acknowledged: true });
      assert.equal(verifyPreFilingAttestation(att), true);
      assert.equal(verifyPreFilingAttestation({ ...att, verifiedBy: 'Other' }), false);

      // IRC 7216 BYOK warning
      assert.equal(evaluateIrc7216Warning(null).requiresWarning, false);
      assert.equal(evaluateIrc7216Warning('http://127.0.0.1:11434/v1').requiresWarning, false);
      assert.equal(evaluateIrc7216Warning('http://localhost:8080').requiresWarning, false);
      const cloud = evaluateIrc7216Warning('https://api.openai.com/v1');
      assert.equal(cloud.requiresWarning, true);
      assert.equal(cloud.severity, 'high');
      assert.throws(() => evaluateIrc7216Warning('not-a-url'), /Invalid AI endpoint URL/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
