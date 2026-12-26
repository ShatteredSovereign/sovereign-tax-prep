import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  addCellReviewNoteReply,
  approveOverride,
  buildBusinessWorksheets,
  buildForm1040Worksheets,
  buildOverrideSupportPackage,
  buildReviewSummary,
  computeForm1040,
  createCellReviewNote,
  createGovernedOverride,
  detectCircularDependencies,
  dollars,
  exportWorksheetsToXlsx,
  formatOverrideReportCsv,
  readSafeBytesOrNull,
  readXlsxArchiveEntries,
  redactPiiForSupport,
  revertOverride,
  runCli,
  startLocalUiServer,
  toggleReviewTickmark,
  updateCellReviewNoteStatus,
  writeJsonAtomic,
  type Form1040Input,
} from '../src/index.ts';

function sample1040Input(): Form1040Input {
  return {
    taxYear: 2025,
    filingStatus: 'single',
    filingMode: 'cpa',
    taxpayer: {
      firstName: 'Jordan',
      lastName: 'Vance',
      ssn: '123-45-6789',
      dob: '1988-05-14',
      streetAddress: '400 Ryan St',
      city: 'Lake Charles',
      state: 'LA',
      zip: '70601',
    },
    w2s: [
      {
        employerName: 'Calcasieu Engineering LLC',
        employerEin: '72-1234567',
        wagesCents: dollars(85_000),
        federalWithheldCents: dollars(14_000),
        socialSecurityWagesCents: dollars(85_000),
        medicareWagesCents: dollars(85_000),
      },
    ],
    forms1099Int: [{ payerName: 'First Federal Bank', taxableInterestCents: dollars(1_200) }],
    forms1099Div: [{ payerName: 'Vanguard', ordinaryDividendsCents: dollars(2_000), qualifiedDividendsCents: dollars(1_500) }],
    forms1099B: [
      {
        description: 'ETF Sale',
        dateAcquired: '2022-01-10',
        dateSold: '2025-08-15',
        proceedsCents: dollars(10_000),
        costBasisCents: dollars(7_500),
        term: 'long',
        basisReportedToIrs: true,
      },
    ],
    scheduleC: [
      {
        businessName: 'Vance Advisory',
        principalBusinessCode: '541211',
        grossReceiptsCents: dollars(40_000),
        operatingExpensesCents: dollars(10_000),
      },
    ],
    fixedAssets: [
      {
        assetDescription: 'Workstation Server',
        section179Cents: dollars(2_000),
        bonusDepreciationCents: dollars(1_000),
        macrsDepreciationCents: dollars(500),
        activity: 'schedule-c',
      },
    ],
    scheduleEProperties: [
      { propertyAddress: '120 Oak Ave', rentsReceivedCents: dollars(12_000), expensesCents: dollars(9_000) },
    ],
    scheduleA: {
      medicalExpensesCents: dollars(5_000),
      stateAndLocalTaxesCents: dollars(12_000),
      mortgageInterestCents: dollars(9_000),
      charitableContributionsCents: dollars(3_000),
    },
  };
}

describe('Glass-Box Tax Calculation Worksheets & Governed Overrides', () => {
  it('computes deterministic Form 1040 + Schedules + LA State worksheets with downstream flow metadata', () => {
    const input = sample1040Input();
    const base = computeForm1040(input);
    const bundle = buildForm1040Worksheets(input, { stateCode: 'LA', stateWithheldCents: dollars(3_000) });

    assert.equal(bundle.returnType, '1040');
    assert.ok(bundle.worksheets.length >= 16);
    assert.equal(bundle.worksheetMap.get('1040:L1z')?.finalReturnTotalCents, base.wagesCents);
    assert.equal(bundle.worksheetMap.get('Form4562:L22')?.finalReturnTotalCents, dollars(3_500));
    assert.equal(bundle.worksheetMap.get('SchedC:L31')?.finalReturnTotalCents, dollars(26_500));
    assert.equal(bundle.worksheetMap.get('1040:L9')?.finalReturnTotalCents, base.totalIncomeCents);
    assert.equal(bundle.worksheetMap.get('1040:L11')?.finalReturnTotalCents, base.agiCents);
    assert.equal(bundle.worksheetMap.get('1040:L15')?.finalReturnTotalCents, base.taxableIncomeCents);
    assert.equal(bundle.worksheetMap.get('1040:L24')?.finalReturnTotalCents, base.totalTaxCents);
    assert.ok((bundle.worksheetMap.get('1040:L11')?.flowsTo ?? []).length >= 3);
    assert.ok(bundle.worksheetMap.has('State:LA:TaxableIncome'));
    assert.ok(bundle.worksheetMap.has('State:LA:Tax'));
    assert.ok(bundle.worksheetMap.has('State:LA:Balance'));
  });

  it('cascades governed overrides deterministically downstream and restores exact totals on partner revert', () => {
    const input = sample1040Input();
    const baseline = buildForm1040Worksheets(input, { stateCode: 'LA', stateWithheldCents: dollars(3_000) });
    const ws4562 = baseline.worksheetMap.get('Form4562:L22')!;

    // Staff accountant enters override -> automatically pending_partner_review
    const staffOvr = createGovernedOverride(ws4562, {
      worksheetId: 'Form4562:L22',
      valueCents: dollars(13_500),
      reason: 'Additional IRC §179 election on qualifying equipment placed in service 2025-11',
      preparer: 'Alex Staff',
      preparerRole: 'staff',
      workstation: 'WKSTN-04',
      timestamp: '2026-03-10T15:00:00Z',
    });
    assert.equal(staffOvr.reviewStatus, 'pending_partner_review');
    assert.equal(staffOvr.deltaCents, dollars(10_000));

    const overridden = buildForm1040Worksheets(input, {
      overrides: [staffOvr],
      stateCode: 'LA',
      stateWithheldCents: dollars(3_000),
    });

    // +$10,000 depreciation reduces Schedule C by $10,000 -> reduces Total Income & AGI by $10,000 -> lowers Federal & LA tax!
    assert.equal(overridden.worksheetMap.get('SchedC:L31')!.finalReturnTotalCents, baseline.worksheetMap.get('SchedC:L31')!.finalReturnTotalCents - dollars(10_000));
    assert.equal(overridden.worksheetMap.get('1040:L9')!.finalReturnTotalCents, baseline.worksheetMap.get('1040:L9')!.finalReturnTotalCents - dollars(10_000));
    assert.equal(overridden.worksheetMap.get('1040:L11')!.finalReturnTotalCents, baseline.worksheetMap.get('1040:L11')!.finalReturnTotalCents - dollars(10_000));
    assert.ok(overridden.worksheetMap.get('1040:L24')!.finalReturnTotalCents < baseline.worksheetMap.get('1040:L24')!.finalReturnTotalCents);
    assert.ok(overridden.worksheetMap.get('State:LA:Tax')!.finalReturnTotalCents < baseline.worksheetMap.get('State:LA:Tax')!.finalReturnTotalCents);

    // Pre-file diagnostic blocks filing while staff override is pending partner review
    assert.equal(overridden.overrideReport.pendingPartnerReviewCount, 1);
    assert.equal(overridden.preFileDiagnostics.length, 1);
    assert.equal(overridden.preFileDiagnostics[0]?.code, 'OVERRIDE_PENDING_PARTNER_REVIEW');

    // Staff cannot approve or revert their own override
    assert.throws(() => approveOverride(staffOvr, 'Alex Staff', 'staff'), /partner or owner/i);
    assert.throws(() => revertOverride(staffOvr, 'Alex Staff', 'senior'), /partner or owner/i);

    // Partner approves -> clears pre-file block while preserving override cascade
    const approved = approveOverride(staffOvr, 'Tyler Tolbert', 'partner', '2026-03-10T16:00:00Z');
    const afterApprove = buildForm1040Worksheets(input, { overrides: [approved], stateCode: 'LA', stateWithheldCents: dollars(3_000) });
    assert.equal(afterApprove.overrideReport.approvedCount, 1);
    assert.equal(afterApprove.overrideReport.pendingPartnerReviewCount, 0);
    assert.equal(afterApprove.preFileDiagnostics.length, 0);

    // Partner reverts -> restores EXACT original computed totals across every line while keeping audit history!
    const reverted = revertOverride(approved, 'Tyler Tolbert', 'partner', '2026-03-10T17:00:00Z');
    const afterRevert = buildForm1040Worksheets(input, { overrides: [reverted], stateCode: 'LA', stateWithheldCents: dollars(3_000) });
    assert.equal(afterRevert.overrideReport.activeOverrides, 0);
    assert.equal(afterRevert.overrideReport.revertedCount, 1);
    assert.equal(afterRevert.worksheetMap.get('1040:L11')!.finalReturnTotalCents, baseline.worksheetMap.get('1040:L11')!.finalReturnTotalCents);
    assert.equal(afterRevert.worksheetMap.get('1040:L24')!.finalReturnTotalCents, baseline.worksheetMap.get('1040:L24')!.finalReturnTotalCents);
    assert.equal(afterRevert.worksheetMap.get('State:LA:Tax')!.finalReturnTotalCents, baseline.worksheetMap.get('State:LA:Tax')!.finalReturnTotalCents);
  });

  it('rejects blank override reasons, invalid roles, and circular worksheet dependencies', () => {
    const bundle = buildForm1040Worksheets(sample1040Input());
    const ws = bundle.worksheetMap.get('1040:L1z')!;

    assert.throws(
      () => createGovernedOverride(ws, { worksheetId: '1040:L1z', valueCents: dollars(90_000), reason: `   ${String.fromCharCode(0x200b)}  `, preparer: 'Staff', preparerRole: 'staff' }),
      /requires a non-empty reason/i,
    );
    assert.throws(
      () => createGovernedOverride(ws, { worksheetId: '1040:L1z', valueCents: dollars(90_000), reason: 'Valid', preparer: '  ', preparerRole: 'staff' }),
      /non-empty preparer/i,
    );
    assert.throws(
      () => createGovernedOverride(ws, { worksheetId: '1040:L1z', valueCents: Number.NaN, reason: 'Valid', preparer: 'Staff', preparerRole: 'staff' }),
      /finite safe integer/i,
    );
    assert.throws(
      () => detectCircularDependencies([
        { worksheetId: 'A', dependsOn: ['B'] },
        { worksheetId: 'B', dependsOn: ['C'] },
        { worksheetId: 'C', dependsOn: ['A'] },
      ]),
      /Circular worksheet dependency/i,
    );
  });

  it('builds Business Return worksheets (1120-S, 1065, 1120) with K-1 and corporate tax cascading', () => {
    const bizInput = {
      taxYear: 2025 as const,
      entityName: 'Bayou Tech Services Inc',
      ein: '72-7654321',
      grossReceiptsCents: dollars(500_000),
      costOfGoodsSoldCents: dollars(100_000),
      officerCompensationCents: dollars(120_000),
      rentExpenseCents: dollars(24_000),
      depreciationForm4562Cents: dollars(16_000),
      otherDeductionsCents: dollars(40_000),
      estimatedPaymentsCents: dollars(30_000),
      owners: [
        { name: 'Owner A', tin: '111-11-1111', ownershipBps: 6_000 },
        { name: 'Owner B', tin: '222-22-2222', ownershipBps: 4_000 },
      ],
    };
    const sCorp = buildBusinessWorksheets('1120-S', bizInput);
    assert.equal(sCorp.worksheetMap.get('1120-S:L21')!.finalReturnTotalCents, dollars(200_000));
    assert.equal(sCorp.worksheetMap.get('1120-S:K1')!.finalReturnTotalCents, dollars(200_000));

    const partnerOvr = createGovernedOverride(sCorp.worksheetMap.get('1120-S:L3')!, {
      worksheetId: '1120-S:L3',
      valueCents: dollars(450_000),
      reason: 'Audit adjustment to year-end revenue accrual',
      preparer: 'Tyler Tolbert',
      preparerRole: 'partner',
    });
    assert.equal(partnerOvr.reviewStatus, 'approved');
    const sCorpOvr = buildBusinessWorksheets('1120-S', bizInput, { overrides: [partnerOvr] });
    assert.equal(sCorpOvr.worksheetMap.get('1120-S:L21')!.finalReturnTotalCents, dollars(250_000));
    assert.equal(sCorpOvr.worksheetMap.get('1120-S:K1')!.finalReturnTotalCents, dollars(250_000));

    const pship = buildBusinessWorksheets('1065', bizInput);
    assert.equal(pship.worksheetMap.get('1065:L22')!.finalReturnTotalCents, dollars(200_000));

    const cCorp = buildBusinessWorksheets('1120', bizInput);
    assert.equal(cCorp.worksheetMap.get('1120:L31')!.finalReturnTotalCents, dollars(42_000));
    assert.equal(cCorp.worksheetMap.get('1120:L35')!.finalReturnTotalCents, dollars(12_000));
  });

  it('supports 3-tier review tickmarks with auto-stale invalidation and threaded cell review notes', () => {
    const input = sample1040Input();
    const baseBundle = buildForm1040Worksheets(input);
    const wsAgi = baseBundle.worksheetMap.get('1040:L11')!;

    let marks = toggleReviewTickmark([], { worksheetId: '1040:L11', tier: 'preparer', reviewer: 'Alex', signedValueSnapshotCents: wsAgi.finalReturnTotalCents });
    marks = toggleReviewTickmark(marks, { worksheetId: '1040:L11', tier: 'in_charge', reviewer: 'Sam', signedValueSnapshotCents: wsAgi.finalReturnTotalCents });
    marks = toggleReviewTickmark(marks, { worksheetId: '1040:L11', tier: 'partner', reviewer: 'Tyler', signedValueSnapshotCents: wsAgi.finalReturnTotalCents });
    assert.equal(marks.length, 3);

    // Toggle off preparer tickmark cleanly when value hasn't changed
    const toggledOff = toggleReviewTickmark(marks, { worksheetId: '1040:L11', tier: 'preparer', reviewer: 'Alex', signedValueSnapshotCents: wsAgi.finalReturnTotalCents });
    assert.equal(toggledOff.length, 2);

    // Now override AGI -> all 3 tickmarks MUST automatically become stale=true!
    const agiOvr = createGovernedOverride(wsAgi, {
      worksheetId: '1040:L11',
      valueCents: wsAgi.finalReturnTotalCents + dollars(500),
      reason: 'Late K-1 adjustment received after initial review',
      preparer: 'Alex',
      preparerRole: 'staff',
    });
    const changedBundle = buildForm1040Worksheets(input, { overrides: [agiOvr] });

    // Cell Review Note lifecycle: open -> reply -> addressed -> cleared (+ carryForwardNextYear)
    let note = createCellReviewNote({
      worksheetId: '1040:L11',
      cellRef: 'E7',
      formName: 'Form 1040',
      lineNumber: '11',
      author: 'Tyler Tolbert',
      authorRole: 'partner',
      text: 'Verify client Jordan Vance SSN 123-45-6789 K-1 basis before e-file',
      carryForwardNextYear: true,
    });
    note = addCellReviewNoteReply(note, { author: 'Alex', role: 'staff', text: 'Confirmed against 2024 workpaper' });
    assert.equal(note.replies.length, 1);

    const summaryOpen = buildReviewSummary(changedBundle.worksheets, marks, [note]);
    assert.equal(summaryOpen.staleTickmarksCount, 3);
    assert.equal(summaryOpen.openNotesCount, 1);
    assert.equal(summaryOpen.carryForwardNotesCount, 1);
    assert.ok(summaryOpen.preFileDiagnostics.some((d) => d.code === 'open_review_notes' && d.severity === 'error'));
    assert.ok(summaryOpen.preFileDiagnostics.some((d) => d.code === 'stale_signoffs' && d.severity === 'error'));

    const addressed = updateCellReviewNoteStatus(note, { status: 'addressed', actorName: 'Alex', actorRole: 'staff' });
    const cleared = updateCellReviewNoteStatus(addressed, { status: 'cleared', actorName: 'Tyler Tolbert', actorRole: 'partner' });
    const summaryCleared = buildReviewSummary(changedBundle.worksheets, marks, [cleared]);
    assert.equal(summaryCleared.openNotesCount, 0);
    assert.equal(summaryCleared.clearedNotesCount, 1);
    assert.ok(!summaryCleared.preFileDiagnostics.some((d) => d.code === 'open_review_notes'));

    // Zero-PII isolation: cell review notes containing SSN/client name NEVER leak into Support Package!
    const supportPkg = buildOverrideSupportPackage({
      bundle: changedBundle,
      extraSensitiveTokens: ['Jordan Vance', 'Jordan', 'Vance', '123-45-6789'],
    });
    assert.ok(!supportPkg.text.includes('123-45-6789'));
    assert.ok(!supportPkg.text.includes('Jordan'));
    assert.ok(!supportPkg.text.includes('Verify client'));
    assert.ok(supportPkg.mailtoUrl.startsWith('mailto:support@infinitesystems.org?'));
  });

  it('scrubs all PII patterns from Override Support Packages and neutralizes CSV/XLSX formula injection', () => {
    const hostileReason = '=CMD|"/C calc"!A0 Client Jordan Vance SSN 123-45-6789 EIN 72-1234567 email jordan@example.com phone (337) 555-0199 file /Users/jordan/taxes/2025.pdf and C:\\Users\\jordan\\k1.xlsx';
    const redacted = redactPiiForSupport(hostileReason, ['Jordan Vance', 'Jordan']);
    assert.ok(!redacted.includes('123-45-6789'));
    assert.ok(!redacted.includes('72-1234567'));
    assert.ok(!redacted.includes('jordan@example.com'));
    assert.ok(!redacted.includes('555-0199'));
    assert.ok(!redacted.includes('/Users/jordan'));
    assert.ok(!redacted.includes('C:\\Users\\jordan'));
    assert.ok(!redacted.includes('Jordan'));

    const input = sample1040Input();
    const base = buildForm1040Worksheets(input, { stateCode: 'LA' });
    const ovr = createGovernedOverride(base.worksheetMap.get('1040:L1z')!, {
      worksheetId: '1040:L1z',
      valueCents: dollars(88_000),
      reason: hostileReason,
      preparer: 'Secret Preparer',
      preparerRole: 'staff',
      workstation: 'SECRET-HOST-01',
    });
    const bundle = buildForm1040Worksheets(input, { overrides: [ovr], stateCode: 'LA' });

    // CSV neutralization (FM-016)
    const csv = formatOverrideReportCsv(bundle.overrideReport);
    assert.ok(csv.includes("'=CMD"));

    // Zero-PII support package
    const pkg = buildOverrideSupportPackage({
      bundle,
      worksheetId: '1040:L1z',
      extraSensitiveTokens: ['Jordan Vance', 'Jordan', 'Vance'],
    });
    assert.ok(!pkg.text.includes('123-45-6789'));
    assert.ok(!pkg.text.includes('72-1234567'));
    assert.ok(!pkg.text.includes('jordan@example.com'));
    assert.ok(!pkg.text.includes('Secret Preparer'));
    assert.ok(!pkg.text.includes('SECRET-HOST-01'));
    assert.ok(pkg.text.includes('App: sovereign-tax-prep'));

    // Live-formula .xlsx export verification
    const xlsxBytes = exportWorksheetsToXlsx(bundle);
    assert.ok(xlsxBytes.byteLength > 1000);
    const entries = readXlsxArchiveEntries(xlsxBytes);
    assert.ok(entries.has('[Content_Types].xml'));
    assert.ok(entries.has('xl/workbook.xml'));
    assert.ok(entries.has('xl/styles.xml'));
    assert.ok(entries.get('xl/workbook.xml')!.includes('Override Audit'));
    const auditXml = entries.get('xl/worksheets/sheet1.xml')!;
    assert.ok(auditXml.includes('<f>SUM(D5:D5)</f>'));
    assert.ok(auditXml.includes('<f>E5-D5</f>'));
    assert.ok(auditXml.includes('&apos;=CMD')); // FM-016 neutralized in text cell

    // Verify calculation sheets contain real Excel <f> formula nodes
    const allSheetXml = [...entries.entries()].filter(([k]) => k.startsWith('xl/worksheets/sheet')).map(([, v]) => v).join('\n');
    assert.ok(allSheetXml.includes('<f>IF(ISNUMBER('));
    assert.ok(allSheetXml.includes('<f>MAX(0,SUM('));
    assert.ok(allSheetXml.includes('<f>MIN(E7,E8)</f>'));
  });

  it('executes CLI worksheet, overrides, override-report, override-support-package, and export-worksheets commands', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ws-cli-'));
    try {
      const inputPath = join(dir, 'return.json');
      const overridesPath = join(dir, 'overrides.json');
      const csvPath = join(dir, 'override-report.csv');
      const xlsxPath = join(dir, 'worksheets.xlsx');
      const input = sample1040Input();
      writeJsonAtomic(inputPath, input);

      const base = buildForm1040Worksheets(input, { stateCode: 'LA' });
      const ovr = createGovernedOverride(base.worksheetMap.get('1040:L1z')!, {
        worksheetId: '1040:L1z',
        valueCents: dollars(87_000),
        reason: 'Corrected W-2c Box 1 for Jordan Vance SSN 123-45-6789',
        preparer: 'Alex',
        preparerRole: 'staff',
      });
      writeJsonAtomic(overridesPath, [ovr]);

      const run = async (argv: string[]): Promise<string> => {
        const out: string[] = [];
        const errs: string[] = []; const code = await runCli(argv, { stdout: (t) => out.push(t), stderr: (t) => errs.push(t) }); if (code !== 0) throw new Error('CLI failed: ' + errs.join(' '));
        assert.equal(code, 0);
        return out.join('\n');
      };

      const wsText = await run(['worksheet', inputPath, '1040', '1z', '--overrides', overridesPath]);
      assert.ok(wsText.includes('Form 1040 Line 1z'));
      assert.ok(wsText.includes('$87,000.00'));

      const ovrJson = await run(['overrides', inputPath, '--overrides', overridesPath, '--json']);
      assert.equal((JSON.parse(ovrJson) as { activeOverrides: number }).activeOverrides, 1);

      await run(['override-report', inputPath, '--overrides', overridesPath, '--format', 'csv', '--out', csvPath]);
      const csvBytes = readSafeBytesOrNull(csvPath);
      assert.ok(csvBytes && Buffer.from(csvBytes).toString('utf8').includes('pending_partner_review'));

      const supOut = await run(['override-support-package', inputPath, '--overrides', overridesPath]);
      assert.ok(supOut.includes('mailto:support@infinitesystems.org'));
      assert.ok(!supOut.includes('123-45-6789'));
      assert.ok(!supOut.includes('Jordan'));

      await run(['export-worksheets', inputPath, '--overrides', overridesPath, '--state', 'LA', '--out', xlsxPath]);
      const xlsxDisk = readSafeBytesOrNull(xlsxPath);
      assert.ok(xlsxDisk);
      const parsed = readXlsxArchiveEntries(xlsxDisk);
      assert.ok(parsed.get('xl/workbook.xml')!.includes('Override Audit'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves Glass-Box Worksheets, 3-gesture UI, role-gated tickmarks, cell notes, tooltips toggle, and .xlsx export over HTTP', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-ws-ui-'));
    const srv = await startLocalUiServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
    try {
      const html = await (await fetch(srv.url)).text();
      assert.ok(html.includes('panel-worksheets'));
      assert.ok(html.includes('ws-tooltips-toggle'));
      assert.ok(html.includes('ws-ctx-menu'));
      assert.ok(html.includes('ws-hover-tip'));
      assert.ok(html.includes('dblclick'));
      assert.ok(html.includes('contextmenu'));

      const post = async (path: string, body: Record<string, unknown>) =>
        fetch(`${srv.url}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });

      const compRes = await (await post('/api/worksheets/compute', { wagesDollars: 90_000, stateCode: 'LA' })).json() as {
        bundle: { worksheets: readonly { worksheetId: string }[] };
        showTooltips: boolean;
      };
      assert.ok(compRes.bundle.worksheets.length >= 16);
      assert.equal(compRes.showTooltips, true);

      // Toggle Hover Tooltips OFF and verify persistence
      const tipOff = await (await post('/api/worksheets/settings', { showTooltips: false })).json() as { showTooltips: boolean };
      assert.equal(tipOff.showTooltips, false);

      // Staff enters override -> pending_partner_review
      const ovrRes = await (await post('/api/worksheets/override', {
        wagesDollars: 90_000,
        worksheetId: '1040:L1z',
        valueDollars: 92_000,
        reason: 'W-2c bonus adjustment',
        preparer: 'Alex',
        preparerRole: 'staff',
      })).json() as { override: { overrideId: string; reviewStatus: string }; allPreFileDiagnostics: readonly { code: string }[] };
      assert.equal(ovrRes.override.reviewStatus, 'pending_partner_review');
      assert.ok(ovrRes.allPreFileDiagnostics.some((d) => d.code === 'OVERRIDE_PENDING_PARTNER_REVIEW'));

      // Role-gated tickmark: staff blocked from partner tickmark, partner succeeds
      const deniedTick = await post('/api/worksheets/tickmark', { worksheetId: '1040:L1z', tier: 'partner', role: 'staff', reviewer: 'Alex' });
      assert.equal(deniedTick.status, 400);
      const okTick = await (await post('/api/worksheets/tickmark', { worksheetId: '1040:L1z', tier: 'partner', role: 'partner', reviewer: 'Tyler' })).json() as { reviewSummary: { tickmarks: readonly { tier: string }[] } };
      assert.equal(okTick.reviewSummary.tickmarks.length, 1);

      // Cell note create -> reply -> clear
      const createdNote = await (await post('/api/worksheets/note', {
        action: 'create', worksheetId: '1040:L1z', author: 'Tyler', authorRole: 'partner', text: 'Check W-2c attachment', carryForwardNextYear: true,
      })).json() as { reviewSummary: { notes: readonly { noteId: string }[]; openNotesCount: number } };
      assert.equal(createdNote.reviewSummary.openNotesCount, 1);
      const noteId = createdNote.reviewSummary.notes[0]!.noteId;
      await post('/api/worksheets/note', { action: 'reply', noteId, author: 'Alex', role: 'staff', text: 'Attached in workpapers' });
      const clearedNote = await (await post('/api/worksheets/note', { action: 'status', noteId, status: 'cleared', actor: 'Tyler', actorRole: 'partner' })).json() as { reviewSummary: { clearedNotesCount: number } };
      assert.equal(clearedNote.reviewSummary.clearedNotesCount, 1);

      // Zero-PII support package & CSV Override Report & live-formula .xlsx export
      const supPkg = await (await post('/api/worksheets/support-package', { worksheetId: '1040:L1z' })).json() as { text: string; mailtoUrl: string };
      assert.ok(supPkg.mailtoUrl.startsWith('mailto:support@infinitesystems.org'));
      assert.ok(!supPkg.text.includes('Check W-2c attachment'));

      const csvRes = await post('/api/worksheets/override-report', { format: 'csv' });
      assert.equal(csvRes.status, 200);
      assert.ok((await csvRes.text()).includes('W-2c bonus adjustment'));

      const xlsxRes = await post('/api/worksheets/export-xlsx', { wagesDollars: 90_000, stateCode: 'LA' });
      assert.equal(xlsxRes.status, 200);
      const xlsxBuf = new Uint8Array(await xlsxRes.arrayBuffer());
      const xlsxEntries = readXlsxArchiveEntries(xlsxBuf);
      assert.ok(xlsxEntries.get('xl/workbook.xml')!.includes('Override Audit'));

      // Partner approves then reverts override
      const appRes = await (await post('/api/worksheets/override/review', {
        overrideId: ovrRes.override.overrideId, action: 'approve', reviewer: 'Tyler', reviewerRole: 'partner',
      })).json() as { override: { reviewStatus: string } };
      assert.equal(appRes.override.reviewStatus, 'approved');

      const revRes = await (await post('/api/worksheets/override/review', {
        overrideId: ovrRes.override.overrideId, action: 'revert', reviewer: 'Tyler', reviewerRole: 'partner',
      })).json() as { override: { reviewStatus: string } };
      assert.equal(revRes.override.reviewStatus, 'reverted');
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
