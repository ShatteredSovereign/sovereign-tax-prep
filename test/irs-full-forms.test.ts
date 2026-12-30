import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { renderGovernmentFormPanelHtml } from '../src/ui/government-form-panel.ts';
import { renderWhatsNewBanner } from '../src/ui/whats-new-panel.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { parseActivityCsv } from '../src/activity/parse.ts';
import { summarizeActivityImport } from '../src/activity/import-summary.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('full IRS form grids', () => {
  it('renders official Schedule L, Form 7203, and navigator scope', () => {
    const html = renderIrsBusinessAndInvestmentHtml() + renderGovernmentFormPanelHtml();
    assert.ok(html.includes('Beginning of tax year'));
    assert.ok(html.includes('End of tax year'));
    assert.ok(html.includes('data-box="f1120sL:27"'));
    assert.ok(html.includes('data-box="f7203:15"'));
    assert.ok(html.includes('data-box="f7203:31"'));
    assert.equal(html.includes('data-box="f7203:10d"'), false);
    assert.ok(html.includes('data-returns="1120-S"'));
    assert.ok(html.includes('data-box="f1120s:22"'));
    assert.ok(html.includes('data-box="f1065:23"'));
  });

  it('marks unsupported official lines on a live 1120-S workstation', () => {
    const ws = emptyReturnWorkspace('1120-S', 2025);
    const built = buildLiveGovernmentFormWorkstation({
      ...ws,
      business: { ...ws.business, entityName: 'Sample S Corp', ein: '12-3456789', grossReceiptsCents: 100_00, depletionCents: 12_50 },
    });
    const line22 = built.boxes.find((box) => box.boxId === 'f1120s:22');
    const line15 = built.boxes.find((box) => box.boxId === 'f1120s:15');
    assert.equal(line22?.unsupported, false);
    assert.equal(line15?.columns.finalCents, 12_50);
    assert.equal(line22?.columns.finalCents, 87_50);
    assert.equal(built.boxes.find(box => box.boxId === 'f1120s:23a')?.unsupported, true);
    assert.equal(built.boxes.find(box => box.boxId === 'f7203:15')?.unsupported, true);
  });

  it('preserves What\'s New text and summarizes a CSV import', () => {
    const banner = renderWhatsNewBanner({ show: true, version: '0.2.1', text: 'invalid JSON notes stay visible' });
    assert.ok(banner.includes('data-cpa-preserve'));
    assert.ok(banner.includes('invalid JSON notes stay visible'));
    const parsed = parseActivityCsv({
      text: readFileSync(join(import.meta.dirname, '../fixtures/synthetic/broker-activity.csv'), 'utf8'),
      filename: 'broker-activity.csv',
      accountId: '*1001',
      ira: false,
    });
    const summary = summarizeActivityImport('broker-activity.csv', parsed);
    assert.ok(summary.importedCount > 0);
    assert.equal(summary.rejectedCount, 0);
  });
});
