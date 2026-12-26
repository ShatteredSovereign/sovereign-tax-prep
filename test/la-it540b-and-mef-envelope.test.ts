import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  appendSignOffRecord,
  buildMefEnvelopeXml,
  computeLaApportionmentRatio,
  computeLaIt540B,
  createEmptySignOffLedger,
  dollars,
  generatePreparerKeyfile,
  hasUnsafeXmlText,
  isValidOfficeIp,
  registerPreparerKey,
  runCli,
  saveSignOffLedger,
  type MefEnvelopeInput,
} from '../src/index.ts';

const VALID_DEVICE_ID = '0123456789abcdef0123456789abcdef01234567';
const BASE_SOFTWARE = {
  softwareId: '12345678',
  softwareVersion: '0.1.0',
  etin: '54321',
  efin: '720001',
  mode: 'ATS' as const,
};

function makeBaseEnvelope(overrides: Partial<MefEnvelopeInput> = {}): MefEnvelopeInput {
  return {
    schemaVersion: 'ty2026',
    taxYear: 2026,
    returnType: '1040',
    software: BASE_SOFTWARE,
    originatorType: 'ERO',
    preparerFirm: {
      firmEin: '72-1234567',
      firmName: "O'Brien & Sons CPAs, LLC",
      preparerName: 'Tyler Tolbert',
      ptin: 'P12345678',
    },
    filer: {
      tin: '123-45-6789',
      tinType: 'SSN',
      name: 'Jane Q. Taxpayer',
      addressLine1: '100 Ryan St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    summary: {
      adjustedGrossOrTotalIncomeCents: dollars(100_000),
      taxableIncomeCents: dollars(85_000),
      totalTaxCents: dollars(14_000),
      totalPaymentsCents: dollars(15_000),
      refundCents: dollars(1_000),
      amountOwedCents: 0,
    },
    deviceId: VALID_DEVICE_ID,
    manualOfficeIp: '203.0.113.42',
    returnTimestamp: '2026-04-15T14:30:00.000Z',
    ...overrides,
  };
}

describe('Louisiana Form IT-540B (Nonresident & Part-Year Resident)', () => {
  it('computes 2025/2026 Act 11 flat 3.0% tax with prorated standard deduction', () => {
    const res2025 = computeLaIt540B({
      taxYear: 2025,
      filingStatus: 'single',
      residencyStatus: 'nonresident',
      federalAgiCents: dollars(100_000),
      louisianaSourceAgiCents: dollars(40_000),
      stateWithheldCents: dollars(1_200),
    });
    assert.equal(res2025.formId, 'IT-540B');
    assert.equal(res2025.packStatus, 'FINAL');
    assert.equal(res2025.laRatio, 0.4);
    assert.equal(res2025.fullYearDeductionCents, dollars(12_500));
    assert.equal(res2025.proratedDeductionCents, dollars(5_000));
    assert.equal(res2025.stateTaxableIncomeCents, dollars(35_000));
    assert.equal(res2025.stateTaxCents, dollars(1_050)); // 3.0% of $35,000
    assert.equal(res2025.refundCents, dollars(150));
    assert.equal(res2025.amountOwedCents, 0);

    const res2026 = computeLaIt540B({
      taxYear: 2026,
      filingStatus: 'mfj',
      residencyStatus: 'part-year',
      federalAgiCents: dollars(200_000),
      louisianaSourceAgiCents: dollars(50_000),
      daysInLouisiana: 92,
      stateEstimatedPaymentsCents: dollars(1_000),
    });
    assert.equal(res2026.packStatus, 'FINAL');
    assert.equal(res2026.laRatio, 0.25);
    assert.equal(res2026.fullYearDeductionCents, dollars(25_750));
    assert.equal(res2026.proratedDeductionCents, 643_750); // 25% of $25,750
    assert.equal(res2026.stateTaxableIncomeCents, 4_356_250);
    assert.equal(res2026.stateTaxCents, 130_688); // 3.00% of $43,562.50, rounded
    assert.equal(res2026.amountOwedCents, 30_688);
    assert.equal(res2026.notes.some((n) => n.includes('92 days')), true);
  });

  it('handles 0% LA source, 100% LA source, negative federal AGI, and 2024 tiered proration', () => {
    // 0% LA source
    const zero = computeLaIt540B({
      taxYear: 2025,
      filingStatus: 'single',
      residencyStatus: 'nonresident',
      federalAgiCents: dollars(80_000),
      louisianaSourceAgiCents: 0,
    });
    assert.equal(zero.laRatio, 0);
    assert.equal(zero.proratedDeductionCents, 0);
    assert.equal(zero.stateTaxCents, 0);

    // 100% LA source
    const full = computeLaIt540B({
      taxYear: 2025,
      filingStatus: 'single',
      residencyStatus: 'part-year',
      federalAgiCents: dollars(60_000),
      louisianaSourceAgiCents: dollars(60_000),
    });
    assert.equal(full.laRatio, 1);
    assert.equal(full.proratedDeductionCents, dollars(12_500));
    assert.equal(full.stateTaxableIncomeCents, dollars(47_500));
    assert.equal(full.stateTaxCents, dollars(1_425));

    // Negative Federal AGI with positive LA-source income caps ratio at 1.0000
    const negFed = computeLaIt540B({
      taxYear: 2025,
      filingStatus: 'single',
      residencyStatus: 'nonresident',
      federalAgiCents: -dollars(10_000),
      louisianaSourceAgiCents: dollars(20_000),
    });
    assert.equal(negFed.laRatio, 1);
    assert.equal(negFed.proratedDeductionCents, dollars(12_500));
    assert.equal(negFed.stateTaxableIncomeCents, dollars(7_500));
    assert.equal(negFed.stateTaxCents, dollars(225));

    // 2024 tiered rates with prorated combined exemption
    const res2024 = computeLaIt540B({
      taxYear: 2024,
      filingStatus: 'mfj',
      residencyStatus: 'nonresident',
      federalAgiCents: dollars(100_000),
      louisianaSourceAgiCents: dollars(50_000),
      dependentsCount: 2,
    });
    assert.equal(res2024.laRatio, 0.5);
    assert.equal(res2024.fullYearDeductionCents, dollars(11_000));
    assert.equal(res2024.proratedDeductionCents, dollars(5_500));
    assert.equal(res2024.stateTaxCents > 0, true);

    // Invalid inputs fail closed
    assert.throws(() => computeLaApportionmentRatio(Number.NaN, 100), /finite integer/);
    assert.throws(
      () => computeLaIt540B({
        taxYear: 2025,
        filingStatus: 'single',
        residencyStatus: 'part-year',
        federalAgiCents: dollars(50_000),
        louisianaSourceAgiCents: dollars(25_000),
        daysInLouisiana: 400,
      }),
      /between 0 and 366/,
    );
  });
});

describe('IRS MeF XML Envelope Scaffolding (ty2026, manual office-IP, sign-off & 7216 gates)', () => {
  it('builds deterministic ty2026 MeF XML envelope with manual IPv4/IPv6 office IP and safe entity escaping', () => {
    const res1 = buildMefEnvelopeXml(makeBaseEnvelope());
    const res2 = buildMefEnvelopeXml(makeBaseEnvelope());
    assert.equal(res1.valid, true);
    assert.equal(res1.schemaVersion, 'ty2026');
    assert.equal(res1.returnVersion, '2026v1.0');
    assert.equal(res1.ipSource, 'manual-office-ip');
    assert.equal(res1.sha256, res2.sha256);
    assert.equal(res1.xml.includes('<IPAddress>203.0.113.42</IPAddress>'), true);
    assert.equal(res1.xml.includes('<DeviceId>0123456789abcdef0123456789abcdef01234567</DeviceId>'), true);
    assert.equal(res1.xml.includes('O&apos;Brien &amp; Sons CPAs, LLC'), true);

    // Manual IPv6 office IP + IT-540B apportionment ratio
    const ipv6Res = buildMefEnvelopeXml(makeBaseEnvelope({
      returnType: 'IT-540B',
      manualOfficeIp: '2001:db8::1',
      summary: {
        adjustedGrossOrTotalIncomeCents: dollars(40_000),
        taxableIncomeCents: dollars(35_000),
        totalTaxCents: dollars(1_050),
        totalPaymentsCents: dollars(1_200),
        refundCents: dollars(150),
        amountOwedCents: 0,
        laRatio: 0.4,
      },
    }));
    assert.equal(ipv6Res.valid, true);
    assert.equal(ipv6Res.xml.includes('<IPAddress>2001:db8::1</IPAddress>'), true);
    assert.equal(ipv6Res.xml.includes('<LouisianaApportionmentRatio>0.4000</LouisianaApportionmentRatio>'), true);
  });

  it('blocks XML injection, CDATA breakouts, invisible characters, and invalid manual office IPs', () => {
    assert.equal(hasUnsafeXmlText('Safe Name & Co.'), false);
    assert.equal(hasUnsafeXmlText('Evil ]]> Breakout'), true);
    assert.equal(hasUnsafeXmlText('<script>alert(1)</script>'), true);

    const injectedFiler = buildMefEnvelopeXml(makeBaseEnvelope({
      filer: {
        tin: '123-45-6789',
        tinType: 'SSN',
        name: 'Jane </NameLine1Txt><Injected>1</Injected>',
        addressLine1: '100 Main ]]> St',
        city: 'Lake Charles',
        state: 'LA',
        zip: '70601',
      },
    }));
    assert.equal(injectedFiler.valid, false);
    assert.equal(injectedFiler.xml, '');
    assert.equal(injectedFiler.issues.some((i) => i.ruleCode === 'MEF-XML-INJECTION' && i.field === 'filer.name'), true);
    assert.equal(injectedFiler.issues.some((i) => i.ruleCode === 'MEF-XML-INJECTION' && i.field === 'filer.addressLine1'), true);

    const injectedFirm = buildMefEnvelopeXml(makeBaseEnvelope({
      preparerFirm: {
        firmEin: '72-1234567',
        firmName: '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
        preparerName: 'CPA\u202EAttacker',
        ptin: 'P12345678',
      },
    }));
    assert.equal(injectedFirm.valid, false);
    assert.equal(injectedFirm.issues.filter((i) => i.ruleCode === 'MEF-XML-INJECTION').length >= 2, true);

    for (const badIp of ['', '999.999.999.999', '192.168.1', ' 203.0.113.42 ', 'fe80::1%eth0', 'not-an-ip']) {
      assert.equal(isValidOfficeIp(badIp), false);
      const r = buildMefEnvelopeXml(makeBaseEnvelope({ manualOfficeIp: badIp }));
      assert.equal(r.valid, false);
      assert.equal(r.issues.some((i) => i.ruleCode === 'MEF-IP-001'), true);
    }
  });

  it('enforces firm cryptographic sign-off gate and IRC 7216 consent gate', () => {
    const targetSha = 'd'.repeat(64);
    const { keyfile } = generatePreparerKeyfile({
      preparerId: 'cpa-sign',
      preparerName: 'Signing Partner',
      passphrase: 'partner-passphrase-2026',
      ptinOrLast4: 'P12345678',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const emptyLedger = registerPreparerKey(createEmptySignOffLedger(), keyfile);

    // Fails without matching sign-off
    const missingSignOff = buildMefEnvelopeXml(makeBaseEnvelope({
      signOff: { required: true, ledger: emptyLedger, targetSha256: targetSha },
    }));
    assert.equal(missingSignOff.valid, false);
    assert.equal(missingSignOff.issues.some((i) => i.ruleCode === 'MEF-SIGNOFF-003'), true);

    // Succeeds once signed for return_signoff
    const { ledger: signedLedger } = appendSignOffRecord(emptyLedger, {
      keyfile,
      passphrase: 'partner-passphrase-2026',
      milestoneType: 'return_signoff',
      targetSha256: targetSha,
      signedAt: '2026-04-15T14:00:00.000Z',
    });
    const okSignOff = buildMefEnvelopeXml(makeBaseEnvelope({
      signOff: { required: true, ledger: signedLedger, targetSha256: targetSha },
    }));
    assert.equal(okSignOff.valid, true);
    assert.equal(okSignOff.verifiedSignOff?.milestoneType, 'return_signoff');

    // IRC 7216 gate denies unconsented cloud AI provider
    const dir = mkdtempSync(join(tmpdir(), 'stax-mef-7216-'));
    try {
      const denied = buildMefEnvelopeXml(makeBaseEnvelope({
        consentGate: {
          dataDir: dir,
          request: {
            firmId: 'firm-1',
            clientId: 'client-1',
            taxYear: 2026,
            taxpayerKind: 'form1040',
            purposeCode: 'cloud-ai-review',
            provider: 'openai',
            endpointHost: 'api.openai.com',
            now: '2026-04-15',
          },
        },
      }));
      assert.equal(denied.valid, false);
      assert.equal(denied.issues.some((i) => i.ruleCode === 'MEF-7216-DENIED'), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs stax it540b and stax mef-envelope via CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-mef-cli-'));
    try {
      const it540bPath = join(dir, 'it540b.json');
      writeFileSync(it540bPath, JSON.stringify({
        taxYear: 2025,
        filingStatus: 'single',
        residencyStatus: 'nonresident',
        federalAgiCents: dollars(100_000),
        louisianaSourceAgiCents: dollars(50_000),
      }));

      const targetSha = 'e'.repeat(64);
      const { keyfile } = generatePreparerKeyfile({
        preparerId: 'cpa-cli-2',
        preparerName: 'CLI Partner',
        passphrase: 'cli-partner-pass-2026',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      const { ledger } = appendSignOffRecord(createEmptySignOffLedger(), {
        keyfile,
        passphrase: 'cli-partner-pass-2026',
        milestoneType: 'efile_release',
        targetSha256: targetSha,
        signedAt: '2026-04-15T14:00:00.000Z',
        autoRegisterKey: true,
      });
      const ledgerPath = join(dir, 'ledger.json');
      saveSignOffLedger(ledgerPath, ledger);

      const envPath = join(dir, 'envelope.json');
      writeFileSync(envPath, JSON.stringify(makeBaseEnvelope({
        signOff: { required: true, targetSha256: targetSha },
      })));

      const out: string[] = [];
      const io = { stdout: (t: string) => { out.push(t); }, stderr: () => {} };
      assert.equal(await runCli(['it540b', it540bPath], io), 0);
      const itRes = JSON.parse(out[out.length - 1]!) as { formId: string; stateTaxCents: number };
      assert.equal(itRes.formId, 'IT-540B');
      assert.equal(itRes.stateTaxCents, 131_250);

      assert.equal(await runCli(['mef-envelope', envPath, '--ledger', ledgerPath, '--office-ip', '198.51.100.7'], io), 0);
      const envRes = JSON.parse(out[out.length - 1]!) as { valid: boolean; officeIp: string };
      assert.equal(envRes.valid, true);
      assert.equal(envRes.officeIp, '198.51.100.7');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('covers all LA IT-540B and MeF envelope validation error branches', async () => {
    // LA IT-540B 2024 zero taxable income, additions/subtractions, unsupported year
    const zero2024 = computeLaIt540B({
      taxYear: 2024,
      filingStatus: 'single',
      residencyStatus: 'nonresident',
      federalAgiCents: dollars(4_000),
      louisianaSourceAgiCents: dollars(2_000),
      laAdditionsCents: dollars(100),
      laSubtractionsCents: dollars(100),
    });
    assert.equal(zero2024.stateTaxCents, 0);
    assert.throws(
      () => computeLaIt540B({
        taxYear: 2023 as 2024,
        filingStatus: 'single',
        residencyStatus: 'nonresident',
        federalAgiCents: dollars(50_000),
        louisianaSourceAgiCents: dollars(25_000),
      }),
      /Unsupported LA IT-540B tax year/,
    );

    // MeF envelope config, deviceId, TIN, address, firm, timestamp, broken ledger, and missing ledger branches
    const badAll = buildMefEnvelopeXml(makeBaseEnvelope({
      schemaVersion: 'ty2025',
      returnTimestamp: 'not-a-timestamp',
      software: { softwareId: '123', softwareVersion: '0.1.0', etin: '12', efin: '123', mode: 'ATS' },
      deviceId: 'short-device-id',
      filer: {
        tin: '000-00-0000',
        tinType: 'SSN',
        name: '   ',
        addressLine1: '100 Main St',
        city: 'Lake Charles',
        state: 'LOUISIANA',
        zip: 'ABCDE',
      },
      preparerFirm: {
        firmEin: '123',
        firmName: 'Valid Firm',
        preparerName: 'Valid CPA',
        ptin: 'BAD-PTIN',
      },
      signOff: { required: true, targetSha256: 'a'.repeat(64) },
    }));
    assert.equal(badAll.valid, false);
    const codes = new Set(badAll.issues.map((i) => i.ruleCode));
    for (const expected of ['MEF-TS-001', 'MEF-CFG-001', 'MEF-CFG-002', 'MEF-CFG-003', 'MEF-DEV-001', 'MEF-TIN-001', 'MEF-TXT-001', 'MEF-ADDR-001', 'MEF-ADDR-002', 'MEF-FIRM-001', 'MEF-FIRM-002', 'MEF-SIGNOFF-001']) {
      assert.equal(codes.has(expected), true, `Expected ruleCode ${expected}`);
    }

    // Broken sign-off ledger chain fails with MEF-SIGNOFF-002
    const brokenLedgerRes = buildMefEnvelopeXml(makeBaseEnvelope({
      preparerFirm: undefined,
      filer: { tin: '72-1234567', tinType: 'EIN', name: 'Pelican LLC', addressLine1: '1 Port Rd', city: 'Lake Charles', state: 'LA', zip: '70601-1234' },
      signOff: {
        required: true,
        targetSha256: 'a'.repeat(64),
        ledger: { schema: 'bad' as 'sovereign.signoff-ledger.v1', keys: [], records: [] },
      },
    }));
    assert.equal(brokenLedgerRes.valid, false);
    assert.equal(brokenLedgerRes.issues.some((i) => i.ruleCode === 'MEF-SIGNOFF-002'), true);

    // CLI missing arg paths
    const io = { stdout: () => {}, stderr: () => {} };
    assert.equal(await runCli(['it540b'], io), 1);
    assert.equal(await runCli(['mef-envelope'], io), 1);
  });
});
