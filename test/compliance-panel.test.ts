/** The actual panel script calls injected local handlers. There is no network or installed app in this fixture. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, it } from 'node:test';
import { Script } from 'node:vm';
import { reviewDate } from '../src/compliance/consent/consent-review.ts';
import { COMPLIANCE_CLIENT_SCRIPT } from '../src/ui/compliance-client.ts';
import { COMPLIANCE_PANEL_HTML } from '../src/ui/compliance-panel.ts';
import { complianceRoutes } from '../src/ui/compliance-routes.ts';

const dirs: string[] = [];
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

class Control {
  tagName = '';
  type = '';
  value = '';
  hidden = false;
  checked = false;
  textContent = '';
  dataset = { consentAction: '' };
  children: (string | Control)[] = [];
  events = new Map<string, () => void>();
  addEventListener(event: string, fn: () => void) { this.events.set(event, fn); }
  append(...items: (string | Control)[]) { this.children.push(...items); }
  replaceChildren() { this.children = []; }
  fire(event: string) {
    const callback = this.events.get(event);
    assert.ok(callback, event);
    callback();
  }
  set selectedIndex(index: number) {
    assert.equal(index, 0);
    this.value = '';
  }
}

function controls() {
  const elements = new Map<string, Control>();
  const buttons: Control[] = [];
  for (const match of COMPLIANCE_PANEL_HTML.matchAll(/<(\w+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const [, tag, attrs, id] = match;
    assert.ok(tag && attrs && id);
    assert.equal(elements.has(id), false);
    const item = new Control();
    item.tagName = tag.toUpperCase();
    item.type = /type="([^"]+)"/.exec(attrs)?.[1] ?? '';
    item.hidden = attrs.includes(' hidden');
    item.dataset.consentAction = /data-consent-action="([^"]+)"/.exec(attrs)?.[1] ?? '';
    if (item.dataset.consentAction) buttons.push(item);
    elements.set(id, item);
  }
  function get(id: string) {
    const item = elements.get(id);
    assert.ok(item, id);
    return item;
  }
  Object.assign(get('compliance-card'), { querySelectorAll: () => buttons });
  return { getElementById: get, createElement: () => new Control() };
}

function transport(dir: string, requests: string[]) {
  return async (path: string, init: { method: string; body: string }) => {
    requests.push(path);
    assert.match(path, /^\/api\/compliance\/(?:review|engagement|glba)$/);
    assert.equal(init.method, 'POST');
    let status = 0;
    let json: unknown;
    const routes = complianceRoutes({
      readBodyJson: () => Promise.resolve(JSON.parse(init.body) as Record<string, unknown>),
      sendJson: (_res, code, body) => { status = code; json = body; },
    });
    const route = routes.get('POST ' + path);
    assert.ok(route);
    const request = new IncomingMessage(new Socket());
    try { await route(request, new ServerResponse(request), dir); }
    catch (err) {
      status = 400;
      json = { error: (err as Error).message };
    } finally { request.destroy(); }
    return { status, ok: status === 200, json: () => Promise.resolve(json) };
  };
}

function screen() {
  const dir = mkdtempSync(join(tmpdir(), 'stax-consent-panel-'));
  dirs.push(dir);
  const requests: string[] = [];
  const document = controls();
  const field = (key: string) => document.getElementById(key === 'check' ? 'cmpGateBtn' : 'cmp-' + key);
  new Script(COMPLIANCE_CLIENT_SCRIPT).runInNewContext({ document, fetch: transport(dir, requests) });
  const fill = (values: Record<string, string | boolean>) => {
    for (const [key, value] of Object.entries(values)) {
      const control = field(key);
      if (typeof value === 'string') control.value = value;
      else control.checked = value;
      if (control.events.size) control.fire(control.events.has('change') ? 'change' : 'input');
    }
  };
  const click = async (key: string) => {
    field(key).fire('click');
    await new Promise(resolve => setImmediate(resolve));
    return field('out').textContent;
  };
  fill({ firm: 'firm1', client: 'A', year: '2025', category: 'form1040', provider: 'openai',
    firmName: 'Example Office', email: 'office@example.invalid', taxpayer: 'River Sample' });
  return { click, fill, field, requests };
}

it('shows a meaningful denial and a separate, unsigned preview before recording evidence', async () => {
  const { click, field, fill, requests } = screen();
  assert.match(await click('check'), /Blocked.*No matching signed/);
  assert.match(await click('disclose'), /Paper draft/);
  assert.match(field('document').textContent, /OpenAI, L\.L\.C\./);
  assert.equal(field('signer').value, '');
  assert.equal(field('affirmed').checked, false);
  fill({ signer: 'River Sample', signedDate: reviewDate(), affirmed: true });
  assert.match(await click('record'), /copy was provided/);
  fill({ copyProvided: true });
  assert.match(await click('record'), /Recorded evidence/);
  assert.equal(field('history').children.length, 1);
  assert.equal(field('signer').value, '');
  assert.equal(field('copyProvided').checked, false);
  assert.match(await click('check'), /covers the proposed disclosure/);
  fill({ provider: 'gemini' });
  assert.equal(field('out').textContent, '');
  assert.match(await click('check'), /Blocked.*recipient/);
  fill({ provider: 'ollama-local' });
  assert.match(await click('check'), /On-computer/);
  assert.equal(requests.length, 7);
  assert.ok(requests.every(path => path === '/api/compliance/review'));
});

it('clears another client’s document, evidence, history and late responses', async () => {
  const { click, field, fill } = screen();
  fill({ joint: true, spouse: 'Lake Sample' });
  await click('disclose');
  assert.equal(field('second').hidden, false);
  fill({ secondSigner: 'Lake Sample', affirmed: true });
  const late = click('disclose');
  fill({ client: 'B' });
  await late;
  for (const key of ['taxpayer', 'spouse', 'secondSigner', 'provider']) assert.equal(field(key).value, '');
  assert.equal(field('affirmed').checked, false);
  assert.equal(field('document').textContent, '');
  assert.equal(field('history').children.length, 0);
  assert.equal(field('out').textContent, '');
  assert.equal(field('preview').hidden, true);
  assert.match(await click('records'), /No records/);
});

it('keeps letters and privacy notices separate and honors the restricted notice case', async () => {
  const { click, field, fill, requests } = screen();
  fill({ cloudUse: 'no', sharing: 'yes', noticeType: 'initial' });
  assert.match(await click('glba'), /simplified notice is not permitted/);
  fill({ sharing: 'no' });
  assert.match(await click('glba'), /Separate draft/);
  assert.match(field('document').textContent, /Client Privacy Notice/);
  assert.equal(field('evidence').hidden, true);
  fill({ firmSigner: 'Sam Sample', firmTitle: 'CPA', engagementDate: '2026-01-01',
    dueDate: '2026-02-18', fees: 'Fixed', paymentTerms: 'On receipt', retention: '5', portal: 'Secure portal' });
  assert.match(await click('engagement'), /Separate draft/);
  assert.match(field('document').textContent, /Engagement to prepare 2025/);
  assert.doesNotMatch(field('document').textContent, /CONSENT TO DISCLOSE/);
  assert.equal(field('evidence').hidden, true);
  assert.match(await click('check'), /Blocked/);
  assert.deepEqual(requests, ['glba', 'glba', 'engagement', 'review'].map(action => '/api/compliance/' + action));
});
