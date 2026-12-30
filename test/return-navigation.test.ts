/** Desktop navigation must reach the active work instead of leaving the user at an old footer. */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { Script } from 'node:vm';
import { CLIENT_RETURN_CLIENT_SCRIPT } from '../src/ui/client-return-panel.ts';
import { FORM_NAV_CLIENT, defaultFormForReturn, formBelongsToReturn, formScope } from '../src/ui/form-navigation.ts';
import { renderGovernmentFormPanelHtml } from '../src/ui/government-form-panel.ts';
import { PALETTE_AND_TUTORIAL_JS, TABS_AND_FILTERS_JS } from '../src/ui/tab-navigation.ts';

class Control {
  attributes = new Map<string, string>();
  events: (() => void)[] = [];
  textContent = '';
  className = '';
  innerHTML = '';
  focusCount = 0;
  scroll = '';
  style = { display: '' };
  classes = new Set<string>();
  classList = { toggle: (k: string, on: boolean) => { if (on) this.classes.add(k); else this.classes.delete(k); } };
  setAttribute(k: string, v: string) { this.attributes.set(k, v); }
  getAttribute(k: string) { return this.attributes.get(k); }
  addEventListener(k: string, cb: () => void) { if (k === 'click') this.events.push(cb); }
  focus() { this.focusCount++; }
  scrollIntoView(o: {block: string}) { this.scroll = o.block; }
  click() { this.events.forEach(fn => fn()); }
}

function setup() {
  const ids = ['panel-govform', 'panel-clientreturn', 'cr-open-forms', 'cr-check-status', 'cr-tieout-table'];
  const controls = new Map(ids.map(id => [id, new Control()]));
  const tabs = ['govform', 'clientreturn'].map(id => {
    const tab = new Control();
    tab.setAttribute('data-tab', id);
    tab.textContent = id;
    return tab;
  });
  const doc = {
    body: new Control(), addEventListener() { /* no keyboard events */ },
    getElementById: (id: string) => controls.get(id),
    querySelector: (selector: string) => selector === '.tab[data-tab="govform"]' ? tabs[0] : null,
    querySelectorAll: (selector: string) => ['.tab', '.tab[data-tab]'].includes(selector) ? tabs : [],
  };
  const runtime = {
    document: doc, rwWalletHtml: () => '', esc: String,
    fetch: () => Promise.resolve({ json: () => ({}) }),
  };
  new Script([TABS_AND_FILTERS_JS, PALETTE_AND_TUTORIAL_JS, CLIENT_RETURN_CLIENT_SCRIPT].join('\n')).runInNewContext(runtime);
  const actions = runtime as unknown as {
    collectJumpItems(): {label: string; act(): void}[];
    renderTieOutTable(tieOut: unknown): void;
  };
  return { tabs, actions, body: doc.body, get: (id: string) => controls.get(id)! };
}

it('uses the same tab events, focus and top alignment from a footer and Quick Jump', () => {
  const { get, tabs, actions, body } = setup();
  let fresh = 0;
  tabs[0]!.addEventListener('click', () => { fresh++; });
  get('cr-open-forms').click();
  assert.equal(fresh, 1);
  assert.equal(get('panel-govform').scroll, 'start');
  assert.equal(get('panel-govform').focusCount, 1);
  assert.ok(get('panel-clientreturn').classes.has('hidden'));
  assert.ok(body.classes.has('govform-open'));
  actions.collectJumpItems().find(i => i.label === 'clientreturn')!.act();
  assert.equal(tabs[0]!.getAttribute('aria-selected'), 'false');
  assert.equal(get('panel-clientreturn').scroll, 'start');
  assert.equal(body.classes.has('govform-open'), false);
  actions.collectJumpItems().find(i => i.label === 'govform')!.act();
  assert.equal(fresh, 2);
});

it('reports only automatic matches and flags missing results and outstanding questions', () => {
  const { actions, get } = setup();
  const badge = get('cr-check-status');
  const balance = { applies: true, passed: true, differenceCents: 0 };
  actions.renderTieOutTable({ checks: [balance, { applies: false }] });
  assert.equal(badge.textContent, '1 automatic check matched');
  assert.equal(badge.className, 'pill');
  actions.renderTieOutTable({ checks: [balance, { applies: true, differenceCents: null }] });
  assert.equal(badge.textContent, '1 check needs review');
  assert.match(get('cr-tieout-table').innerHTML, /Needs review/);
  actions.renderTieOutTable({ checks: [], wallet: { questions: ['Missing evidence'] } });
  assert.equal(badge.textContent, 'Client questions pending');
  actions.renderTieOutTable({ checks: [] });
  assert.equal(badge.textContent, 'No automatic checks apply');
});

it('opens only workpapers the return supports, including the corporate workpaper fallback', () => {
  const panel = renderGovernmentFormPanelHtml();
  for (const form of ['1040', '1120-S', '1065', '1120']) {
    const opening = defaultFormForReturn(form);
    assert.equal(formBelongsToReturn(opening, form), true);
    assert.ok(panel.includes('data-form="' + opening + '" data-returns="' + formScope(opening) + '"'));
  }
  assert.equal(defaultFormForReturn('1120'), 'wp-biz');
  assert.equal(defaultFormForReturn('invalid'), 'wp-tieout');
  assert.equal(formBelongsToReturn('wp-w2', '1120'), false);
  assert.equal(formBelongsToReturn('wp-owner', '1040'), false);
  assert.equal(formBelongsToReturn('wp-biz', '1120'), true);
  assert.equal(formBelongsToReturn('constructor', '1040'), false);
  assert.throws(() => formScope('unknown'), /Unknown workstation form/);
});

it('indexes repeated reads once and never reuses old amounts across returns', () => {
  let reads = 0;
  const boxes = Array.from({length: 5000}, (_, n) => ({
    get boxId() { reads++; return 'schE:' + String(n); },
    formId: 'schE', reviewBadge: false, columns: {finalCents: n},
  }));
  const last = boxes.length - 1;
  const runtime = { gfState: { data: {boxes} } };
  new Script(FORM_NAV_CLIENT).runInNewContext(runtime);
  const client = runtime as unknown as { gfFindBox(id: string): unknown };
  for (let n = 0; n <= last; n++) assert.equal(client.gfFindBox('schE:' + String(n)), boxes[n]);
  assert.ok(reads <= 2 * boxes.length);
  runtime.gfState.data = { boxes: [] };
  assert.equal(client.gfFindBox('schE:' + String(last)), undefined);
});
