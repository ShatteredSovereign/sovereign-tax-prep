/** Exercise the actual row controls without a browser, filesystem or network. */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { Script } from 'node:vm';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { buildGovernmentFormWorkstation } from '../src/workpapers/government-form.ts';
import { sampleWorkstation1040 } from '../src/workpapers/sample.ts';
import { applyPersistedWorkstationState } from '../src/workpapers/apply-state.ts';
import { editWorkpaper } from '../src/workpapers/review-edits.ts';
import type { PersistedGovernmentFormState } from '../src/workpapers/store.ts';

class Field {
  value = '';
  disabled = false;
  textContent = '';
  innerHTML = '';
  onclick = async () => {};
  onchange = () => {};
  replaceChildren() { this.innerHTML = ''; }
}

function editor() {
  const base = sampleWorkstation1040();
  const employer = base.w2s![0]!;
  const w2s = [
    { ...employer, employerName: 'North', wagesCents: 5_000_000, federalWithheldCents: 400_000 },
    { ...employer, employerName: 'South', wagesCents: 1_000_000, federalWithheldCents: 60_000 },
  ];
  const source = { ...buildGovernmentFormWorkstation({
    current: { ...base, w2s }, priorBoxes: {}, form1116Lines: [], oilGas: [], carryforwards: [],
    audit: [], adjustments: [], payerTemplates: [], showPyColumn: false,
  }), liveReturn: true };
  let state: PersistedGovernmentFormState = {
    archivedRowIds: [], deletedRowIds: [], rowOverrides: {}, adjustments: [], addedRows: [], audit: [], payerTemplates: [], showPyColumn: true,
  };
  let submits = 0;
  const fields = new Map<string, Field>([['gf-detail', new Field()], ['gf-detail-title', new Field()]]);
  const get = (id: string) => {
    const field = fields.get(id);
    assert.ok(field, 'Control missing from workpaper editor · ' + id);
    return field;
  };
  const document = {
    getElementById: (id: string) => fields.get(id), querySelectorAll: () => [],
  };
  function station() {
    return { ...applyPersistedWorkstationState(source, state), liveReturn: true };
  }
  const context = {
    data: station(), document, gfRequest: 1, gfPaint: () => {},
    esc: (s: string) => s.replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
  };
  const client = new Script(GOVERNMENT_FORM_CLIENT_SCRIPT +
    '\ngfState.data = data; gfOpenBox("1040:1a"); ({bind:gfOpenBox, action:function (post) { gfPost = post; }})')
    .runInNewContext(context) as { bind: (key: string) => void; action: (post: (url: string, body: Record<string, unknown>) => Promise<unknown>) => void };
  for (const [, id] of get('gf-detail').innerHTML.matchAll(/id="(gf-[a-z-]+)"/g)) fields.set(id!, new Field());
  client.bind('1040:1a');
  client.action((url, body) => {
    submits++;
    try {
      state = editWorkpaper(station(), state, body, url.endsWith('/override'));
      return Promise.resolve(station());
    } catch (error) {
      return Promise.resolve({ error: String(error) });
    }
  });
  function select(id: string) {
    get('gf-row-select').value = id;
    get('gf-row-select').onchange();
  }
  return { get, select, submits: () => submits, changeResponder: client.action };
}

it('uses the selected active row, prevents double saves, clears zero explicitly and protects a manual date', async () => {
  const { get, select, submits } = editor();
  const panel = get('gf-detail');
  assert.match(panel.innerHTML, /PROPOSED.*North.*South.*Return amount.*\$60,000\.00/);
  await get('gf-row-archive').onclick();
  assert.equal(submits(), 0);
  select('w2-1');
  assert.equal(get('gf-row-delete').disabled, false);
  get('gf-ovr-amt').value = '0';
  get('gf-ovr-reason').value = 'Check amounts';
  await Promise.all([get('gf-ovr-save').onclick(), get('gf-ovr-save').onclick()]);
  assert.equal(submits(), 1);
  assert.equal(get('gf-row-select').value, 'w2-1');
  assert.equal(get('gf-ovr-amt').value, '0.00');
  assert.match(panel.innerHTML, /South.*ovr-set.*\$0\.00.*TOTAL.*\$50,000\.00.*Return amount.*\$60,000\.00/);
  get('gf-ovr-reason').value = 'Reviewed source';
  await get('gf-ovr-clear').onclick();
  assert.equal(get('gf-ovr-amt').value, '');
  get('gf-row-label').value = 'Reclass <private>';
  get('gf-row-date').value = '2025-01-15';
  await get('gf-row-add').onclick();
  assert.match(get('gf-row-select').value, /^manual-/);
  assert.match(panel.innerHTML, /2025-01-15 · Reclass &lt;private>/);
  assert.equal(get('gf-row-delete').disabled, true);
  await get('gf-row-archive').onclick();
  assert.match(panel.innerHTML, /Reclass &lt;private> · archived/);
  assert.equal(get('gf-ovr-save').disabled, true);
});

it('displays invalid requests and unconfirmed server replies without signaling success', async () => {
  const { get, select, changeResponder } = editor();
  select('w2-1');
  await get('gf-ovr-save').onclick();
  assert.match(get('gf-row-status').textContent, /Enter the override amount/);
  changeResponder(() => Promise.resolve({}));
  await get('gf-row-delete').onclick();
  assert.match(get('gf-row-status').textContent, /Could not confirm/);
  assert.equal(get('gf-row-select').disabled, false);
});
