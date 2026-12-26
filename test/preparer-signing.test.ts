import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  SIGNING_KEYFILE_SCHEMA,
  SIGNING_LEDGER_GENESIS,
  SIGNING_LEDGER_SCHEMA,
  SIGNING_RECORD_SCHEMA,
  appendSignOffRecord,
  computeSignOffRecordHash,
  createEmptySignOffLedger,
  decryptPreparerPrivateKey,
  deriveKeyId,
  generatePreparerKeyfile,
  loadPreparerKeyfile,
  loadSignOffLedger,
  maskPtinLast4,
  registerPreparerKey,
  revokePreparerKey,
  rotateLedgerPreparerKey,
  rotatePreparerKey,
  runCli,
  savePreparerKeyfile,
  saveSignOffLedger,
  serializeSignOffRecordsJsonl,
  verifyMilestoneSignOff,
  verifyPayloadSignature,
  verifySignOffChain,
  type MilestoneType,
  type SignOffLedger,
  type SignOffRecord,
} from '../src/index.ts';

const SAMPLE_HASH_A = 'a'.repeat(64);
const SAMPLE_HASH_B = 'b'.repeat(64);
const SAMPLE_HASH_C = 'c'.repeat(64);

describe('Portable Ed25519 Preparer Sign-Off Engine', () => {
  it('generates portable encrypted keyfile with masked PTIN and never stores plaintext private key', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-sign-'));
    try {
      const { keyfile, summary } = generatePreparerKeyfile({
        preparerId: 'cpa-tyler',
        preparerName: 'Tyler Tolbert',
        passphrase: 'correct-horse-battery-staple',
        ptinOrLast4: 'P12345678',
        createdAt: '2026-01-15T10:00:00.000Z',
      });
      assert.equal(keyfile.schema, SIGNING_KEYFILE_SCHEMA);
      assert.equal(keyfile.ptinLast4, '5678');
      assert.equal(summary.ptinLast4, '5678');
      assert.equal(keyfile.keyId, deriveKeyId(keyfile.publicKeyPem));
      assert.equal(maskPtinLast4('5678'), '5678');
      assert.equal(maskPtinLast4(undefined), undefined);
      assert.equal(maskPtinLast4('   '), undefined);
      assert.throws(() => maskPtinLast4('INVALID-PTIN'), /PTIN must be/);

      const kfPath = join(dir, 'tyler.key.json');
      savePreparerKeyfile(kfPath, keyfile);
      const rawText = readFileSync(kfPath, 'utf8');
      assert.equal(rawText.includes('PRIVATE KEY'), false);
      assert.equal(rawText.includes('P12345678'), false);

      const loaded = loadPreparerKeyfile(kfPath);
      assert.equal(loaded.keyId, keyfile.keyId);
      const priv = decryptPreparerPrivateKey(loaded, 'correct-horse-battery-staple');
      assert.equal(priv.asymmetricKeyType, 'ed25519');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects wrong passphrase, short passphrase, tampered ciphertext/AAD, and unsafe KDF bounds', () => {
    assert.throws(
      () => generatePreparerKeyfile({ preparerId: 'p1', preparerName: 'CPA', passphrase: 'short' }),
      /at least 10 characters/,
    );
    const { keyfile } = generatePreparerKeyfile({
      preparerId: 'p1',
      preparerName: 'CPA One',
      passphrase: 'strong-passphrase-123',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    assert.throws(() => decryptPreparerPrivateKey(keyfile, 'wrong-passphrase-123'), /Failed to decrypt/);
    assert.throws(() => decryptPreparerPrivateKey(keyfile, ''), /Passphrase is required/);

    const swappedPreparer = { ...keyfile, preparerId: 'p2-attacker' };
    assert.throws(() => decryptPreparerPrivateKey(swappedPreparer, 'strong-passphrase-123'), /Failed to decrypt/);

    const badKdf = { ...keyfile, kdf: { ...keyfile.kdf, N: 1000 } };
    assert.throws(() => decryptPreparerPrivateKey(badKdf, 'strong-passphrase-123'), /KDF parameters/);

    const shortTag = { ...keyfile, cipher: { ...keyfile.cipher, authTagBase64: Buffer.alloc(4, 7).toString('base64') } };
    assert.throws(() => decryptPreparerPrivateKey(shortTag, 'strong-passphrase-123'), /invalid length/);

    const badTag = { ...keyfile, cipher: { ...keyfile.cipher, authTagBase64: Buffer.alloc(16, 7).toString('base64') } };
    assert.throws(() => decryptPreparerPrivateKey(badTag, 'strong-passphrase-123'), /Failed to decrypt/);

    assert.equal(verifyPayloadSignature('NOT-A-PEM', 'payload', 'AAAA'), false);
  });

  it('chains all bookkeeping and tax milestones and verifies ledger integrity', () => {
    const { keyfile } = generatePreparerKeyfile({
      preparerId: 'bk-1',
      preparerName: 'Full-Charge Bookkeeper',
      passphrase: 'bookkeeping-passphrase-99',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const milestones: readonly MilestoneType[] = [
      'bank_reconciliation',
      'journal_batch_approval',
      'period_close',
      'financial_statement_approval',
      'payroll_release',
      'return_signoff',
      'efile_release',
    ];
    let ledger = registerPreparerKey(createEmptySignOffLedger(), keyfile, '2026-01-01T00:00:00.000Z');
    // Idempotent re-registration succeeds
    ledger = registerPreparerKey(ledger, keyfile, '2026-01-01T00:00:00.000Z');

    for (let i = 0; i < milestones.length; i += 1) {
      const m = milestones[i] as MilestoneType;
      const hash = String(i + 1).repeat(64).slice(0, 64);
      const out = appendSignOffRecord(ledger, {
        keyfile,
        passphrase: 'bookkeeping-passphrase-99',
        milestoneType: m,
        targetSha256: hash,
        signedAt: `2026-02-0${i + 1}T12:00:00.000Z`,
        clientUuid: 'client-uuid-1234',
        clientNumber: '1234a',
        period: '2026-01',
        note: `Approved ${m}`,
      });
      ledger = out.ledger;
      assert.equal(out.record.schema, SIGNING_RECORD_SCHEMA);
      assert.equal(out.record.ptinLast4, undefined);
      assert.equal(out.record.clientNumber, '1234a');
    }

    assert.equal(ledger.records[0]?.prevHash, SIGNING_LEDGER_GENESIS);
    const chain = verifySignOffChain(ledger);
    assert.equal(chain.valid, true);
    assert.equal(chain.recordCount, 7);
    assert.equal(chain.keyCount, 1);

    const hit = verifyMilestoneSignOff(ledger, { milestoneType: 'period_close', targetSha256: '3'.repeat(64) });
    assert.equal(hit.verified, true);
    assert.equal(hit.matchingRecord?.clientUuid, 'client-uuid-1234');

    const miss = verifyMilestoneSignOff(ledger, { milestoneType: 'period_close', targetSha256: 'f'.repeat(64) });
    assert.equal(miss.verified, false);
    assert.equal(miss.chainValid, true);
  });

  it('preserves historical approvals after key rotation/revocation while rejecting post-revocation signing', () => {
    const oldGen = generatePreparerKeyfile({
      preparerId: 'cpa-1',
      preparerName: 'Camus CPA',
      passphrase: 'old-key-passphrase-1',
      ptinOrLast4: 'P98765432',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    let ledger = registerPreparerKey(createEmptySignOffLedger(), oldGen.keyfile);

    // Historical approval signed BEFORE rotation
    const r1 = appendSignOffRecord(ledger, {
      keyfile: oldGen.keyfile,
      passphrase: 'old-key-passphrase-1',
      milestoneType: 'return_signoff',
      targetSha256: SAMPLE_HASH_A,
      signedAt: '2026-03-01T10:00:00.000Z',
    });
    ledger = r1.ledger;

    // Rotate key (verified with old passphrase) at 2026-04-01
    const rotated = rotatePreparerKey({
      previousKeyId: oldGen.keyfile.keyId,
      previousKeyfile: oldGen.keyfile,
      previousPassphrase: 'old-key-passphrase-1',
      preparerId: 'cpa-1',
      preparerName: 'Camus CPA',
      newPassphrase: 'new-key-passphrase-2',
      ptinOrLast4: '5432',
      createdAt: '2026-04-01T00:00:00.000Z',
    });
    ledger = rotateLedgerPreparerKey(ledger, {
      newKey: rotated.keyfile,
      revokedAt: '2026-04-01T00:00:00.000Z',
      reason: 'Scheduled annual rotation',
    });

    // Historical record STILL verifies!
    assert.equal(verifySignOffChain(ledger).valid, true);
    assert.equal(verifyMilestoneSignOff(ledger, { milestoneType: 'return_signoff', targetSha256: SAMPLE_HASH_A }).verified, true);

    // Old key CANNOT sign after revocation
    assert.throws(
      () => appendSignOffRecord(ledger, {
        keyfile: oldGen.keyfile,
        passphrase: 'old-key-passphrase-1',
        milestoneType: 'efile_release',
        targetSha256: SAMPLE_HASH_B,
        signedAt: '2026-04-02T00:00:00.000Z',
      }),
      /was revoked/,
    );

    // New key signs cleanly
    const r2 = appendSignOffRecord(ledger, {
      keyfile: rotated.keyfile,
      passphrase: 'new-key-passphrase-2',
      milestoneType: 'efile_release',
      targetSha256: SAMPLE_HASH_B,
      signedAt: '2026-04-02T00:00:00.000Z',
    });
    ledger = r2.ledger;
    assert.equal(verifySignOffChain(ledger).valid, true);

    // Emergency dead-PC rotation (without old keyfile) also works
    const emergency = rotatePreparerKey({
      previousKeyId: rotated.keyfile.keyId,
      preparerId: 'cpa-1',
      preparerName: 'Camus CPA',
      newPassphrase: 'emergency-key-pass-3',
      createdAt: '2026-05-01T00:00:00.000Z',
    });
    ledger = rotateLedgerPreparerKey(ledger, { newKey: emergency.keyfile, reason: 'Workstation replaced' });
    assert.equal(verifySignOffChain(ledger).valid, true);

    // If a key is retroactively revoked earlier than r2's signedAt, chain verification detects it
    const retroRevoked = revokePreparerKey(ledger, {
      keyId: rotated.keyfile.keyId,
      revokedAt: '2026-04-01T12:00:00.000Z',
      reason: 'Key compromised before r2',
    });
    const check = verifySignOffChain(retroRevoked);
    assert.equal(check.valid, false);
    assert.equal(check.issues.some((i) => i.code === 'KEY_REVOKED_BEFORE_SIGNOFF'), true);

    // Malformed revokedAt timestamp must fail closed (never fail open via NaN comparison)
    const malformedRevoked: SignOffLedger = {
      ...ledger,
      keys: ledger.keys.map((k) => (k.keyId === rotated.keyfile.keyId ? { ...k, revokedAt: 'not-a-timestamp' } : k)),
    };
    const malformedCheck = verifySignOffChain(malformedRevoked);
    assert.equal(malformedCheck.valid, false);
    assert.equal(malformedCheck.issues.some((i) => i.code === 'INVALID_TIMESTAMP'), true);
    assert.equal(malformedCheck.issues.some((i) => i.code === 'KEY_REVOKED_BEFORE_SIGNOFF'), true);
  });

  it('detects tampered payloads, broken hash links, forged signatures, and unknown keys', () => {
    const { keyfile } = generatePreparerKeyfile({
      preparerId: 'cpa-2',
      preparerName: 'Auditor',
      passphrase: 'auditor-passphrase-10',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    let ledger = createEmptySignOffLedger();
    const out1 = appendSignOffRecord(ledger, {
      keyfile,
      passphrase: 'auditor-passphrase-10',
      milestoneType: 'period_close',
      targetSha256: SAMPLE_HASH_A,
      signedAt: '2026-01-10T00:00:00.000Z',
      autoRegisterKey: true,
    });
    const out2 = appendSignOffRecord(out1.ledger, {
      keyfile,
      passphrase: 'auditor-passphrase-10',
      milestoneType: 'return_signoff',
      targetSha256: SAMPLE_HASH_B,
      signedAt: '2026-01-11T00:00:00.000Z',
    });
    ledger = out2.ledger;

    // 1. Tamper payload field without updating hash
    const tamperedPayload: SignOffLedger = {
      ...ledger,
      records: [{ ...ledger.records[0]!, targetSha256: SAMPLE_HASH_C }, ledger.records[1]!],
    };
    const res1 = verifySignOffChain(tamperedPayload);
    assert.equal(res1.valid, false);
    assert.equal(res1.issues.some((i) => i.code === 'RECORD_HASH_MISMATCH'), true);
    assert.equal(res1.issues.some((i) => i.code === 'INVALID_SIGNATURE'), true);

    // 2. Recompute recordHash after forging signature -> still fails INVALID_SIGNATURE
    const forgedRec: SignOffRecord = {
      ...ledger.records[0]!,
      signatureBase64: Buffer.alloc(64, 1).toString('base64'),
    };
    const forgedWithHash: SignOffRecord = {
      ...forgedRec,
      recordHash: computeSignOffRecordHash(forgedRec),
    };
    const res2 = verifySignOffChain({ ...ledger, records: [forgedWithHash] });
    assert.equal(res2.valid, false);
    assert.equal(res2.issues.some((i) => i.code === 'INVALID_SIGNATURE'), true);

    // 3. Break hash link on record 2
    const brokenLink: SignOffLedger = {
      ...ledger,
      records: [ledger.records[0]!, { ...ledger.records[1]!, prevHash: 'f'.repeat(64) }],
    };
    const res3 = verifySignOffChain(brokenLink);
    assert.equal(res3.valid, false);
    assert.equal(res3.issues.some((i) => i.code === 'BROKEN_HASH_LINK'), true);

    // 4. Remove key from registry -> UNKNOWN_KEY
    const missingKey: SignOffLedger = { ...ledger, keys: [] };
    const res4 = verifySignOffChain(missingKey);
    assert.equal(res4.valid, false);
    assert.equal(res4.issues.some((i) => i.code === 'UNKNOWN_KEY'), true);
    assert.equal(verifyMilestoneSignOff(missingKey, { milestoneType: 'period_close', targetSha256: SAMPLE_HASH_A }).verified, false);
  });

  it('persists ledgers atomically, exports JSONL, rejects symlinks, and works end-to-end via CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-sign-cli-'));
    try {
      const kfPath = join(dir, 'prep.key.json');
      const kf2Path = join(dir, 'prep-v2.key.json');
      const ledgerPath = join(dir, 'signoff-ledger.json');
      const out: string[] = [];
      const err: string[] = [];
      const io = { stdout: (t: string) => { out.push(t); }, stderr: (t: string) => { err.push(t); } };

      assert.equal(await runCli(['sign', '--help'], io), 0);
      assert.equal(
        await runCli([
          'sign', 'keygen',
          '--out', kfPath,
          '--ledger', ledgerPath,
          '--preparer-id', 'cpa-cli',
          '--name', 'CLI Preparer',
          '--passphrase', 'cli-passphrase-2026',
          '--ptin', 'P11223344',
        ], io),
        0,
      );
      const keygenOut = JSON.parse(out[out.length - 1]!) as { summary: { keyId: string; ptinLast4: string } };
      assert.equal(keygenOut.summary.ptinLast4, '3344');

      assert.equal(
        await runCli([
          'sign', 'record',
          '--keyfile', kfPath,
          '--ledger', ledgerPath,
          '--milestone', 'return_signoff',
          '--target-sha256', SAMPLE_HASH_A,
          '--passphrase', 'cli-passphrase-2026',
          '--client-number', '1040-01',
        ], io),
        0,
      );
      assert.equal(
        await runCli([
          'sign', 'verify',
          '--ledger', ledgerPath,
          '--milestone', 'return_signoff',
          '--target-sha256', SAMPLE_HASH_A,
        ], io),
        0,
      );
      assert.equal(
        await runCli([
          'sign', 'verify',
          '--ledger', ledgerPath,
          '--milestone', 'efile_release',
          '--target-sha256', SAMPLE_HASH_A,
        ], io),
        3,
      );
      assert.equal(
        await runCli([
          'sign', 'rotate',
          '--previous-key-id', keygenOut.summary.keyId,
          '--previous-keyfile', kfPath,
          '--previous-passphrase', 'cli-passphrase-2026',
          '--out', kf2Path,
          '--ledger', ledgerPath,
          '--preparer-id', 'cpa-cli',
          '--name', 'CLI Preparer',
          '--passphrase', 'cli-passphrase-2027',
        ], io),
        0,
      );
      assert.equal(await runCli(['sign', 'verify', '--ledger', ledgerPath], io), 0);

      const loaded = loadSignOffLedger(ledgerPath);
      assert.equal(loaded.schema, SIGNING_LEDGER_SCHEMA);
      assert.equal(loaded.keys.length, 2);
      const jsonl = serializeSignOffRecordsJsonl(loaded);
      assert.equal(jsonl.trim().split('\n').length, 1);

      // Symlink rejection (FM-031)
      const linkPath = join(dir, 'link.json');
      symlinkSync(ledgerPath, linkPath);
      assert.throws(() => loadSignOffLedger(linkPath), /symbolic link/i);

      // Prototype pollution rejection (FM-014)
      const pollutedPath = join(dir, 'polluted.json');
      writeFileSync(pollutedPath, '{"__proto__":{"polluted":true},"schema":"sovereign.signoff-ledger.v1","keys":[],"records":[]}');
      assert.throws(() => loadSignOffLedger(pollutedPath), /prototype|__proto__|unsafe/i);

      // Empty ledger when missing
      const empty = loadSignOffLedger(join(dir, 'does-not-exist.json'));
      assert.equal(empty.records.length, 0);
      saveSignOffLedger(join(dir, 'saved.json'), empty);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers adversarial structural, timestamp, rotation, registry, and store error branches', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-sign-adv-'));
    try {
      const { keyfile } = generatePreparerKeyfile({
        preparerId: 'p-adv',
        preparerName: 'Adv CPA',
        passphrase: 'adv-passphrase-1234',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      const { keyfile: otherKf } = generatePreparerKeyfile({
        preparerId: 'p-other',
        preparerName: 'Other CPA',
        passphrase: 'adv-passphrase-1234',
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      // Keyfile structure validation branches
      assert.throws(() => loadPreparerKeyfile(join(dir, 'missing.json')), /not found/);
      const badJsonPath = join(dir, 'bad-struct.json');
      writeFileSync(badJsonPath, '[]');
      assert.throws(() => loadPreparerKeyfile(badJsonPath), /JSON object/);
      writeFileSync(badJsonPath, JSON.stringify({ ...keyfile, schema: 'bad' }));
      assert.throws(() => loadPreparerKeyfile(badJsonPath), /Unsupported keyfile/);
      writeFileSync(badJsonPath, JSON.stringify({ ...keyfile, preparerId: 123 }));
      assert.throws(() => loadPreparerKeyfile(badJsonPath), /missing required/);
      writeFileSync(badJsonPath, JSON.stringify({ ...keyfile, keyId: 'ed25519:0000000000000000' }));
      assert.throws(() => loadPreparerKeyfile(badJsonPath), /does not match publicKeyPem/);
      writeFileSync(badJsonPath, JSON.stringify({ ...keyfile, cipher: { ...keyfile.cipher, name: 'aes-128-ecb' } }));
      assert.throws(() => loadPreparerKeyfile(badJsonPath), /valid kdf or cipher/);

      // Rotation error branches
      assert.throws(
        () => rotatePreparerKey({
          previousKeyId: 'ed25519:0000000000000000',
          previousKeyfile: keyfile,
          previousPassphrase: 'adv-passphrase-1234',
          preparerId: 'p-adv',
          preparerName: 'Adv CPA',
          newPassphrase: 'new-passphrase-1234',
        }),
        /does not match previousKeyId/,
      );
      assert.throws(
        () => rotatePreparerKey({
          previousKeyId: keyfile.keyId,
          previousKeyfile: keyfile,
          preparerId: 'p-adv',
          preparerName: 'Adv CPA',
          newPassphrase: 'new-passphrase-1234',
        }),
        /previousPassphrase is required/,
      );

      // Ledger error branches
      const empty = createEmptySignOffLedger();
      assert.throws(() => registerPreparerKey(empty, { ...keyfile, keyId: 'ed25519:0000000000000000' }), /fingerprint/);
      const reg = registerPreparerKey(empty, keyfile);
      assert.throws(
        () => registerPreparerKey(reg, { ...otherKf, keyId: keyfile.keyId, publicKeyPem: keyfile.publicKeyPem }),
        /already registered/,
      );
      assert.throws(() => revokePreparerKey(reg, { keyId: 'ed25519:nope', reason: 'lost' }), /unknown key/);
      assert.throws(() => revokePreparerKey(reg, { keyId: keyfile.keyId, reason: '   ' }), /non-empty/);
      assert.throws(() => rotateLedgerPreparerKey(reg, { newKey: otherKf }), /rotatedFromKeyId/);
      assert.throws(
        () => appendSignOffRecord(empty, {
          keyfile,
          passphrase: 'adv-passphrase-1234',
          milestoneType: 'invalid_milestone' as MilestoneType,
          targetSha256: SAMPLE_HASH_A,
        }),
        /Unsupported milestoneType/,
      );
      assert.throws(
        () => appendSignOffRecord(empty, {
          keyfile,
          passphrase: 'adv-passphrase-1234',
          milestoneType: 'period_close',
          targetSha256: 'not-a-sha256',
        }),
        /64-character/,
      );
      assert.throws(
        () => appendSignOffRecord(empty, {
          keyfile,
          passphrase: 'adv-passphrase-1234',
          milestoneType: 'period_close',
          targetSha256: SAMPLE_HASH_A,
          signedAt: 'not-a-date',
        }),
        /ISO-8601/,
      );
      assert.throws(
        () => appendSignOffRecord(empty, {
          keyfile,
          passphrase: 'adv-passphrase-1234',
          milestoneType: 'period_close',
          targetSha256: SAMPLE_HASH_A,
        }),
        /not registered/,
      );

      // Verify chain edge issues: bad ledger schema, duplicate keyId, mismatched keyId, bad record schema/milestone/hash/timestamp/preparer/pubkey
      const { ledger: validLed, record: validRec } = appendSignOffRecord(reg, {
        keyfile,
        passphrase: 'adv-passphrase-1234',
        milestoneType: 'period_close',
        targetSha256: SAMPLE_HASH_A,
        signedAt: '2026-02-01T00:00:00.000Z',
      });
      const messyLedger: SignOffLedger = {
        schema: 'bad.schema' as typeof SIGNING_LEDGER_SCHEMA,
        keys: [
          validLed.keys[0]!,
          validLed.keys[0]!,
          { ...validLed.keys[0]!, keyId: 'ed25519:1111111111111111' },
        ],
        records: [
          {
            ...validRec,
            schema: 'bad.rec' as typeof SIGNING_RECORD_SCHEMA,
            milestoneType: 'bogus' as MilestoneType,
            targetSha256: 'short',
            publicKeyPem: otherKf.publicKeyPem,
            preparerId: 'wrong-prep',
            signedAt: 'not-iso',
          },
        ],
      };
      const messyCheck = verifySignOffChain(messyLedger);
      assert.equal(messyCheck.valid, false);
      assert.equal(messyCheck.issues.some((i) => i.code === 'DUPLICATE_KEY_ID'), true);
      assert.equal(messyCheck.issues.some((i) => i.code === 'KEY_ID_MISMATCH'), true);
      assert.equal(messyCheck.issues.some((i) => i.code === 'INVALID_MILESTONE'), true);
      assert.equal(messyCheck.issues.some((i) => i.code === 'INVALID_TARGET_HASH'), true);
      assert.equal(messyCheck.issues.some((i) => i.code === 'PUBLIC_KEY_MISMATCH'), true);
      assert.equal(messyCheck.issues.some((i) => i.code === 'PREPARER_MISMATCH'), true);
      assert.equal(messyCheck.issues.some((i) => i.code === 'INVALID_TIMESTAMP'), true);

      // Store error branches
      const arrPath = join(dir, 'arr.json');
      writeFileSync(arrPath, '[]');
      assert.throws(() => loadSignOffLedger(arrPath), /JSON object/);
      writeFileSync(arrPath, JSON.stringify({ schema: 'wrong', keys: [], records: [] }));
      assert.throws(() => loadSignOffLedger(arrPath), /Invalid sign-off ledger/);
      assert.throws(
        () => saveSignOffLedger(arrPath, { schema: 'wrong' as typeof SIGNING_LEDGER_SCHEMA, keys: [], records: [] }),
        /invalid schema/,
      );

      // CLI unknown sign subcommand & missing flag
      const io = { stdout: () => {}, stderr: () => {} };
      assert.equal(await runCli(['sign', 'unknown-sub'], io), 1);
      assert.equal(await runCli(['sign', 'keygen'], io), 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
