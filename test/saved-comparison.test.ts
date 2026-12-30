/** Client-scoped year and source checks use synthetic amounts. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Script } from 'node:vm';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { addOwner } from '../src/return-workspace/more-edits.ts';
import { savedYearWorkstation } from '../src/return-workspace/saved-comparison.ts';
import { changeReturnYear } from '../src/return-workspace/store.ts';
import { wageStatement } from '../src/return-workspace/wage-edits.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'year-lines-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function annual(taxYear: 2025 | 2026, grossReceiptsCents: number) {
  const base = emptyReturnWorkspace('1040', taxYear);
  const activity = { businessName: 'Example <test>', principalBusinessCode: '541430', grossReceiptsCents, operatingExpensesCents: 12000 };
  return { ...base, individual: { ...base.individual, scheduleC: [activity] } };
}

type Review = ReturnType<typeof savedYearWorkstation>;
function render(data: Review, expression: string): string {
  const esc = (value: string) => value.replaceAll('<', '&lt;');
  const script = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\ngfState.data = data;\n' + expression);
  return String(script.runInNewContext({ data, esc }));
}

describe('Saved year comparisons', () => {
  it('shows linked prior amounts and the moved QBI line without exposing prior identity or mixing totals', () => {
    const prior = annual(2025, 8500000);
    const next = changeReturnYear(dir, prior, annual(2026, 11500000));
    const data = savedYearWorkstation(dir, next);
    assert.ok(data.comparison);
    assert.equal(data.comparison['schC:1']?.amount, 8500000);
    assert.equal(data.comparison['1040:13b']?.line, '13a');
    assert.ok((data.comparison['1040:13b']?.amount ?? 0) > 0);
    assert.equal(data.comparison['1040:13a']?.amount, 0);
    assert.equal(data.comparison['sch2:6']?.line, '12');
    assert.equal(data.comparison['1040:26']?.amount, 0);
    const receipts = data.boxes.find(row => row.boxId === 'schC:1');
    assert.equal(receipts?.columns.pyCents, 8500000);
    assert.equal(receipts?.columns.finalCents, 11500000);
    const html = render(data, "gfComparisonHtml(data, 'schC')");
    assert.match(html, /2025.*2026.*\$85,000\.00.*\$115,000\.00/);
    assert.doesNotMatch(html, /Example/);
    const paper = render(data, "gfRenderWorkpaper(data.workpapers.find(w => w.formId === 'schC' && w.line === '1'))");
    assert.match(paper, /TOTAL.*\$85,000\.00/);
    assert.match(paper, /data-src="schC-0"/);
    assert.match(render(data, "gfRenderSource('schC-0')"), /Example &lt;test>.*\$115,000\.00/);
    const net = render(data, "gfRenderWorkpaper(data.workpapers.find(w => w.formId === 'schC' && w.line === '3'))");
    assert.match(net, /Calculation/);
    assert.doesNotMatch(net, /gf-src/);
  });

  it('keeps unavailable, invalid and blocked prior years distinct from zero while leaving the current form open', () => {
    const current = annual(2026, 300000);
    assert.match(savedYearWorkstation(dir, current).comparisonWarning, /No saved 2025/);
    const linked = changeReturnYear(dir, { ...annual(2025, 0), returnId: randomUUID() }, current);
    const zero = savedYearWorkstation(dir, linked);
    assert.ok(zero.comparison);
    assert.equal(zero.comparison['schC:1']?.amount, 0);
    const other = savedYearWorkstation(dir, { ...linked, returnId: randomUUID() });
    assert.match(other.comparisonWarning, /Cannot verify/);
    assert.equal(other.boxes.find(row => row.boxId === 'schC:1')?.columns.pyCents, null);
    const blocked = changeReturnYear(dir, { ...annual(2025, 0), openingReviewWarning: 'Review' }, current);
    assert.match(savedYearWorkstation(dir, blocked).comparisonWarning, /needs review/);
  });

  it('identifies a verified drop to zero without mistaking an unlinked or opening balance for a change', () => {
    const next = changeReturnYear(dir, annual(2025, 77100), annual(2026, 0));
    const data = savedYearWorkstation(dir, next);
    const html = render(data, "gfComparisonHtml(data, 'schC')");
    assert.match(html, /\$771\.00.*\$0\.00.*Dropped to zero/);
    assert.equal(render(data, "gfDroppedAmount({ formId: 'f1065L', pyFlags: ['drop_to_zero'] })"), 'false');
    assert.equal(render(data, "gfDroppedAmount({ unsupported: true, pyFlags: ['drop_to_zero'] })"), 'false');
    const noLink = savedYearWorkstation(dir, annual(2026, 0));
    assert.doesNotMatch(render(noLink, "gfComparisonHtml(data, 'schC')"), /Dropped to zero/);
  });

  it('never joins owner amounts by position when a new owner takes the same slot', () => {
    const a = addOwner(emptyReturnWorkspace('1120-S', 2025), { name: 'First', ownershipPercent: '100' });
    const b = addOwner(emptyReturnWorkspace('1120-S', 2026), { name: 'Second', ownershipPercent: '100' });
    const data = savedYearWorkstation(dir, changeReturnYear(dir, a, b));
    assert.equal(data.ownerLinked, false);
    assert.match(render(data, "gfComparisonHtml(data, 'f7203')"), /No unique prior-year match/);
    assert.equal(data.boxes.find(row => row.boxId === 'f1120s:1a')?.columns.pyCents, 0);
  });

  it('breaks out wages and withholding by employer, in dollars, and marks absent Medicare evidence', () => {
    const base = annual(2025, 100000);
    const w2s = [
      wageStatement({ employerName: 'First', wages: '1234.54', federalWithheld: '45.50' }),
      wageStatement({ employerName: 'Second', wages: '460.98', federalWithheld: '26', medicareWages: '470.98', medicareWithheld: '6.83' }),
    ];
    const data = savedYearWorkstation(dir, { ...base, individual: { ...base.individual, w2s } });
    const rows = (line: string) => data.workpapers.find(w => w.formId === '1040' && w.line === line)?.rows.map(r => r.columns.autoFlowCents);
    assert.deepEqual(rows('1a'), [123454, 46098]);
    assert.deepEqual(rows('25a'), [4550, 2600]);
    assert.match(render(data, "gfRenderSource('w2-0')"), /\$1,234\.54.*\$45\.50.*Not provided/);
    assert.match(render(data, "gfRenderSource('w2-1')"), /\$470\.98.*\$6\.83/);
  });
});
