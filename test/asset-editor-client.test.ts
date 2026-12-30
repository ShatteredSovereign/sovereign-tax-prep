/** Bind the actual workstation script to a small in-memory register. No network, app state or desktop. */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { ASSET_CLIENT } from '../src/ui/asset-client.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { addAsset, addDisposition, emptyReturnWorkspace, upsertScheduleEProperty, workspaceReview } from '../src/return-workspace/actions.ts';
import { formatCentsAsDollars } from '../src/core/dollars-parse.ts';

class Field {
  value = '';
  checked = false;
  disabled = false;
  hidden = false;
  textContent = '';
  innerHTML = '';
  parentNode = { hidden: false };
  onchange = () => {};
  options: string[] = [];
  add(option: {value: string}) { this.options.push(option.value); }
  replaceChildren(option: {value: string}) { this.options = [option.value]; }
}

function editor(initial = emptyReturnWorkspace('1065', 2025)) {
  const fields = new Map(Array.from(renderIrsBusinessAndInvestmentHtml().matchAll(/id="(rw-[^"]+)"/g), match => [match[1], new Field()]));
  function get(id: string) {
    const field = fields.get(id);
    assert.ok(field, 'Missing field ' + id);
    return field;
  }
  const handlers = new Map<string, () => void>();
  let ws = initial;
  const context = {
    document: { getElementById: get, querySelectorAll: () => [] }, window: { confirm: () => true },
    Option: class { constructor(_label: string, value: string) { this.value = value; } value: string; },
    rwBind: (key: string, callback: () => void) => handlers.set(key, callback),
    rwVal: (id: string) => get(id).value, rwChecked: (id: string) => get(id).checked,
    rwError: (id: string, message: string) => { get(id).textContent = message; },
    gfMoney: formatCentsAsDollars, esc: String,
    rwFillDollars: (prefix: string, data: Record<string, number | undefined>) => {
      for (const [key, amount] of Object.entries(data)) {
        get('rw-' + prefix + key).value = amount == null ? '' : formatCentsAsDollars(amount);
      }
    },
    rwPost: (_url: string, data: { action: string; description?: unknown }) => {
      ws = data.action === 'asset' ? addAsset(ws, data) : addDisposition(ws, data);
      return Promise.resolve({ workspace: workspaceReview(ws, true) });
    },
    rwRefresh: () => render(workspaceReview(ws, true)),
  };
  const render = new Script(ASSET_CLIENT + '\nrwBindAssets(); rwAssetOptions;').runInNewContext(context) as (source: unknown) => void;
  render(workspaceReview(ws, true));
  async function click(key: string, twice = false) {
    const action = handlers.get(key);
    assert.ok(action);
    action();
    if (twice) action();
    await new Promise(resolve => setImmediate(resolve));
  }
  function select(id: string, value: string) {
    const field = get(id);
    assert.ok(field.options.includes(value));
    field.value = value;
    field.onchange();
  }
  return { get, select, click, render, workspace: () => ws };
}

it('requires an activity, preserves the selected rental for another asset and resets on a return change', async () => {
  const rental = {propertyAddress:'C', rents:'900', expenses:'50', passive:true};
  const initial = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2025), rental);
  const { get, select, click, workspace, render } = editor(initial);
  const property = get('rw-a-property');
  assert.equal(property.value, '');
  await click('rw-add-asset');
  assert.match(get('rw-a-error').textContent, /Choose Schedule C or the rental/);
  assert.equal(workspace().assets.length, 0);
  select('rw-a-property', 'E:C');
  get('rw-a-desc').value = 'Bookcase';
  get('rw-a-cost').value = '100';
  get('rw-a-acquired').value = get('rw-a-date').value = '2025-05-19';
  get('rw-a-life').value = '5';
  await click('rw-add-asset');
  assert.equal(workspace().assets[0]?.propertyId, 'C');
  assert.equal(workspace().assets[0]?.activity, 'schedule-e');
  assert.equal(property.value, 'E:C');
  assert.equal(get('rw-a-desc').value, '');
  assert.doesNotMatch(get('rw-asset-list').innerHTML, /asset-1/);
  select('rw-a-property', 'C');
  select('rw-a-edit', 'asset-1');
  assert.equal(property.value, 'E:C');
  render(workspaceReview({ ...initial, returnId: 'other' }, true));
  assert.equal(property.value, '');
});

it('reopens saved amounts, disables repeated clicks, corrects the same asset and removes it', async () => {
  const { get, select, click, workspace } = editor();
  get('rw-a-desc').value = 'Press';
  get('rw-a-date').value = '2025-04-10';
  get('rw-a-cost').value = '700';
  get('rw-a-life').value = '5';
  get('rw-a-bonus-out').checked = true;
  await click('rw-add-asset', true);
  assert.equal(workspace().assets.length, 1);
  assert.match(get('rw-asset-list').innerHTML, /Half-year.*Register deduction 140.00/);
  select('rw-a-edit', 'asset-1');
  assert.equal(get('rw-a-cost').value, '700.00');
  assert.equal(get('rw-a-bonus-out').checked, true);
  assert.equal(get('rw-a-acquired').value, '');
  get('rw-a-cost').value = '800';
  await click('rw-add-asset');
  assert.deepEqual(workspace().assets.map(a => a.costCents), [80000]);
  select('rw-a-edit', 'asset-1');
  await click('rw-remove-asset');
  assert.equal(workspace().assets.length, 0);
  assert.equal(get('rw-remove-asset').hidden, true);
});

it('keeps missing acquisition evidence visible until the original sale is corrected', async () => {
  const { get, select, click, workspace } = editor();
  assert.equal(get('rw-d-equipment').hidden, false);
  get('rw-d-desc').value = 'Trade';
  get('rw-d-date').value = '2025-06-01';
  get('rw-d-cost').value = '400';
  get('rw-d-accum').value = '400';
  get('rw-d-proc').value = '100';
  get('rw-d-unknown').checked = true;
  await click('rw-add-disp', true);
  assert.match(get('rw-d-list').innerHTML, /Provisional ordinary/);
  select('rw-d-edit', 'disp-1');
  assert.equal(get('rw-d-unknown').checked, true);
  assert.equal(get('rw-d-cost').value, '400.00');
  get('rw-d-unknown').checked = false;
  get('rw-d-acquired').value = '2023-04-01';
  await click('rw-add-disp');
  assert.deepEqual(workspace().dispositions.map(d => d.acquisitionDate), ['2023-04-01']);
  assert.doesNotMatch(get('rw-d-list').innerHTML, /Provisional ordinary/);
});
