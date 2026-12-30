import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientReturnRoutes } from '../src/ui/client-return-routes.ts';
import { renderWebUiHtml } from '../src/ui/html.ts';

async function invokeRoute(routeKey: string, body: Record<string, unknown>, dataDir: string): Promise<Record<string, unknown>> {
  let captured: unknown = null;
  const routes = new Map(clientReturnRoutes({
    readBodyJson: () => Promise.resolve(body),
    sendJson: (_res, _status, payload) => { captured = payload; },
  }));
  const handler = routes.get(routeKey)!;
  const req = new IncomingMessage(new Socket());
  await handler(req, new ServerResponse(req), dataDir);
  return captured as Record<string, unknown>;
}

describe('Client Return & Tax Packet UI workstation', () => {
  it('renders Client Return & Tax Packet tab in Web UI HTML', () => {
    const html = renderWebUiHtml();
    assert.ok(html.includes('data-tab="clientreturn"'));
    assert.ok(html.includes('id="cr-handoff-file"'));
    assert.ok(html.includes('id="cr-start-btn"'));
    assert.equal(html.includes('id="cr-payload"'), false);
  });

  it('computes 1120-S with Schedule L $0.00 balance proof, M-2, Form 7203, and reloads via GET', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cr-1120s-'));
    try {
      const empty = await invokeRoute('GET /api/client-return', {}, dir);
      assert.equal(empty['loaded'], false);

      const out = await invokeRoute('POST /api/client-return/compute', {
        form: '1120S',
        input: {
          taxYear: 2025,
          entityName: 'Red River HVAC & Mechanical Inc.',
          ein: '88-3419072',
          grossReceiptsCents: 56_507_850,
          returnsAndAllowancesCents: 118_823,
          officerCompensationCents: 9_360_000,
          salariesAndWagesCents: 11_520_000,
          rentExpenseCents: 2_640_000,
          depreciationForm4562Cents: 2_277_680,
          otherDeductionsCents: 21_225_183,
          nondeductibleExpensesCents: 211_330,
          distributionsCents: 1_800_000,
          owners: [{ name: 'Jordan Alvarez', tin: '123-45-6789', ownershipBps: 10_000, beginningStockBasisCents: 0, beginningDebtBasisCents: 0 }],
          scheduleM2: { beginningAaaCents: -3_860_000 },
          scheduleL: {
            beginning: { cashCents: 1_842_540, buildingsAndDepreciableAssetsCents: 8_400_000, accumulatedDepreciationCents: 4_281_120, otherAssetsCents: 450_000, accountsPayableCents: 850_160, loansFromOwnersCents: 2_000_000, mortgagesNotesBondsCents: 5_981_260, capitalStockCents: 100_000, additionalPaidInCapitalCents: 1_340_000, retainedEarningsCents: -3_860_000 },
            ending: { cashCents: 9_349_428, buildingsAndDepreciableAssetsCents: 9_400_000, accumulatedDepreciationCents: 3_326_480, otherAssetsCents: 559_775, accountsPayableCents: 640_970, loansFromOwnersCents: 2_000_000, mortgagesNotesBondsCents: 8_406_919, capitalStockCents: 100_000, additionalPaidInCapitalCents: 1_340_000, retainedEarningsCents: 3_494_834 },
          },
        },
      }, dir);
      const tieOut = out['tieOut'] as { form: string; balanceProof: { plugCents: number; balanced: boolean }; rows: { line: string; amountCents: number }[] };
      assert.equal(tieOut.form, '1120-S');
      assert.equal(tieOut.balanceProof.plugCents, 0);
      assert.equal(tieOut.balanceProof.balanced, true);
      assert.equal(tieOut.rows.find((r) => r.line === '21')?.amountCents, 9_366_164);

      const reloaded = await invokeRoute('GET /api/client-return', {}, dir);
      assert.equal(reloaded['loaded'], true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shows earnings and profits remaining after a dividend', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cr-distribution-'));
    try {
      const data = await invokeRoute('POST /api/client-return/compute', {
        form: '1120S',
        input: {
          taxYear: 2025, entityName: 'Example', ein: '00-0000000', grossReceiptsCents: 0,
          owners: [{ name: 'Owner A', tin: '000-00-0000', ownershipBps: 10_000, beginningStockBasisCents: 10000 }],
          distributionsCents: 3000, scheduleM2: { beginningAaaCents: 0, accumulatedEarningsAndProfitsCents: 5000 },
        },
      }, dir);
      const tie = data['tieOut'] as { rows: { line: string; amountCents: number }[] };
      assert.equal(tie.rows.find((r) => r.line === 'DIV')?.amountCents, 3000);
      assert.equal(tie.rows.find((r) => r.line === 'AE&P')?.amountCents, 2000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('computes 1040 (Sch C/E/D/6781/8582), 1065 (Partner Basis), 1120, and rejects unsupported form', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cr-all-'));
    try {
      const f1040 = await invokeRoute('POST /api/client-return/compute', {
        form: '1040',
        input: {
          taxYear: 2025,
          filingStatus: 'single',
          filingMode: 'cpa',
          taxpayer: { firstName: 'Alex', lastName: 'Rivera', ssn: '123-45-6789', dob: '1990-01-01', streetAddress: '100 Main St', city: 'Seattle', state: 'WA', zip: '98101' },
          w2s: [{ employerName: 'Tech Co', employerEin: '12-3456789', wagesCents: 18_000_000, federalWithheldCents: 3_000_000, socialSecurityWagesCents: 17_610_000, medicareWagesCents: 18_000_000 }],
          scheduleC: [{ businessName: 'Print Co', principalBusinessCode: '323100', grossReceiptsCents: 5_000_000, operatingExpensesCents: 2_000_000 }],
          scheduleEProperties: [{ propertyAddress: '100 Duplex Way', rentsReceivedCents: 2_400_000, expensesCents: 4_500_000, passiveActivity: true, activeParticipation: true }],
          forms1099B: [{ description: 'AAPL', dateAcquired: '2025-01-02', dateSold: '2025-06-02', proceedsCents: 1_000_000, costBasisCents: 1_500_000, washSaleDisallowedCents: 100_000, term: 'short', basisReportedToIrs: true }],
          form6781: { section1256GainLossCents: 1_000_000 },
        },
      }, dir);
      assert.equal((f1040['tieOut'] as { form: string }).form, '1040');

      const f1065 = await invokeRoute('POST /api/client-return/compute', {
        form: '1065',
        input: {
          taxYear: 2025,
          entityName: 'Cascade Civil Partners LLC',
          ein: '91-1234567',
          grossReceiptsCents: 20_000_000,
          otherDeductionsCents: 12_000_000,
          owners: [
            { name: 'Partner A', tin: '111-11-1111', ownershipBps: 5_000, beginningOutsideBasisCents: 5_000_000, recourseLiabilitiesShareCents: 1_000_000 },
            { name: 'Partner B', tin: '222-22-2222', ownershipBps: 5_000, beginningOutsideBasisCents: 5_000_000, recourseLiabilitiesShareCents: 1_000_000 },
          ],
        },
      }, dir);
      assert.equal((f1065['tieOut'] as { form: string }).form, '1065');

      const f1120 = await invokeRoute('POST /api/client-return/compute', {
        form: '1120',
        input: { taxYear: 2025, entityName: 'Acme Corp', ein: '91-9999999', grossReceiptsCents: 10_000_000, otherDeductionsCents: 6_000_000 },
      }, dir);
      assert.equal((f1120['tieOut'] as { form: string }).form, '1120');

      await assert.rejects(() => invokeRoute('POST /api/client-return/compute', { form: '9999', input: {} }, dir));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses fetch via crApiPost with no undefined apiPost reference in browser script', () => {
    const html = renderWebUiHtml();
    assert.ok(html.includes('function crApiPost(url, body)'), 'crApiPost helper must be present');
    assert.ok(html.includes("crApiPost('/api/return-workspace/start'"), 'start uses crApiPost');
    assert.ok(html.includes("crApiPost('/api/return-workspace/import-handoff'"), 'handoff uses crApiPost');
    assert.ok(!/\bapiPost\s*\(/.test(html), 'must not reference undefined apiPost()');
  });
});
