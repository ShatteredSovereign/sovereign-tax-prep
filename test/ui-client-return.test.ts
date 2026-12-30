import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { clientReturnRoutes } from '../src/ui/client-return-routes.ts';
import { renderWebUiHtml } from '../src/ui/html.ts';

async function invokeCompute(body: Record<string, unknown>, dataDir: string): Promise<Record<string, unknown>> {
  let captured: unknown = null;
  const routes = new Map(clientReturnRoutes({
    readBodyJson: () => Promise.resolve(body),
    sendJson: (_res, _status, payload) => { captured = payload; },
  }));
  const handler = routes.get('POST /api/client-return/compute')!;
  const req = new IncomingMessage(new Socket());
  await handler(req, new ServerResponse(req), dataDir);
  return captured as Record<string, unknown>;
}

describe('Client Return & Tax Packet UI workstation', () => {
  it('renders Client Return & Tax Packet tab in Web UI HTML', () => {
    const html = renderWebUiHtml();
    assert.ok(html.includes('data-tab="clientreturn"'));
    assert.ok(html.includes('id="cr-handoff-file"'));
    assert.ok(html.includes('id="cr-compute-btn"'));
  });

  it('computes 1120-S with Schedule L $0.00 balance proof, M-2, and Form 7203', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cr-'));
    try {
      const out = await invokeCompute({
        form: '1120-S',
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
          owners: [{
            name: 'Jordan Alvarez',
            tin: '123-45-6789',
            ownershipBps: 10_000,
            beginningStockBasisCents: 0,
            beginningDebtBasisCents: 0,
          }],
          scheduleM2: { beginningAaaCents: -3_860_000 },
          scheduleL: {
            beginning: {
              cashCents: 1_842_540,
              buildingsAndDepreciableAssetsCents: 8_400_000,
              accumulatedDepreciationCents: 4_281_120,
              otherAssetsCents: 450_000,
              accountsPayableCents: 850_160,
              loansFromOwnersCents: 2_000_000,
              mortgagesNotesBondsCents: 5_981_260,
              capitalStockCents: 100_000,
              additionalPaidInCapitalCents: 1_340_000,
              retainedEarningsCents: -3_860_000,
            },
            ending: {
              cashCents: 9_349_428,
              buildingsAndDepreciableAssetsCents: 9_400_000,
              accumulatedDepreciationCents: 3_326_480,
              otherAssetsCents: 559_775,
              accountsPayableCents: 640_970,
              loansFromOwnersCents: 2_000_000,
              mortgagesNotesBondsCents: 8_406_919,
              capitalStockCents: 100_000,
              additionalPaidInCapitalCents: 1_340_000,
              retainedEarningsCents: 3_494_834,
            },
          },
        },
      }, dir);
      const tieOut = out['tieOut'] as { form: string; balanceProof: { plugCents: number; balanced: boolean }; rows: { line: string; amountCents: number }[] };
      assert.equal(tieOut.form, '1120-S');
      assert.equal(tieOut.balanceProof.plugCents, 0);
      assert.equal(tieOut.balanceProof.balanced, true);
      const obi = tieOut.rows.find((r) => r.line === '21');
      assert.equal(obi?.amountCents, 9_366_164);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
