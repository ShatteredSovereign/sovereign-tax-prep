/** Exercise the actual editor bindings against temporary-file routes through an in-memory adapter. */
import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { Script } from 'node:vm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { DEADLINE_CLIENT, renderDeadlinePanel } from '../src/ui/deadline-panel.ts';
import { deadlineRoutes } from '../src/ui/deadline-routes.ts';
import { buildWorkspaceSnapshot } from '../src/ui/workspace-store.ts';
import { loadDeadlineEngagements } from '../src/deadlines/store.ts';

type Input = Record<string, string | boolean>;
type Data = Record<string, unknown>;
type EventHandler = (event: { target: object }) => void;

function element() {
  return {
    innerHTML: '', textContent: '', hidden: false, className: '',
    setAttribute() {}, focus() {}, scrollIntoView() {}, replaceChildren() { this.innerHTML = ''; },
    querySelectorAll: () => [],
  };
}

function connection(dir: string) {
  const requests: Data[] = [];
  async function send(path: string, config: { method?: string; body?: string }) {
    assert.ok(['/api/deadlines/action', '/api/deadlines/board'].includes(path));
    const body = JSON.parse(config.body ?? '{}') as Data;
    requests.push(body);
    let result: unknown;
    const routes = new Map(deadlineRoutes({
      readBodyJson: () => Promise.resolve(body),
      sendJson: (_res, _status, data) => { result = data; },
    }));
    const route = routes.get((config.method ?? 'GET') + ' ' + path);
    assert.ok(route);
    const req = new IncomingMessage(new Socket());
    try {
      await route(req, new ServerResponse(req), dir);
      return { ok: true, json: () => Promise.resolve(result) };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error';
      return { ok: false, json: () => Promise.resolve({ error: message }) };
    } finally {
      req.socket.destroy();
    }
  }
  return { requests, send };
}

function fixture(context: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'deadline-editor-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const listeners = new Map<string, EventHandler>();
  const nodes = new Map<string, ReturnType<typeof element>>();
  const selector = { value: '', selectedIndex: 0, dataset: { filter: 'partner' }, hasAttribute: () => true };
  const row = { hidden: false, dataset: { partner: 'A', reviewer: 'B', preparer: 'C' } };
  const board = {
    ...element(),
    addEventListener: (name: string, fn: EventHandler) => listeners.set(name, fn),
    querySelectorAll: (css: string) => {
      if (css === '[data-filter]') return [selector];
      if (css === '[data-risk]') return [row];
      return [];
    },
  };
  function get(key: string) {
    const el = nodes.get(key) ?? element();
    nodes.set(key, el);
    return el;
  }
  const { requests, send } = connection(dir);
  let proceed = false;
  const document = { getElementById: (key: string) => key === 'panel-deadlines' ? board : get(key) };
  new Script(DEADLINE_CLIENT).runInNewContext({ document, fetch: send, window: { confirm: () => proceed } });
  const active = () => loadDeadlineEngagements(dir)[0];
  function scope() {
    const html = get('dl-editor').innerHTML;
    const match = /data-engagement="([^"]+)" data-client-id="([^"]+)" data-return="([^"]+)" data-year="(\d+)" data-revision="(\d+)"/.exec(html);
    if (!match) return null;
    const [, engagement, clientId, type, year, revision] = match;
    return { dataset: { engagement, clientId, return: type, year, revision } };
  }
  function filter(value: string) {
    selector.value = value;
    listeners.get('change')?.({ target: selector });
    return row.hidden;
  }
  return { get, dir, requests, active, listeners, scope, filter, allow: () => { proceed = true; } };
}

function click(client: ReturnType<typeof fixture>, action: string, data: Input = {}, attributes: Input = {}) {
  const controls = Object.entries(data).map(([name, value]) =>
    ({ name, value, checked: value === true, type: typeof value === 'boolean' ? 'checkbox' : 'text' }));
  const entry = { dataset: { item: attributes['item'] }, querySelectorAll: () => controls };
  const button = {
    dataset: { dl: action, ...attributes },
    closest: (selector: string) => selector === '[data-engagement]' ? client.scope() : entry,
  };
  const target = { closest: () => button };
  client.listeners.get('click')?.({ target });
  return new Promise<void>(resolve => setImmediate(resolve));
}

const sample = { clientId: 'Client-1', clientName: 'Sample', taxYear: '2025', returnType: '1040', signingPartnerId: 'A' };

it('binds real form controls without example amounts, rejects a blocked review and reopens a saved draft', async t => {
  const client = fixture(t);
  const html = renderDeadlinePanel(buildWorkspaceSnapshot(client.dir));
  assert.match(html, /data-dl="new"/);
  assert.match(html, /No document checklists yet/);
  await click(client, 'new');
  const editor = client.get('dl-editor');
  assert.match(editor.innerHTML, /name="clientId"/);
  assert.match(editor.innerHTML, /name="taxYear".*value=""/);
  await click(client, 'create', { ...sample, requestedDocuments: 'First\r\nSecond\n' });
  assert.equal(client.get('dl-blockers').textContent, '2');
  assert.match(editor.innerHTML, /name="estimatedTaxLiabilityDollars"[^>]*value=""/);
  assert.doesNotMatch(editor.innerHTML, /name="includeLouisiana" checked/);
  assert.equal(client.active()?.checklist.length, 2);
  await click(client, 'stage', { stage: 'in_prep' });
  await click(client, 'stage', { stage: 'partner_review' });
  assert.match(client.get('dl-message').textContent, /Resolve 2 missing/);
  assert.equal(client.active()?.stage, 'in_prep');
  await click(client, 'status', { status: 'waived' }, { item: 'first-1' });
  await click(client, 'status', { status: 'received' }, { item: 'second-2' });
  await click(client, 'stage', { stage: 'partner_review' });
  assert.match(client.get('partner-review-queue').innerHTML, /Sample/);
  assert.equal(client.get('dl-blockers').textContent, '0');
  const amounts = { estimatedTaxLiabilityDollars: '321.76', paymentsToDateDollars: '100.31', includeLouisiana: false };
  await click(client, 'preview', amounts);
  assert.match(client.get('dl-preview').innerHTML, /221\.45/);
  assert.equal(client.active()?.extensionDraft, undefined);
  const count = client.requests.length;
  await Promise.all([click(client, 'save-draft', amounts), click(client, 'save-draft', amounts)]);
  assert.equal(client.requests.length, count + 1);
  assert.equal(client.active()?.extensionFiled, false);
  const id = client.active()?.engagementId;
  assert.ok(id);
  await click(client, 'close');
  await click(client, 'open', {}, { open: id, view: 'extension' });
  assert.match(editor.innerHTML, /Saved draft/);
  assert.match(editor.innerHTML, /value="321.76"/);
  await click(client, 'discard-draft', {}, { confirm: 'Discard?' });
  assert.ok(client.active()?.extensionDraft);
  client.allow();
  await click(client, 'discard-draft', {}, { confirm: 'Discard?' });
  assert.equal(client.active()?.extensionDraft, undefined);
});

it('filters by each team member and protects historical records against unconfirmed updates', async t => {
  const client = fixture(t);
  assert.equal(client.filter('nobody'), true);
  for (const value of ['A', 'B', 'C', '']) assert.equal(client.filter(value), false);
  await click(client, 'create', sample);
  await click(client, 'record-extension', { confirmed: false, filedOn: '2026-03-01' });
  assert.match(client.get('dl-message').textContent, /Confirm/);
  assert.equal(client.active()?.extensionFiled, false);
  assert.equal(client.requests.at(-1)?.['confirmed'], false);
});
