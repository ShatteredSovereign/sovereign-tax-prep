/** Independent cases for the changing individual tax forms. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { computeForm1040 } from '../src/federal/form1040.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { workspaceToForm1040Input } from '../src/return-workspace/map-input.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { build1040Boxes } from '../src/workpapers/government-form-1040-boxes.ts';
import { FORM_YEAR_CLIENT, renderIrsForm1040Html } from '../src/ui/irs-form-1040-html.ts';

const base = emptyReturnWorkspace('1040', 2025);
const business = { businessName: 'Design', principalBusinessCode: '541430', grossReceiptsCents: 500000, operatingExpensesCents: 0 };
const input = { ...workspaceToForm1040Input(base), scheduleC: [business] };

function sheet(year: 2024 | 2025 | 2026) {
  const individual = { ...base.individual, scheduleC: [{ ...business, grossReceiptsCents: 6200000 }] };
  return buildLiveGovernmentFormWorkstation({ ...base, taxYear: year, individual });
}

describe('Form 1040 year changes and tax sequencing', () => {
  it('keeps self-employment tax payable when a nonrefundable credit cannot be used', () => {
    const result = computeForm1040({ ...input, foreignTaxCreditCents: 50000 }, { allowIncompleteIdentity: true });
    assert.ok(result.selfEmploymentTaxCents > 0);
    assert.equal(result.regularAndLtcgTaxCents, 0);
    assert.equal(result.foreignTaxCreditCents, 0);
    assert.equal(result.totalTaxCents, result.selfEmploymentTaxCents);
  });

  it('shows AMT on 17 and 18 and excludes it from line 23', () => {
    const data = { ...input, form6251: { preferenceCents: 19000000 } };
    const result = computeForm1040(data, { allowIncompleteIdentity: true });
    assert.ok(result.amtCents > 0);
    const amounts = new Map(build1040Boxes(result, data, {}, []).map(b => [b.line, b.columns.finalCents]));
    assert.equal(amounts.get('17'), result.amtCents);
    assert.equal(amounts.get('18'), result.regularAndLtcgTaxCents + result.amtCents);
    assert.equal(amounts.get('23'), result.selfEmploymentTaxCents);
    assert.equal(amounts.get('24'), result.selfEmploymentTaxCents + result.amtCents);
  });

  it('moves QBI and additional deductions to the right lines and does not report unavailable inputs as zeros', () => {
    for (const year of [2025, 2026] as const) {
      const current = sheet(year);
      const lines = new Map(current.boxes.filter(b => b.formId === '1040').map(b => [b.line, b]));
      const qbi = lines.get(year === 2025 ? '13a' : '13b')!;
      assert.match(qbi.label, /Qualified business/);
      assert.ok(qbi.columns.finalCents > 0);
      assert.equal(lines.get(year === 2025 ? '13b' : '13a')?.columns.finalCents, 0);
      assert.equal(current.returnFace?.seniorCutoff, year - 64);
      assert.equal(lines.get('6b')?.unsupported, true);
      assert.equal(lines.has('12f'), year === 2026);
      if (year === 2026) {
        for (const id of ['12f', '24b', '32b']) assert.equal(lines.get(id)?.unsupported, true);
        assert.equal(lines.get('24c')?.estimate, true);
        assert.equal(lines.get('24c')?.columns.finalCents, lines.get('24')?.columns.finalCents);
        assert.equal(lines.get('32c')?.estimate, true);
        assert.equal(lines.get('32c')?.columns.finalCents, 0);
      }
    }
  });

  it('updates the same sheet on every year switch, including reverting to the prior year', () => {
    const html = renderIrsForm1040Html();
    const rows = [...html.matchAll(/data-box-row="1040:([^"]+)"><span class="ln">([^<]+)<\/span><span class="lbl">([^<]+)/g)].map(m => {
      const number = { textContent: m[2] };
      const label = { textContent: m[3] };
      return { line: m[1], number, label, style: { display: '' },
        getAttribute: () => '1040:' + m[1]!, querySelector: (s: string) => s === '.ln' ? number : label };
    });
    const find = (id: string) => rows.find(row => row.line === id)!;
    const note = { textContent: '' };
    const document = { getElementById: () => note, querySelectorAll: (s: string) => s.startsWith('[data-box-row') ? rows : [] };
    const runtime = new Script(FORM_YEAR_CLIENT + '\ngfApplyFormYear(data.returnFace, data.boxes);');
    for (const year of [2026, 2024, 2025] as const) {
      runtime.runInNewContext({ document, data: sheet(year) });
      assert.equal(find('24').number.textContent, year === 2026 ? '24a' : '24');
      assert.equal(find('24c').style.display, year === 2026 ? '' : 'none');
      assert.equal(find('13b').style.display, year === 2024 ? 'none' : '');
      assert.ok(find('36').label.textContent?.includes(String(year + 1)));
      assert.ok(note.textContent.includes({ 2026: '16,100', 2025: '15,750', 2024: '14,600' }[year]));
    }
  });
});
