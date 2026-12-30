/** Synthetic script and linked-return checks. These do not exercise the installed workstation. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { Script } from 'node:vm';
import { emptyReturnWorkspace, saveIndividualK1, saveSupportAmounts } from '../src/return-workspace/actions.ts';
import { saveRentalQuestions, upsertScheduleEProperty } from '../src/return-workspace/edits.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { savedYearWorkstation } from '../src/return-workspace/saved-comparison.ts';
import { changeReturnYear } from '../src/return-workspace/store.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { escapeHtml } from '../src/ui/brand.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { GF_LOAD_JS } from '../src/ui/government-form-load-client.ts';
import { renderGovernmentFormPopoutHtml } from '../src/ui/government-form-pages.ts';
import { INDIVIDUAL_K1_CLIENT } from '../src/ui/individual-k1.ts';
import { renderIrsScheduleSheetsHtml } from '../src/ui/irs-form-html.ts';
import { renderStylesheet } from '../src/ui/styles.ts';

const base = emptyReturnWorkspace('1040', 2025);
const next = emptyReturnWorkspace('1040', 2026);
const issuer = {
  entryId: '', entityName: 'Mock <issuer>', entityType: '1065', entityEin: '123456789', businessActivity: 'active', rentalActivity: 'passive',
  ordinary: '45', rents: '', interest: '', exempt: '', dividends: '', qualified: '', exemptDividends: '',
  shortTerm: '', longTerm: '', se: '', qbi: '',
};
const home = {
  propertyAddress: 'Mock <property>', passive: false, rents: '90', expenses: '', depreciation: '0',
  rentalDays: '100', personalDays: '0', rentalPaper: {
    year: 2025, propertyType: '8', typeDescription: 'Test <land>', qjv: 'no', reviewed: true,
    items: [{ line: '13', direct: '15' }, { line: '19', direct: '2', label: 'Test <fee>' }],
  },
};
const revised = { ...home, propertyAddress: 'Updated', rentalPaper: {
  ...home.rentalPaper, year: 2026, address: { street: 'Test', city: 'City', state: 'NY', zip: '00000' },
  items: [{ line: '13a', direct: '7' }, { line: '13b', direct: '3' }],
} };

function frame() {
  const host = {
    innerHTML: '', replaceChildren() { this.innerHTML = ''; }, querySelectorAll: () => [],
  };
  const document = { getElementById: (id: string) => id === 'gf-schedule-e' ? host : undefined };
  const script = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\ngfState.data=data; gfScheduleE();');
  return (ws: ReturnWorkspace) => {
    const data = buildLiveGovernmentFormWorkstation(ws);
    script.runInNewContext({ document, data, esc: (value: string | number) => escapeHtml(String(value)) });
    const ids = Array.from(host.innerHTML.matchAll(/data-box="([^"]+)"/g), m => m[1]!);
    const boxes = new Set(data.boxes.map(b => b.boxId));
    assert.equal(new Set(ids).size, ids.length, 'A summary or continuation repeated a box.');
    for (const id of ids) assert.ok(boxes.has(id), 'Missing numeric source for ' + id);
    return host.innerHTML;
  };
}

it('renders every numbered part, masks issuer details and clears stale grids on return switches', () => {
  const show = frame();
  const entered = saveRentalQuestions(upsertScheduleEProperty(base, home), { required1099: 'yes', filed1099: 'no' });
  const legacy = show(saveIndividualK1(entered, issuer));
  assert.match(legacy, /Mock &lt;property&gt;/);
  assert.match(legacy, /Test &lt;fee&gt; · \$2.00/);
  assert.match(legacy, /Mock &lt;issuer&gt;.*••-•••6789/);
  assert.doesNotMatch(legacy, /12-?3456789|<issuer>|<property>|13a-P1|Page 3/);
  assert.ok(legacy.indexOf('schE:26') < legacy.indexOf('Page 2'));
  for (const label of ['1a · Property', '1b · Type', '2 · Personal', '27</b>', '38a</b>', '38b</b>', 'Part IV', 'Part V']) {
    assert.ok(legacy.includes(label), label);
  }
  for (let n = 3; n <= 22; n++) assert.ok(legacy.includes('data-box="schE:' + String(n) + '-P1"'));
  const current = show(upsertScheduleEProperty(next, revised));
  assert.match(current, /Street Test.*City City.*State NY/);
  assert.doesNotMatch(current, /property&gt;|6789|Test &lt;fee/);
  assert.match(current, /13a-P1.*13b-P1.*Page 2.*schE:24.*schE:39.*Page 3.*schE:40.*schE:43/);
  assert.equal(show(emptyReturnWorkspace('1065', 2025)), '');
  assert.match(renderIrsScheduleSheetsHtml(), /id="gf-schedule-e"/);
  assert.match(GF_LOAD_JS, /gfScheduleE\(\);\s+gfFillAmounts\(/);
  for (const css of [renderStylesheet(), renderGovernmentFormPopoutHtml('form')]) {
    assert.match(css, /se-scroll\{overflow-x:auto/);
    assert.ok(css.includes('.se-sheet .irs-line .irs-py{white-space:nowrap'));
  }
});

it('supports a fourth property, a fifth issuer and a third trust without duplicating totals or omitting pending records', () => {
  let ws = base;
  for (let i = 0; i < 4; i++) ws = upsertScheduleEProperty(ws, { ...home, propertyAddress: 'Property ' + String(i) });
  for (let i = 0; i < 8; i++) ws = saveIndividualK1(ws, {
    ...issuer, entityEin: '', entityName: 'Issuer ' + String(i), entityType: i < 5 ? '1120-S' : '1041', ordinary: '-1',
  });
  const html = frame()(ws);
  assert.match(html, /Continuation 1.*3-P4/);
  assert.match(html, /Required.*28i-K5.*29b-i/);
  assert.match(html, /33e-K8.*34b-e/);
  const held = saveSupportAmounts(saveIndividualK1(base, { ...issuer, rents: '20' }), { suspendedPal: '10' });
  assert.match(frame()(held), /released prior losses awaiting/);
});

function reversed(ws: ReturnWorkspace): ReturnWorkspace {
  return { ...ws, individual: { ...ws.individual,
    scheduleEProperties: [...ws.individual.scheduleEProperties].reverse(),
    scheduleK1s: [...(ws.individual.scheduleK1s ?? [])].reverse(),
  } };
}

it('aligns linked property and issuer identities after reordering, without matching by annual positions or exposing prior IDs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schedule-e-'));
  try {
    const a = upsertScheduleEProperty(upsertScheduleEProperty(base, home), { ...home, propertyAddress: 'Other', rents: '35' });
    const b = saveIndividualK1(a, issuer);
    const prior = saveIndividualK1(b, { ...issuer, entityEin: '234567890', ordinary: '55' });
    const rolled = { ...next, individual: { ...next.individual, scheduleEProperties: prior.individual.scheduleEProperties } };
    const updated = upsertScheduleEProperty(rolled, { ...revised, originalAddress: home.propertyAddress, rents: '0' });
    const first = saveIndividualK1(updated, { ...issuer, entityName: 'New name', ordinary: '19' });
    const current = saveIndividualK1(first, { ...issuer, entityEin: '234567890', ordinary: '22' });
    const saved = changeReturnYear(dir, prior, reversed(current));
    const data = savedYearWorkstation(dir, saved);
    assert.ok(data.comparison);
    assert.equal(data.comparison['schE:3-P2']?.amount, 9000);
    assert.equal(data.comparison['schE:3-P1']?.amount, 3500);
    assert.equal(data.comparison['schE:13-P2']?.amount, 1500);
    assert.equal(data.comparison['schE:13a-P2']?.amount, null);
    assert.equal(data.comparison['schE:13b-P2']?.amount, null);
    assert.equal(data.comparison['schE:28k-K2']?.amount, 4500);
    assert.equal(data.comparison['schE:28k-K1']?.amount, 5500);
    assert.doesNotMatch(JSON.stringify(data.comparison), /12-?3456789|23-?4567890/);
    const duplicated = saveIndividualK1(saved, { ...issuer, separateEntry: true });
    assert.equal(savedYearWorkstation(dir, duplicated).comparison?.['schE:28k-K2']?.amount, null);
    const unrelated = upsertScheduleEProperty(next, revised);
    const different = { ...saved, individual: unrelated.individual };
    assert.equal(savedYearWorkstation(dir, different).comparison?.['schE:3-P1']?.amount, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('retains deliberately entered K-1 zeroes on reopen without filling blank legacy fields', () => {
  const ordinary = { dataset: { k1Value: 'ordinaryBusinessIncomeCents', k1Key: 'ordinary' }, value: '' };
  const rents = { dataset: { k1Value: 'netRentalIncomeCents', k1Key: 'rents' }, value: '' };
  const document = { querySelectorAll: () => [ordinary, rents], getElementById: () => ({}) };
  const script = new Script(INDIVIDUAL_K1_CLIENT + '\nrwK1Fill(row);');
  const fill = (row: object) => script.runInNewContext({ row, document, rwError: () => undefined }) as unknown;
  const zero = { ordinaryBusinessIncomeCents: 0, netRentalIncomeCents: 0 };
  fill({ ...zero, ordinaryReported: true, rentalReported: true });
  assert.deepEqual([ordinary.value, rents.value], ['0.00', '0.00']);
  fill(zero);
  assert.deepEqual([ordinary.value, rents.value], ['', '']);
});
