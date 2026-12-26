import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildAccountantCopyPackage,
  buildClientDeliveryPackage,
  buildGovernmentCopyPackage,
  computeForm1040,
  computeForm1065,
  computeForm1120S,
  computeVarianceBps,
  getStatePlugin,
  maskBankAccount,
  maskTin,
  normalizeBareDomain,
  renderK1OwnerHtmlSection,
  renderPackageHtml,
  runCli,
  splitQuarterlyCents,
  type DeliveryPackageInput,
  type Form1040Input,
} from '../src/index.ts';

function sampleOwed1040Input(): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: { firstName: 'Jordan', lastName: 'Mercer', ssn: '123-45-6789', dob: '1988-05-14', streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601' },
    w2s: [{ employerName: 'Acme Corp', employerEin: '72-1111111', wagesCents: 14_500_000, federalWithheldCents: 1_500_000, socialSecurityWagesCents: 14_500_000, medicareWagesCents: 14_500_000 }],
    scheduleC: [{ businessName: 'Mercer Advisory', principalBusinessCode: '541610', grossReceiptsCents: 4_000_000, operatingExpensesCents: 500_000 }],
  };
}

function sampleRefund1040Input(): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'diy',
    taxpayer: { firstName: 'Elena', lastName: 'Vance', ssn: '219-65-4321', dob: '1991-09-22', streetAddress: '200 Oak Ave', city: 'Lake Charles', state: 'LA', zip: '70601' },
    w2s: [{ employerName: 'Northstar Labs', employerEin: '72-2222222', wagesCents: 8_000_000, federalWithheldCents: 2_500_000, socialSecurityWagesCents: 8_000_000, medicareWagesCents: 8_000_000 }],
  };
}

function extractHtmlSectionIds(html: string): string[] {
  const matches = [...html.matchAll(/data-section="([^"]+)"/g)];
  return matches.map((m) => m[1] ?? '');
}

describe('CPA Delivery Packages (Client, Accountant, Government) — Assembly, Collation & Isolation', () => {
  it('assembles a complete pre-collated Client Delivery Package with exact physical print order and one-click Print HTML', () => {
    const input1040 = sampleOwed1040Input();
    const federal = computeForm1040(input1040);
    const state = getStatePlugin('LA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal });
    const business = computeForm1065({
      taxYear: 2025,
      entityName: 'Bayou Capital Partners LP',
      ein: '12-3456789',
      grossReceiptsCents: 50_000_000,
      otherDeductionsCents: 20_000_000,
      owners: [
        { name: 'Alice Partner', tin: '111-11-1111', ownershipBps: 6000, guaranteedPaymentsCents: 2_000_000, generalPartner: true },
        { name: 'Bob Partner', tin: '222-22-2222', ownershipBps: 4000, guaranteedPaymentsCents: 1_000_000, generalPartner: false },
      ],
    });

    const pkgInput: DeliveryPackageInput = {
      federal,
      state,
      business,
      taxpayerName: 'Jordan Mercer',
      taxpayerTin: '123-45-6789',
      deliveryMethod: 'e-file',
      firm: {
        name: 'Infinite Systems CPA Group',
        addressLines: ['100 Sovereign Way', 'Lake Charles, LA 70601'],
        phone: '337-555-0199',
        email: 'inquiries@infinitesystems.org',
        domain: 'https://infinitesystems.org/',
        preparerName: 'Tyler Tolbert, CPA',
      },
      priorYear: {
        taxYear: 2024,
        totalIncomeCents: 16_000_000,
        agiCents: 15_800_000,
        deductionsCents: 1_460_000,
        taxableIncomeCents: 14_340_000,
        totalTaxCents: 2_800_000,
        totalPaymentsCents: 2_500_000,
        refundCents: 0,
        amountOwedCents: 300_000,
        marginalRateBps: 2400,
      },
      bankAccount: {
        routingNumber: '021000021',
        accountNumber: '9876543210',
        accountType: 'checking',
        transferType: 'direct-debit',
        amountCents: federal.amountOwedCents,
      },
      carryforwardsExtra: {
        nolCarryforwardCents: 500_000,
        charitableCarryforwardCents: 120_000,
        passiveActivityLossCents: 250_000,
        amtCreditCarryforwardCents: 80_000,
      },
      feeInvoice: {
        invoiceNumber: 'INV-2026-0415',
        issuedDate: '2026-03-20',
        dueDate: '2026-04-15',
        amountCents: 185_000,
        status: 'due',
        billingRef: 'stb-9912',
      },
      generatedAt: '2026-03-20T12:00:00.000Z',
    };

    const clientPkg = buildClientDeliveryPackage(pkgInput);
    assert.equal(clientPkg.packageType, 'client-delivery-package');
    assert.equal(clientPkg.copyType, 'client-copy');
    assert.equal(clientPkg.watermark, 'CLIENT COPY — DO NOT FILE');

    // Bare domain enforcement (no https://)
    assert.equal(clientPkg.transmittalLetter.firm.domain, 'infinitesystems.org');
    assert.ok(!clientPkg.transmittalLetter.closingSignOff.includes('https://'));
    assert.ok(clientPkg.transmittalLetter.closingSignOff.includes('infinitesystems.org'));

    // Exact 11-part physical print order in JSON sectionOrder
    const expectedOrder = [
      'transmittal-letter',
      'action-checklist',
      'two-year-comparison',
      'signature-form:federal:form-8879',
      'signature-form:la:la-r-8453',
      'balance-due-voucher:federal:form-1040-v',
      'balance-due-voucher:la:la-it-540v',
      'estimated-voucher:federal:form-1040-es:q1',
      'estimated-voucher:federal:form-1040-es:q2',
      'estimated-voucher:federal:form-1040-es:q3',
      'estimated-voucher:federal:form-1040-es:q4',
      'estimated-voucher:la:la-it-540es:q1',
      'estimated-voucher:la:la-it-540es:q2',
      'estimated-voucher:la:la-it-540es:q3',
      'estimated-voucher:la:la-it-540es:q4',
      'federal-return-copy',
      'state-return-copy',
      'carryforward-summary',
      'k1-owner-packet:0',
      'k1-owner-packet:1',
      'fee-invoice-summary',
    ];
    assert.deepEqual(clientPkg.sectionOrder, expectedOrder);

    // HTML binder matches exact collation order & one-click Print toolbar
    const html = renderPackageHtml(clientPkg);
    assert.deepEqual(extractHtmlSectionIds(html), expectedOrder);
    assert.ok(html.includes('name="sovereign-section-order"'));
    assert.ok(html.includes('onclick="window.print()"'));
    assert.ok(html.includes('Print / Save PDF'));
    assert.ok(html.includes('@page { size: letter; margin: 0.65in; }'));
    assert.ok(html.includes('break-before: page; page-break-before: always;'));
    assert.ok(html.includes('.print-toolbar { display: none !important; }'));
    assert.ok(!html.includes('<script'));
    assert.ok(!html.includes('fonts.googleapis.com'));
  });

  it('strictly isolates internal firm workpapers, overrides, review notes, and research memos from Client and Government copies', () => {
    const federal = computeForm1040(sampleOwed1040Input());
    const state = getStatePlugin('LA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal });

    const CANARY_NOTE = 'INTERNAL-SECRET-NOTE-9981-DO-NOT-SHOW-CLIENT';
    const CANARY_OVERRIDE = 'INTERNAL-OVERRIDE-REASON-7742';
    const CANARY_MEMO = 'INTERNAL-TAX-MEMO-IRC-162-5519';
    const CANARY_WORKPAPER = 'GlassBox_Mercer_2025_Internal.xlsx';
    const CANARY_TICKMARK = 'PARTNER-SIGNOFF-CANARY-3310';

    const sharedInput: DeliveryPackageInput = {
      federal,
      state,
      taxpayerName: 'Jordan Mercer',
      taxpayerTin: '123-45-6789',
      internalWorkpapers: {
        workpaperIndex: [{ id: 'WP-1', title: 'Glass-Box Workbook', filename: CANARY_WORKPAPER, worksheetType: 'xlsx', attached: true }],
        overrides: [{
          form: 'Form 1040',
          line: '11',
          computedCents: 18_000_000,
          overrideCents: 17_900_000,
          deltaCents: -100_000,
          reason: CANARY_OVERRIDE,
          preparer: 'Staff A',
          timestamp: '2026-03-19T10:00:00Z',
          partnerSignedOff: true,
        }],
        tickmarks: [{ form: 'Form 1040', line: '11', tier: 'partner', reviewer: CANARY_TICKMARK, signedAt: '2026-03-19T11:00:00Z', stale: false }],
        reviewNotes: [{ id: 'RN-1', form: 'Schedule C', line: '31', author: 'Partner', status: 'open', note: CANARY_NOTE, carryForwardToNextYear: true }],
        mefReceipt: { submissionId: 'MEF-SUB-889900', status: 'accepted', acceptedAt: '2026-03-20T13:00:00Z', efin: '720001' },
        researchMemos: [{ memoId: 'RM-42', title: 'Deductibility Analysis', citation: 'IRC §162', conclusionSummary: CANARY_MEMO }],
      },
    };

    const clientPkg = buildClientDeliveryPackage(sharedInput);
    const govPkg = buildGovernmentCopyPackage(sharedInput);
    const acctPkg = buildAccountantCopyPackage(sharedInput);

    const clientJson = JSON.stringify(clientPkg);
    const clientHtml = renderPackageHtml(clientPkg);
    const govJson = JSON.stringify(govPkg);
    const govHtml = renderPackageHtml(govPkg);
    const acctJson = JSON.stringify(acctPkg);
    const acctHtml = renderPackageHtml(acctPkg);

    for (const canary of [CANARY_NOTE, CANARY_OVERRIDE, CANARY_MEMO, CANARY_WORKPAPER, CANARY_TICKMARK, 'MEF-SUB-889900']) {
      assert.ok(!clientJson.includes(canary), `Client JSON leaked ${canary}`);
      assert.ok(!clientHtml.includes(canary), `Client HTML leaked ${canary}`);
      assert.ok(!govJson.includes(canary), `Government JSON leaked ${canary}`);
      assert.ok(!govHtml.includes(canary), `Government HTML leaked ${canary}`);
      assert.ok(acctJson.includes(canary), `Accountant JSON missing ${canary}`);
    }
    assert.ok(acctHtml.includes(CANARY_NOTE));
    assert.ok(acctHtml.includes(CANARY_OVERRIDE));
    assert.ok(acctHtml.includes(CANARY_MEMO));
    assert.ok(acctHtml.includes(CANARY_WORKPAPER));

    // Government Copy has zero watermarks and zero transmittal cover fluff
    assert.equal(govPkg.watermark, null);
    assert.ok(!govHtml.includes('CLIENT COPY'));
    assert.ok(!govHtml.includes('ACCOUNTANT COPY'));
    assert.ok(!govHtml.includes('Transmittal Letter'));
    assert.ok(govPkg.taxpayerTin === '123-45-6789');
    assert.deepEqual(extractHtmlSectionIds(govHtml), [...govPkg.sectionOrder]);
    assert.deepEqual(extractHtmlSectionIds(acctHtml), [...acctPkg.sectionOrder]);
  });

  it('enforces strict K-1 cross-owner isolation for 1065 and 1120-S returns', () => {
    const federal = computeForm1040(sampleOwed1040Input());
    const sCorp = computeForm1120S({
      taxYear: 2025,
      entityName: 'Pelican Engineering Inc',
      ein: '72-9988776',
      grossReceiptsCents: 30_000_000,
      otherDeductionsCents: 10_000_000,
      owners: [
        { name: 'Alice Shareholder', tin: '111-22-3333', ownershipBps: 7000 },
        { name: 'Zed Shareholder', tin: '444-55-6666', ownershipBps: 3000 },
      ],
    });
    const basisMap = new Map([
      ['Alice Shareholder', { beginningBasisCents: 5_000_000, endingBasisCents: 19_000_000, atRiskAmountCents: 19_000_000 }],
      ['Zed Shareholder', { beginningBasisCents: 2_000_000, endingBasisCents: 8_000_000, atRiskAmountCents: 8_000_000 }],
    ]);

    const pkg = buildClientDeliveryPackage({
      federal,
      business: sCorp,
      taxpayerName: 'Pelican Engineering Inc',
      taxpayerTin: '72-9988776',
      k1BasisByOwner: basisMap,
    });

    assert.equal(pkg.k1OwnerPackets.length, 2);
    const aliceJson = JSON.stringify(pkg.k1OwnerPackets[0]);
    const aliceHtml = renderK1OwnerHtmlSection(pkg.k1OwnerPackets[0]!, 0);
    const zedJson = JSON.stringify(pkg.k1OwnerPackets[1]);
    const zedHtml = renderK1OwnerHtmlSection(pkg.k1OwnerPackets[1]!, 1);

    // Partner A never sees Partner B
    for (const forbidden of ['Zed Shareholder', '444-55-6666', '6666', '6000000']) {
      assert.ok(!aliceJson.includes(forbidden));
      assert.ok(!aliceHtml.includes(forbidden));
    }
    // Partner B never sees Partner A
    for (const forbidden of ['Alice Shareholder', '111-22-3333', '3333', '14000000']) {
      assert.ok(!zedJson.includes(forbidden));
      assert.ok(!zedHtml.includes(forbidden));
    }
    // Masked owner TINs and entity EINs
    assert.equal(pkg.k1OwnerPackets[0]!.ownerTinMasked, '***-**-3333');
    assert.equal(pkg.k1OwnerPackets[0]!.entityEinMasked, '**-***8776');
  });

  it('masks TINs and bank accounts in Client Copy and escapes hostile HTML payloads', () => {
    const federal = computeForm1040(sampleRefund1040Input());
    const pkg = buildClientDeliveryPackage({
      federal,
      taxpayerName: '<script>alert("xss")</script> Elena Vance',
      taxpayerTin: '219-65-4321',
      deliveryMethod: 'paper-mail',
      bankAccount: {
        routingNumber: '111000025',
        accountNumber: '5550001234',
        accountType: 'savings',
        transferType: 'direct-deposit',
        amountCents: federal.refundCents,
      },
    });

    const json = JSON.stringify(pkg);
    const html = renderPackageHtml(pkg);
    assert.ok(!json.includes('219-65-4321'));
    assert.ok(!json.includes('111000025'));
    assert.ok(!json.includes('5550001234'));
    assert.ok(json.includes('***-**-4321'));
    assert.ok(json.includes('*****0025'));
    assert.ok(json.includes('****1234'));
    // Refund return must NOT include Form 1040-V balance-due voucher
    assert.equal(pkg.signatureAndPaymentPacket.balanceDueVouchers.length, 0);
    // XSS neutralized
    assert.ok(!html.includes('<script>alert'));
    assert.ok(html.includes('&lt;script&gt;alert'));
    // Helper edge cases
    assert.equal(maskTin('12', true), '****');
    assert.equal(maskTin('219-65-4321', false), '219-65-4321');
    assert.equal(normalizeBareDomain('https://infinitesystems.org///'), 'infinitesystems.org');
    const maskedShort = maskBankAccount({ routingNumber: '12', accountNumber: '34', accountType: 'checking', transferType: 'direct-debit', amountCents: 100 });
    assert.equal(maskedShort.routingMasked, '*********');
    assert.equal(maskedShort.accountMasked, '********');
  });

  it('maintains exact integer-cent precision and rejects invalid numeric inputs', () => {
    const split = splitQuarterlyCents(10_001);
    assert.deepEqual(split, [2501, 2500, 2500, 2500]);
    assert.equal(split[0] + split[1] + split[2] + split[3], 10_001);
    assert.deepEqual(splitQuarterlyCents(0), [0, 0, 0, 0]);
    assert.equal(computeVarianceBps(0, 5000), null);
    assert.equal(computeVarianceBps(10_000, 12_500), 2500);
    assert.throws(() => splitQuarterlyCents(12.34));
    assert.throws(() =>
      buildClientDeliveryPackage({
        federal: computeForm1040(sampleOwed1040Input()),
        taxpayerName: 'Test',
        taxpayerTin: '123-45-6789',
        estimatedTaxQuarterCents: [100, 200],
      }),
    );
  });

  it('wires CLI commands (client-copy, accountant-copy, government-copy, delivery-package) for JSON and HTML', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stax-pkg-'));
    const inputPath = path.join(tmpDir, 'return.json');
    fs.writeFileSync(inputPath, JSON.stringify(sampleOwed1040Input()));

    const run = async (argv: string[]) => {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(argv, { stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
      return { code, stdout: out.join('\n'), stderr: err.join('\n') };
    };

    try {
      const cJson = await run(['client-copy', inputPath, '--state', 'LA']);
      assert.equal(cJson.code, 0);
      assert.equal(JSON.parse(cJson.stdout).copyType, 'client-copy');

      const aJson = await run(['accountant-copy', inputPath, '--state', 'LA']);
      assert.equal(aJson.code, 0);
      assert.equal(JSON.parse(aJson.stdout).copyType, 'accountant-preparer-copy');

      const gJson = await run(['government-copy', inputPath, '--state', 'LA']);
      assert.equal(gJson.code, 0);
      assert.equal(JSON.parse(gJson.stdout).copyType, 'government-copy');

      const dHtml = await run(['delivery-package', inputPath, '--type', 'client', '--state', 'LA', '--format', 'html']);
      assert.equal(dHtml.code, 0);
      assert.ok(dHtml.stdout.includes('<!doctype html>'));
      assert.ok(dHtml.stdout.includes('Print / Save PDF'));

      const badType = await run(['delivery-package', inputPath, '--type', 'bogus']);
      assert.equal(badType.code, 1);

      const badFormat = await run(['delivery-package', inputPath, '--type', 'client', '--format', 'pdf']);
      assert.equal(badFormat.code, 1);

      const missingFile = await run(['government-copy']);
      assert.equal(missingFile.code, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
