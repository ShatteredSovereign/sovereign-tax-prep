import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { computeForm8959 } from '../src/federal/form-8959.ts';
import { addW2, emptyReturnWorkspace, upsertScheduleC, workspaceReview } from '../src/return-workspace/actions.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { getFederalTaxPack } from '../src/tax-packs/registry.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { renderIrsScheduleSheetsHtml } from '../src/ui/irs-form-html.ts';
import { alignedTaxPrior } from '../src/workpapers/additional-tax-lines.ts';

const wages = { employerName: 'Store', wages: '205000', federalWithheld: '100' };
const complete = { ...wages, medicareWages: '210000', medicareWithheld: '3135' };
const fresh = emptyReturnWorkspace('1040', 2025);

function amounts(ws: ReturnWorkspace) {
  const live = buildLiveGovernmentFormWorkstation(ws);
  return new Map(live.boxes.filter(box => !box.unsupported).map(box => [box.boxId, box.columns.finalCents]));
}

function mixed(year: 2024 | 2025 | 2026) {
  const base = upsertScheduleC(addW2(emptyReturnWorkspace('1040', year), complete), {
    businessName: 'Services', grossReceipts: '10000', returnsAndAllowances: '0', operatingExpenses: '0',
  });
  const forms1099Int = [{ payerName: 'Bank', taxableInterestCents: 100000, federalWithheldCents: 1000 }];
  return amounts({ ...base, individual: { ...base.individual, forms1099Int } });
}

describe('Additional Medicare Tax and Schedule 2', () => {
  for (const year of [2024, 2025, 2026] as const) {
    it('reconciles wages, Schedule SE and Additional Medicare withholding in ' + String(year), () => {
      const lines = mixed(year);
      const expected = {
        '1': 21000000, '4': 21000000, '5': 20000000, '6': 1000000, '7': 9000,
        '19': 313500, '20': 21000000, '21': 304500, '22': 9000, '24': 9000,
      };
      const changed = year === 2026
        ? { '9': 20000000, '12': 9000, '13': 923500, '14': 20000000, '15': 21000000, '16': 0, '17': 923500, '18': 8312 }
        : { '8': 923500, '9': 20000000, '10': 21000000, '11': 0, '12': 923500, '13': 8312, '15': 20000000, '18': 17312 };
      for (const [line, value] of Object.entries({ ...expected, ...changed })) {
        assert.equal(lines.get('f8959:' + line), value, 'Form 8959 line ' + line);
      }
      assert.equal(lines.get('1040:25a'), 10000);
      assert.equal(lines.get('1040:25b'), 1000);
      assert.equal(lines.get('1040:25c'), 9000);
      assert.equal(lines.get('1040:25d'), 20000);
      assert.equal(lines.get('1040:33'), 20000);
      assert.equal(lines.get('sch2:2'), lines.get('sch2:3'));
      assert.equal(lines.get('sch2:3'), lines.get('1040:17'));
      assert.equal(lines.get('sch2:4'), 26782);
      assert.equal(lines.get('sch2:11'), year === 2026 ? 8312 : 17312);
      assert.equal(lines.get(year === 2026 ? 'sch2:6' : 'sch2:12'), 3800);
      assert.equal(lines.has(year === 2026 ? 'sch2:12' : 'sch2:6'), false);
      assert.equal(lines.get('sch2:21'), 47894);
      assert.equal(lines.get('1040:23'), 47894);
      if (year !== 2026) return;
      assert.equal(lines.get('sch2:15'), 38894);
      for (const line of ['17b', '17d', '20']) assert.equal(lines.get('sch2:' + line), 9000);
    });
  }

  it('uses the filing threshold for liability independently of the employer withholding threshold', () => {
    const pack = getFederalTaxPack(2026);
    const entries = [{ medicareWagesCents: 21000000, medicareWithheldCents: 313500 }];
    const joint = computeForm8959(entries, 5000000, 'mfj', pack);
    assert.equal(joint.remaining, 4000000);
    assert.equal(joint.wageTax, 0);
    assert.equal(joint.seTax, 9000);
    assert.equal(joint.credit, 9000);
    const separate = computeForm8959(entries, -100, 'mfs', pack);
    assert.equal(separate.threshold, 12500000);
    assert.equal(separate.wageTax, 76500);
    assert.equal(separate.se, 0);
  });

  it('does not guess a Box 6 amount or grant credit for a provisional Box 5', () => {
    const provisional = amounts(addW2(fresh, { ...wages, medicareWithheld: '3135' }));
    assert.equal(provisional.get('f8959:7'), 4500);
    assert.equal(provisional.get('f8959:19'), 313500);
    assert.equal(provisional.has('f8959:24'), false);
    const missing = amounts(addW2(fresh, { ...complete, medicareWithheld: '' }));
    for (const key of ['f8959:19', 'f8959:22', 'f8959:24', '1040:25c']) assert.equal(missing.has(key), false, key);
    assert.equal(missing.get('1040:25d'), 10000);
    const reported = amounts(addW2(fresh, { ...complete, medicareWithheld: '0' }));
    assert.equal(reported.get('f8959:19'), 0);
    assert.equal(reported.get('1040:25c'), 0);
  });

  it('requires the complete set of W-2s and retains unchanged boxes on an edit', () => {
    const ws = addW2(fresh, complete);
    const revised = addW2(ws, { ...wages, editIndex: '0', wages: '200000' });
    assert.equal(amounts(revised).get('1040:25c'), 9000);
    const missing = addW2(revised, { ...wages, employerName: 'Second', medicareWages: '10000' });
    assert.equal(amounts(missing).has('1040:25c'), false);
    const cleared = addW2(ws, { ...complete, editIndex: '0', medicareWithheld: ' ' });
    assert.equal('medicareWithheldCents' in cleared.individual.w2s[0]!, false);
    assert.equal(amounts(cleared).has('1040:25c'), false);
    for (const raw of ['-1', '$', '-', '1.999', null]) {
      assert.throws(() => addW2(fresh, { ...complete, medicareWithheld: raw }));
      assert.throws(() => addW2(fresh, { ...complete, medicareWages: raw }));
    }
  });

  it('requires confirmation for an old editor copy of Box 1 while retaining an explicitly entered equal amount', () => {
    const old = { employerName: 'Store', employerEin: '', wagesCents: 20500000, federalWithheldCents: 10000,
      socialSecurityWagesCents: 20500000, medicareWagesCents: 20500000 };
    const legacy = { ...fresh, individual: { ...fresh.individual, w2s: [old] } };
    assert.equal(workspaceReview(legacy, true).individual.w2s[0]?.medicareWagesFromBox1, true);
    assert.equal('medicareWagesFromBox1' in old, false);
    const edit = { ...wages, editIndex: '0', medicareWithheld: '3017.50' };
    assert.equal(amounts(addW2(legacy, edit)).has('1040:25c'), false);
    const entered = addW2(fresh, { ...wages, medicareWages: '205000' });
    assert.equal(workspaceReview(entered, true).individual.w2s[0]?.medicareWagesFromBox1, false);
    assert.equal(amounts(addW2(entered, edit)).get('1040:25c'), 4500);
  });

  it('avoids comparisons to the wrong lines when the IRS moves a tax', () => {
    const prior = { 'sch2:12': 100, 'sch2:11': 200, 'f8959:13': 75, 'f8959:18': 200, 'f8959:12': 8300 };
    const aligned = alignedTaxPrior(prior, 2026);
    assert.equal(aligned['sch2:6'], 100);
    assert.equal(aligned['sch2:11'], 75);
    assert.equal(aligned['f8959:18'], 75);
    assert.equal(aligned['f8959:12'], undefined);
    assert.equal(aligned['f8959:17'], 8300);
    assert.equal(prior['f8959:18'], 200);
  });

  it('switches the form layout in both directions and binds only visible amounts', () => {
    const html = renderIrsScheduleSheetsHtml();
    const parts = [...html.matchAll(/<div data-tax-edition="combined">([\s\S]*?)<\/div><template>([\s\S]*?)<\/template>/g)]
      .filter(match => /data-box="(?:sch2|f8959):/.test(match[1]!));
    assert.equal(parts.length, 2);
    assert.match(parts[0]![1]!, /data-box="sch2:12"/);
    assert.match(parts[0]![2]!, /data-box="sch2:17b"/);
    assert.match(parts[1]![1]!, /data-box="f8959:8".*?data-box="f8959:24"/);
    assert.match(parts[1]![2]!, /Schedule 2, line 17b/);
    function node(content: string) {
      return { childNodes: [content], replaceChildren(...nodes: string[]) { this.childNodes = nodes; } };
    }
    const roots = parts.map(match => ({
      ...node(match[1]!), dataset: { taxEdition: 'combined' }, querySelectorAll: () => [],
      nextElementSibling: { content: node(match[2]!) },
    }));
    const script = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\ngfTaxLayout(year);');
    for (const year of [2026, 2026, 2025, 2024, 2026]) {
      script.runInNewContext({ document: { querySelectorAll: () => roots }, year });
      assert.equal(roots[0]!.childNodes[0], parts[0]![year === 2026 ? 2 : 1]);
      assert.equal(roots[1]!.childNodes[0], parts[1]![year === 2026 ? 2 : 1]);
    }
  });
});
