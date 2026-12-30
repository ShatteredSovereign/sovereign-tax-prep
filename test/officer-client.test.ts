/** Exercise the officer controls against synthetic nodes without a desktop or client files. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { saveOfficers } from '../src/return-workspace/business-fields.ts';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { formBelongsToReturn } from '../src/ui/government-form-load-client.ts';
import { renderGovernmentFormPanelHtml } from '../src/ui/government-form-panel.ts';
import { OFFICER_CLIENT } from '../src/ui/officer-client.ts';

class Node {
  readonly tag: string;
  constructor(tag: string) { this.tag = tag; }
  textContent = '';
  type = '';
  name = '';
  value = '';
  checked = false;
  style = {};
  children: Node[] = [];
  oninput?: (event: { target: Node }) => void;
  append(...children: Node[]) { this.children.push(...children); }
  appendChild(child: Node) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  addEventListener(type: string, fn: (event: { target: Node }) => void) {
    if (type === 'input') this.oninput = fn;
  }
  querySelectorAll(tag: string): Node[] {
    return this.children.flatMap(node => node.tag === tag ? [node] : node.querySelectorAll(tag));
  }
}

function officerEditor() {
  const nodes = new Map<string, Node>();
  function node(id: string): Node {
    const element = nodes.get(id) ?? new Node(id);
    nodes.set(id, element);
    return element;
  }
  const document = {
    createElement: (tag: string) => new Node(tag), getElementById: node, querySelector: () => node('sheet'),
    querySelectorAll: () => node('rw-officer-rows').querySelectorAll('fieldset'),
  };
  const actions = new Map<string, () => void>();
  const requests: Record<string, unknown>[] = [];
  const runtime = {
    document, gfMoney: (n?: number) => n === undefined ? '—' : '$' + (n / 100).toFixed(2),
    rwVal: (id: string) => node(id).value, rwChecked: (id: string) => node(id).checked,
    rwError: (id: string, message: string) => { node(id).textContent = message; },
    rwBind: (id: string, action: () => void) => { actions.set(id, action); },
    rwBusinessAction: (request: Record<string, unknown>) => {
      requests.push(JSON.parse(JSON.stringify(request)) as Record<string, unknown>);
    },
  };
  const paint = new Script(OFFICER_CLIENT + '\nrwBindOfficers(); rwPaintOfficers;')
    .runInNewContext(runtime) as (ws: ReturnWorkspace) => void;
  const find = (key: string) => node('rw-officer-rows').querySelectorAll('input').find(input => input.name === key);
  return { paint, node, find, actions, requests };
}

const start = emptyReturnWorkspace('1120-S', 2025);
const entity = { ...start, business: { ...start.business, entityName: 'Training', ein: '00-0000001' } };
const row = { name: '<Officer>', lastFour: '0055', time: '10.25', common: '100', preferred: '0', compensation: '91.11' };
const entered = saveOfficers(entity, { rows: [row], reviewed: true, elsewhere: '0', rentalReceipts: '0' });

describe('Officer workpaper binding', () => {
  it('advertises both the form and the editor only for S corporations', () => {
    const html = renderGovernmentFormPanelHtml();
    for (const form of ['f1125e', 'wp-officers']) {
      assert.ok(html.includes('data-form="' + form + '" data-returns="1120-S"'));
      assert.ok(html.includes('data-form-sheet="' + form + '"'));
      assert.equal(formBelongsToReturn(form, '1120-S'), true);
      assert.equal(formBelongsToReturn(form, '1065'), false);
      assert.equal(formBelongsToReturn(form, '1040'), false);
    }
    for (const line of ['2', '3', '4']) assert.ok(html.includes('data-box="f1125e:' + line + '"'));
  });

  it('shows masked identifiers and leaves no previous officer, allocation or review state on another return', () => {
    const { paint, node, find, actions, requests } = officerEditor();
    paint(entered);
    assert.match(node('rw-officer-entity').textContent, /Training.*\*\*-\*\*\*0001/);
    assert.equal(find('lastFour')?.type, 'password');
    const cells = node('rw-officer-grid').querySelectorAll('td').map(cell => cell.textContent);
    assert.deepEqual(cells, ['<Officer>', '***-**-0055', '10.25%', '100%', '0%', '$91.11']);
    assert.equal(node('rw-officer-elsewhere').value, '0.00');
    assert.equal(node('rw-officer-reviewed').checked, true);
    actions.get('rw-officer-save')?.();
    assert.equal(requests[0]?.action, 'officers');
    const saved = saveOfficers(entity, requests[0] ?? {});
    assert.deepEqual(saved.business.officers, entered.business.officers);
    paint(emptyReturnWorkspace('1040', 2026));
    assert.equal(node('rw-officer-grid').children.length, 0);
    assert.equal(find('name'), undefined);
    assert.equal(node('rw-officer-elsewhere').value, '');
    assert.equal(node('rw-officer-reviewed').checked, false);
  });

  it('blocks complete SSNs before posting, resets review on input and omits unused rows', () => {
    const { paint, node, find, actions, requests } = officerEditor();
    paint(entered);
    const input = find('lastFour');
    assert.ok(input);
    input.value = '000000000';
    node('sheet').oninput?.({ target: input });
    assert.equal(node('rw-officer-reviewed').checked, false);
    actions.get('rw-officer-save')?.();
    assert.equal(requests.length, 0);
    assert.match(node('rw-officer-error').textContent, /final four/);
    input.value = '';
    actions.get('rw-officer-add')?.();
    assert.equal(node('rw-officer-rows').children.length, 2);
    actions.get('rw-officer-save')?.();
    const saved = saveOfficers(entity, requests[0] ?? {});
    assert.equal(saved.business.officers?.rows.length, 1);
    assert.equal(saved.business.officers?.rows[0]?.lastFour, undefined);
    paint(emptyReturnWorkspace('1120-S', 2024));
    assert.match(node('rw-officer-rental-label').textContent, /2, 19 and 20a/);
    assert.equal(find('name')?.value, '');
    assert.equal(node('rw-officer-error').textContent, '');
  });
});
