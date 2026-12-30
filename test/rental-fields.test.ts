/** Exercise the generated form bindings with synthetic in-memory controls and no desktop or network. */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { Script } from 'node:vm';
import { formatCentsAsDollars } from '../src/core/dollars-parse.ts';
import { emptyReturnWorkspace, saveRentalQuestions, upsertScheduleEProperty } from '../src/return-workspace/actions.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { renderIrsBusinessAndInvestmentHtml } from '../src/ui/irs-form-business-html.ts';
import { RENTAL_CLIENT } from '../src/ui/rental-client.ts';

class Input {
  id = '';
  value = '';
  disabled = false;
  checked = false;
  hidden = false;
  children: Input[] = [];
  inputs: Input[] = [];
  private text = '';
  get textContent() { return this.text; }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  onclick?: () => void;
  oninput?: () => void;
  onchange?: () => void;
  querySelectorAll() { return this.inputs; }
  cloneNode() {
    const clone = new Input();
    clone.inputs = ['label', 'direct', 'shared'].map(key => Object.assign(new Input(), { id: 'rw-e-19-' + key }));
    return clone;
  }
  appendChild(child: Input) { this.children.push(child); }
}

function editor() {
  const ids = [...renderIrsBusinessAndInvestmentHtml().matchAll(/id="(rw-e-[^"]+)"/g)].map(match => match[1]!);
  assert.equal(ids.length, new Set(ids).size);
  const controls = new Map(ids.map(id => [id, new Input()]));
  function lookup(id: string) {
    const extra = controls.get('rw-e-extra')!.children;
    return controls.get(id) ?? extra.flatMap(row => row.inputs).find(input => input.id === id);
  }
  const requests: unknown[] = [];
  const context = {
    document: { getElementById: lookup },
    gfMoney: formatCentsAsDollars,
    rwError: (id: string, message: string) => { lookup(id)!.textContent = message; },
    rwVal: (id: string) => lookup(id)?.value ?? '',
    rwPost: (_path: string, body: unknown) => {
      requests.push(body);
      return Promise.resolve({});
    },
    rwRefresh: () => undefined,
  };
  return {
    get: (id: string) => lookup('rw-e-' + id)!,
    requests,
    load: (ws: ReturnWorkspace, address = '') => {
      new Script(RENTAL_CLIENT + '\nrwRentalQuestions(ws); rwLoadProperty(ws, address);').runInNewContext({ ...context, ws, address });
    },
    paper: (): unknown => {
      const result: unknown = new Script(RENTAL_CLIENT + '\nrwRentalPaper();').runInNewContext(context);
      return JSON.parse(JSON.stringify(result)) as unknown;
    },
  };
}

const propertyAddress = '22 Test St';
const amounts = { propertyAddress, rents: '0', expenses: '', personalDays: '0', rentalDays: '210', passive: true };
const property = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2026), {
  ...amounts,
  rentalPaper: {
    year: 2026, reviewed: true, propertyType: '8', typeDescription: 'Studio', qjv: 'yes',
    address: { street: propertyAddress, unit: '4', city: 'Blue', state: 'ca', zip: '90001' },
    items: [
      { line: '13a', direct: '1.05' }, { line: '13b', shared: '4' }, { line: '16', shared: '0' },
      { line: '19', label: 'Other', direct: '1' }, { line: '19', label: '<svg>', shared: '5.05' },
    ],
  },
});
const ws = saveRentalQuestions(property, { required1099: 'yes', filed1099: 'no' });

it('preserves controls and labeled line 19 items, then clears the review on a changed source', () => {
  const { get, load, paper } = editor();
  load(ws, propertyAddress);
  assert.equal(get('rents').value, '0.00');
  assert.equal(get('exp').value, '');
  assert.equal(get('tax').value, '');
  assert.equal(get('personal').value, '0');
  assert.equal(get('qjv-note').hidden, false);
  assert.equal(get('type').value, '8');
  assert.equal(get('description').value, 'Studio');
  assert.equal(get('zip').value, '90001');
  assert.equal(get('16-shared').value, '0.00');
  assert.equal(get('row-13').hidden, true);
  assert.equal(get('13a-direct').value, '1.05');
  assert.equal(get('13b-shared').value, '4.00');
  assert.equal(get('19-1-label').value, '<svg>');
  assert.equal(get('split').checked, true);
  const revised = upsertScheduleEProperty(ws, { ...amounts, rentalPaper: paper() });
  assert.equal(JSON.stringify(revised.individual.scheduleEProperties), JSON.stringify(ws.individual.scheduleEProperties));
  get('days').oninput!();
  assert.equal(get('split').checked, false);
  get('split').checked = true;
  get('lines').oninput!();
  assert.equal(get('split').checked, false);
});

it('saves annual questions separately and removes an incompatible B when A changes', async () => {
  const { get, load, requests } = editor();
  load(ws);
  assert.equal(get('required').value, 'yes');
  assert.equal(get('filed').value, 'no');
  assert.equal(get('filed').disabled, false);
  get('required').value = 'no';
  get('required').onchange!();
  assert.equal(get('filed').value, '');
  assert.equal(get('filed').disabled, true);
  get('save-questions').onclick!();
  await Promise.resolve();
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{ action: 'rental-questions', required1099: 'no', filed1099: '' }]);
  assert.match(get('question-status').textContent, /Saved/);
  load(emptyReturnWorkspace('1040', 2025));
  assert.equal(get('required').value, '');
  assert.equal(get('question-status').textContent, '');
});

it('clears property evidence on a switch and reopens only the applicable interest edition', () => {
  const { get, load, paper } = editor();
  const prior = upsertScheduleEProperty(emptyReturnWorkspace('1040', 2025), {
    ...amounts, rentalPaper: { year: 2025, items: [{ line: '13', shared: '4.12' }] },
  });
  load(ws, propertyAddress);
  load(prior, propertyAddress);
  assert.equal(get('address').hidden, true);
  assert.equal(get('row-13').hidden, false);
  assert.equal(get('13-shared').value, '4.12');
  assert.equal(get('row-13a').hidden, true);
  assert.equal(get('extra').children.length, 0);
  assert.equal(get('split').checked, false);
  for (const key of ['type', 'description', 'zip', '13a-direct', '13b-shared', '19-label', '16-shared', 'qjv']) {
    assert.equal(get(key).value, '');
  }
  assert.doesNotMatch(JSON.stringify(paper()), /13a|13b|Studio|svg/);
  load(ws);
  assert.equal(get('days').value, '');
  assert.equal(get('rents').value, '');
  assert.equal(get('address').hidden, false);
});
