import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { runCli } from '../src/cli/main.ts';
import {
  activateLicenseKey,
  EMBEDDED_LICENSE_PUBLIC_KEY,
  getActiveLicenseStatus,
  licenseKeyFingerprint,
  readVerifiedLicenseMeta,
  resolveLicensePublicKey,
  skuCoversTaxPrep,
  startLocalUiServer,
  taxPrepGateFailure,
  updateWindowThrough,
  verifyLicenseEntitlement,
} from '../src/index.ts';
import { csrfFromRequest, csrfTokensMatch, createCsrfToken, isSameOriginRequest } from '../src/ui/csrf.ts';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';

const pair = generateKeyPairSync('ed25519');
const PUBLIC_RAW = String(pair.publicKey.export({ format: 'jwk' }).x);
const other = generateKeyPairSync('ed25519');

function b64u(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function makeKey(payload: Record<string, unknown>, privateKey: KeyObject = pair.privateKey): string {
  const body = `SOV1.${b64u(JSON.stringify(payload))}`;
  return `${body}.${sign(null, Buffer.from(body, 'ascii'), privateKey).toString('base64url')}`;
}

const BASE = {
  licenseId: 'lic_tax_prep_1',
  accountEmail: 'buyer@example.com',
  productSku: 'sovereign-tax-prep',
  tier: 'complex',
  seats: 1,
  issuedAt: 1_766_707_200,
  expiresAt: null,
  kind: 'paid',
  note: 'offline fixture',
  license_type: 'perpetual_snapshot',
  entitled_through: '2025-12-26',
  snapshot_branch: '0.1',
};

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'stax-license-'));
}

function capture(env: Record<string, string | undefined> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (text: string) => { out.push(text); },
      stderr: (text: string) => { err.push(text); },
      env,
    },
  };
}

describe('license public key resolution', () => {
  it('embeds the production key and honors file then env overrides', () => {
    assert.equal(EMBEDDED_LICENSE_PUBLIC_KEY, '_iYZmfKxGXABBr_iJ0CnDiTjaQaJOW7SZn9J50yg6LQ');
    assert.equal(Buffer.from(EMBEDDED_LICENSE_PUBLIC_KEY, 'base64url').length, 32);
    assert.equal(resolveLicensePublicKey(), EMBEDDED_LICENSE_PUBLIC_KEY);
    assert.equal(resolveLicensePublicKey(undefined, PUBLIC_RAW), PUBLIC_RAW);
    assert.equal(resolveLicensePublicKey(undefined, '  '), EMBEDDED_LICENSE_PUBLIC_KEY);
    const dir = tmpDir();
    try {
      const file = join(dir, 'pub.txt');
      writeFileSync(file, `  ${PUBLIC_RAW}\n`);
      assert.equal(resolveLicensePublicKey(file, 'env-should-lose'), PUBLIC_RAW);
      assert.equal(resolveLicensePublicKey(join(dir, 'missing.txt'), PUBLIC_RAW), PUBLIC_RAW);
      writeFileSync(join(dir, 'empty.txt'), '   \n');
      assert.equal(resolveLicensePublicKey(join(dir, 'empty.txt')), EMBEDDED_LICENSE_PUBLIC_KEY);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('tax-prep SKU gating and 2-year update window', () => {
  it('accepts tax-prep and bundle SKUs and computes the early-adopter window', () => {
    assert.equal(skuCoversTaxPrep('sovereign-tax-prep'), true);
    assert.equal(skuCoversTaxPrep('sovereign-suite'), true);
    assert.equal(skuCoversTaxPrep('sovereign-suite-firm'), true);
    assert.equal(skuCoversTaxPrep('sovereign-payroll'), false);
    const key = makeKey(BASE);
    const meta = readVerifiedLicenseMeta(key);
    const verified = verifyLicenseEntitlement(key, PUBLIC_RAW);
    assert.equal(verified.ok, true);
    if (!verified.ok || meta === null) return;
    assert.equal(taxPrepGateFailure(meta, verified.entitlement), null);
    assert.equal(updateWindowThrough(verified.entitlement, meta), '2027-12-26');
    const payroll = makeKey({ ...BASE, productSku: 'sovereign-payroll' });
    const payrollMeta = readVerifiedLicenseMeta(payroll);
    const payrollEnt = verifyLicenseEntitlement(payroll, PUBLIC_RAW);
    assert.equal(payrollEnt.ok && payrollMeta !== null && taxPrepGateFailure(payrollMeta, payrollEnt.entitlement), 'sku_not_entitled');
    const free = makeKey({ ...BASE, tier: 'free' });
    const freeMeta = readVerifiedLicenseMeta(free);
    const freeEnt = verifyLicenseEntitlement(free, PUBLIC_RAW);
    assert.equal(freeEnt.ok && freeMeta !== null && taxPrepGateFailure(freeMeta, freeEnt.entitlement), 'tier_not_entitled');
    const subKey = makeKey({ ...BASE, license_type: 'subscription', entitled_through: '2026-06-30' });
    const sub = verifyLicenseEntitlement(subKey, PUBLIC_RAW);
    const subMeta = readVerifiedLicenseMeta(subKey);
    assert.equal(sub.ok && subMeta !== null && updateWindowThrough(sub.entitlement, subMeta), '2026-06-30');
    assert.equal(readVerifiedLicenseMeta('SOV1.@@@.sig'), null);
    assert.equal(readVerifiedLicenseMeta(`SOV1.${b64u('[1,2,3]')}.sig`), null);
    assert.equal(readVerifiedLicenseMeta(`SOV1.${b64u(JSON.stringify({ ...BASE, productSku: '' }))}.sig`), null);
    const unbounded = makeKey({
      licenseId: BASE.licenseId, accountEmail: BASE.accountEmail, productSku: BASE.productSku,
      tier: BASE.tier, seats: 1, issuedAt: BASE.issuedAt, expiresAt: null, kind: 'paid',
      license_type: 'perpetual_snapshot',
    });
    const unboundedEnt = verifyLicenseEntitlement(unbounded, PUBLIC_RAW);
    const unboundedMeta = readVerifiedLicenseMeta(unbounded);
    assert.equal(unboundedEnt.ok && unboundedMeta !== null && updateWindowThrough(unboundedEnt.entitlement, unboundedMeta), null);
    const core = makeKey({ ...BASE, tier: 'core' });
    const coreMeta = readVerifiedLicenseMeta(core);
    const coreEnt = verifyLicenseEntitlement(core, PUBLIC_RAW);
    assert.equal(coreEnt.ok && coreMeta !== null && taxPrepGateFailure(coreMeta, coreEnt.entitlement), null);
    const guaranteed = makeKey({ ...BASE, updatesThrough: '2028-06-01' });
    const gMeta = readVerifiedLicenseMeta(guaranteed);
    const gEnt = verifyLicenseEntitlement(guaranteed, PUBLIC_RAW);
    assert.equal(gEnt.ok && gMeta !== null && updateWindowThrough(gEnt.entitlement, gMeta), '2028-06-01');
  });
});

describe('license activation store', () => {
  it('activates a key, stores no email, and falls back after the update window', () => {
    const dir = tmpDir();
    try {
      const status = activateLicenseKey(dir, makeKey(BASE), PUBLIC_RAW);
      assert.equal(status.status, 'active');
      assert.equal(status.productSku, 'sovereign-tax-prep');
      assert.equal(status.tier, 'complex');
      assert.equal(JSON.stringify(status).includes('buyer@example.com'), false);
      assert.equal(JSON.stringify(status).includes(makeKey(BASE)), false);
      const onDisk = readFileSync(join(dir, 'license-activation.json'), 'utf8');
      assert.equal(onDisk.includes('buyer@example.com'), false);
      assert.equal(onDisk.includes('accountEmail'), false);
      assert.match(onDisk, /"perpetualFallbackGuaranteed": true/);
      assert.match(onDisk, /"keyFingerprint":/);
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW, '2027-12-26').status, 'active');
      const lapsed = getActiveLicenseStatus(dir, PUBLIC_RAW, '2027-12-27');
      assert.equal(lapsed.status, 'perpetual-fallback');
      assert.equal(lapsed.perpetualFallbackGuaranteed, true);
      const bundle = activateLicenseKey(dir, makeKey({ ...BASE, productSku: 'sovereign-suite', tier: 'full-practice' }), PUBLIC_RAW);
      assert.equal(bundle.tier, 'full_practice');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails closed on invalid, wrong-SKU, and tampered activations', () => {
    const dir = tmpDir();
    try {
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'community');
      assert.throws(() => activateLicenseKey(dir, 'SOV1.bad.sig', PUBLIC_RAW));
      assert.throws(() => activateLicenseKey(dir, '   ', PUBLIC_RAW));
      assert.throws(() => activateLicenseKey(dir, makeKey({ ...BASE, productSku: 'sovereign-payroll' }), PUBLIC_RAW));
      assert.throws(() => activateLicenseKey(dir, makeKey(BASE, other.privateKey), PUBLIC_RAW));
      activateLicenseKey(dir, makeKey(BASE), PUBLIC_RAW);
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({ licenseKey: 'SOV1.tampered.sig' }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), '{');
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({ nope: true }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      activateLicenseKey(dir, makeKey(BASE), PUBLIC_RAW);
      assert.equal(getActiveLicenseStatus(dir, null).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({
        licenseKey: makeKey(BASE), keyFingerprint: 'deadbeefdeadbeef',
      }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({
        licenseKey: makeKey(BASE),
        keyFingerprint: licenseKeyFingerprint(makeKey(BASE)),
        tier: 'free',
      }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), '{"__proto__":{"polluted":true},"licenseKey":"SOV1.x.y"}');
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      const real = join(dir, 'real-activation.json');
      writeFileSync(real, JSON.stringify({ licenseKey: makeKey(BASE) }));
      rmSync(join(dir, 'license-activation.json'), { force: true });
      symlinkSync(real, join(dir, 'license-activation.json'));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      rmSync(join(dir, 'license-activation.json'), { force: true });
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({
        licenseKey: makeKey({ ...BASE, productSku: 'sovereign-payroll' }),
      }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      const live = makeKey(BASE);
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({
        licenseKey: live, keyFingerprint: licenseKeyFingerprint(live), licenseType: 'subscription',
      }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({
        licenseKey: live, keyFingerprint: licenseKeyFingerprint(live), entitledThrough: '1999-01-01',
      }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      writeFileSync(join(dir, 'license-activation.json'), JSON.stringify({
        licenseKey: live, keyFingerprint: licenseKeyFingerprint(live), snapshotBranch: '9.9',
      }));
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW).status, 'tampered');
      activateLicenseKey(dir, live, PUBLIC_RAW);
      assert.equal(getActiveLicenseStatus(dir, PUBLIC_RAW, 'not-a-date').status, 'active');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('stax license CLI and UI', () => {
  it('prints community status and activates without echoing secrets', async () => {
    const dir = tmpDir();
    const pub = join(dir, 'pub.txt');
    writeFileSync(pub, PUBLIC_RAW);
    try {
      const status = capture();
      assert.equal(await runCli(['license', 'status', '--data-dir', dir, '--json'], status.io), 0);
      assert.equal((JSON.parse(status.out.join('\n')) as { status: string }).status, 'community');
      const key = makeKey(BASE);
      const activated = capture();
      assert.equal(await runCli(['license', 'activate', key, '--data-dir', dir, '--public-key-file', pub, '--json'], activated.io), 0);
      const body = activated.out.join('\n');
      assert.equal(body.includes(key), false);
      assert.equal(body.includes('buyer@example.com'), false);
      assert.match(body, /"status": "active"/);
      const text = capture();
      assert.equal(await runCli(['license', 'status', '--data-dir', dir, '--public-key-file', pub, '--as-of', '2027-12-27'], text.io), 0);
      assert.match(text.out.join('\n'), /perpetual-fallback/);
      const missing = capture();
      assert.equal(await runCli(['license', 'activate', '--data-dir', dir, '--public-key-file', pub], missing.io), 1);
      const unknown = capture();
      assert.equal(await runCli(['license', 'revoke', '--data-dir', dir], unknown.io), 1);
      const envAct = capture({ SOVEREIGN_LICENSE_PUBLIC_KEY: PUBLIC_RAW });
      const keyFile = join(dir, 'license.key');
      writeFileSync(keyFile, `${key}\n`);
      assert.equal(await runCli(['license', 'activate', '--license-file', keyFile, '--data-dir', dir, '--json'], envAct.io), 0);
      assert.equal(readFileSync(join(dir, 'license-activation.json'), 'utf8').includes('buyer@example.com'), false);
      const embedded = capture();
      assert.equal(await runCli(['license', 'activate', key, '--data-dir', dir], embedded.io), 1);
      assert.match(embedded.err.join('\n'), /bad_signature/);
      assert.equal(embedded.err.join('\n').includes(key), false);
      writeFileSync(join(dir, 'license-activation.json'), '{');
      const tampered = capture();
      assert.equal(await runCli(['license', 'status', '--data-dir', dir, '--public-key-file', pub, '--json'], tampered.io), 1);
      assert.equal((JSON.parse(tampered.out.join('\n')) as { status: string }).status, 'tampered');
      assert.equal(licenseKeyFingerprint(key).length, 16);
      const help = capture();
      assert.equal(await runCli(['--help'], help.io), 0);
      assert.match(help.out.join('\n'), /license status/);
      const plain = capture();
      writeFileSync(join(dir, 'license-activation.json'), '{');
      assert.equal(await runCli(['license', 'status', '--data-dir', dir, '--public-key-file', pub], plain.io), 1);
      assert.match(plain.out.join('\n'), /status: tampered/);
      const missingFile = capture({ SOVEREIGN_LICENSE_PUBLIC_KEY: PUBLIC_RAW });
      assert.equal(await runCli(['license', 'activate', '--license-file', join(dir, 'nope.key'), '--data-dir', dir], missingFile.io), 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves CSRF-protected /api/license activation without returning the raw key', async () => {
    const dir = tmpDir();
    const server = await startLocalUiServer({ dataDir: dir, port: 0, licensePublicKey: PUBLIC_RAW });
    try {
      const html = await (await fetch(server.url)).text();
      assert.match(html, /License &amp; Updates/);
      assert.match(html, /name="licenseKey"/);
      assert.match(html, /csrf-token/);
      assert.equal(html.includes(server.csrfToken), true);
      const before = await (await fetch(`${server.url}/api/license`)).json() as { status: string };
      assert.equal(before.status, 'community');
      const key = makeKey(BASE);
      const denied = await fetch(`${server.url}/api/license`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: new URL(server.url).origin },
        body: JSON.stringify({ licenseKey: key }),
      });
      assert.equal(denied.status, 403);
      const cross = await fetch(`${server.url}/api/license`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sovereign-csrf': server.csrfToken,
          origin: 'http://evil.example',
        },
        body: JSON.stringify({ licenseKey: key }),
      });
      assert.equal(cross.status, 403);
      const act = await fetch(`${server.url}/api/license`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sovereign-csrf': server.csrfToken,
          origin: new URL(server.url).origin,
        },
        body: JSON.stringify({ licenseKey: key }),
      });
      assert.equal(act.status, 200);
      const activated = await act.json() as { status: string; keyFingerprint: string };
      assert.equal(activated.status, 'active');
      assert.equal(JSON.stringify(activated).includes(key), false);
      assert.equal(JSON.stringify(activated).includes('buyer@example.com'), false);
      const afterHtml = await (await fetch(server.url)).text();
      assert.equal(afterHtml.includes(key), false);
      assert.equal(afterHtml.includes('buyer@example.com'), false);
      assert.match(afterHtml, /Key fingerprint/);
      const after = await (await fetch(`${server.url}/api/license`)).json() as { status: string };
      assert.equal(after.status, 'active');
      const health = await fetch(`${server.url}/api/health`);
      assert.equal(health.headers.get('content-security-policy')?.includes("default-src 'none'"), true);
      const bodyCsrf = await fetch(`${server.url}/api/license`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: new URL(server.url).origin },
        body: JSON.stringify({ licenseKey: key, csrf: server.csrfToken }),
      });
      assert.equal(bodyCsrf.status, 200);
      const badKey = await fetch(`${server.url}/api/license`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sovereign-csrf': server.csrfToken,
          origin: new URL(server.url).origin,
        },
        body: JSON.stringify({ licenseKey: 'SOV1.bad.sig' }),
      });
      assert.equal(badKey.status, 400);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects activation when the UI public key is explicitly unset', async () => {
    const dir = tmpDir();
    const server = await startLocalUiServer({ dataDir: dir, port: 0, licensePublicKey: null });
    try {
      const denied = await fetch(`${server.url}/api/license`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sovereign-csrf': server.csrfToken,
          origin: new URL(server.url).origin,
        },
        body: JSON.stringify({ licenseKey: makeKey(BASE) }),
      });
      assert.equal(denied.status, 403);
      const status = await (await fetch(`${server.url}/api/license`)).json() as { status: string };
      assert.equal(status.status, 'community');
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('license CSRF helpers', () => {
  it('compares tokens in constant time and checks same-origin headers', () => {
    const token = createCsrfToken();
    assert.equal(token.length, 64);
    assert.equal(csrfTokensMatch(token, token), true);
    assert.equal(csrfTokensMatch(token, undefined), false);
    assert.equal(csrfTokensMatch(token, 'short'), false);
    const req = new IncomingMessage(new Socket());
    req.headers.origin = 'http://127.0.0.1:4173';
    assert.equal(isSameOriginRequest(req, 'http://127.0.0.1:4173'), true);
    req.headers.origin = 'http://evil.example';
    assert.equal(isSameOriginRequest(req, 'http://127.0.0.1:4173'), false);
    delete req.headers.origin;
    req.headers.referer = 'http://127.0.0.1:4173/';
    assert.equal(isSameOriginRequest(req, 'http://127.0.0.1:4173'), true);
    req.headers.referer = 'not-a-url';
    assert.equal(isSameOriginRequest(req, 'http://127.0.0.1:4173'), false);
    delete req.headers.referer;
    assert.equal(isSameOriginRequest(req, 'http://127.0.0.1:4173'), true);
    req.headers['x-csrf-token'] = token;
    assert.equal(csrfFromRequest(req), token);
  });
});
