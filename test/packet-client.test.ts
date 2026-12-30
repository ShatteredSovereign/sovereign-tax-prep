/** Exercise the shipped script over synthetic controls. No browser, server, client records or credentials. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { Script } from 'node:vm';
import { createEngagement } from '../src/deadlines/board.ts';
import { engagementScope } from '../src/esign/local-evidence.ts';
import { readLocalPackets } from '../src/esign/local-packets.ts';
import { localPreflight, reviewPacket } from '../src/esign/packet-review.ts';
import { PACKET_CLIENT_SCRIPT } from '../src/ui/packet-client.ts';
import { renderEsignPanel } from '../src/ui/packet-panel.ts';
import { buildWorkspaceSnapshot } from '../src/ui/workspace-store.ts';

const example = createEngagement({
  engagementId: 'synthetic', clientId: 'demo', clientName: 'Sample', taxYear: 2026, returnType: '1040',
  preparerId: 'local', signingPartnerId: 'local', reviewerId: 'local',
});
const original = 'Original text with <b>literal tags</b>\nLine two';

class Element {
  value = '';
  textContent = '';
  checked = false;
  hidden = false;
  disabled = false;
  options = Array.from({ length: 4 }, () => ({ disabled: false }));
  events = new Map<string, (event: { target: unknown }) => void | Promise<void>>();
  get selectedOptions() {
    return [{ value: this.value, dataset: { form: example.returnType, scope: engagementScope(example) } }];
  }
  focus() { return true; }
  replaceChildren() { this.value = ''; }
  add(option: { disabled: boolean }) { this.options.push(option); }
  querySelectorAll() { return []; }
  addEventListener(name: string, fn: (event: { target: unknown }) => void | Promise<void>) {
    this.events.set(name, fn);
  }
  fire(name: string, target: unknown = this) {
    const fn = this.events.get(name);
    assert.ok(fn);
    return fn({ target });
  }
}

function simulation(dir: string) {
  const controls = new Map<string, Element>();
  controls.set('esign-count', new Element());
  const markup = renderEsignPanel(buildWorkspaceSnapshot(dir));
  for (const id of markup.matchAll(/id="([^"]+)"/g)) controls.set(id[1]!, new Element());
  const lookup = (id: string) => {
    const control = controls.get(id);
    assert.ok(control, 'Missing packet control ' + id);
    return control;
  };
  const field = (name: string) => lookup('ep-' + name);
  const pause = Promise.withResolvers<true>();
  async function request(path: string, init: { body?: string }) {
    const body = JSON.parse(init.body ?? '{}') as Record<string, unknown>;
    const answer = path.endsWith('/packets') ? { choices: '', cards: '' }
      : path.endsWith('/preflight') ? localPreflight(dir, [example], body) : reviewPacket(dir, [example], body);
    if (body['action'] === 'open') await pause.promise;
    return { ok: true, json: () => Promise.resolve(answer) };
  }
  new Script(PACKET_CLIENT_SCRIPT).runInNewContext({
    document: { getElementById: lookup }, fetch: request, Option: Element,
  });
  const reopen = () => lookup('esign-list').fire('click', {
    closest: () => ({ dataset: { engagement: example.engagementId, openPacket: readLocalPackets(dir)[0]!.packetId } }),
  });
  return { field, pause, reopen };
}

async function create(field: (name: string) => Element) {
  field('client').value = example.engagementId;
  await field('client').fire('change');
  field('kind').value = 'form_8879';
  field('expiry').value = '2090-01-01T10:00';
  field('mode').value = 'joint';
  await field('mode').fire('change');
  assert.equal(field('spouse-label').hidden, false);
  field('taxpayer').value = 'Synthetic One';
  field('spouse').value = 'Synthetic Two';
  field('document').value = original;
  field('checked').checked = true;
  await field('new').fire('input', field('document'));
  assert.equal(field('checked').checked, false);
  field('checked').checked = true;
  await field('create').fire('click');
  assert.equal(field('document').value, '');
  assert.equal(field('copy').textContent, original);
  assert.equal(field('current').value, '');
}

async function sign(field: (name: string) => Element, role: string, name: string) {
  field('role').value = role;
  await field('role').fire('change');
  assert.equal(field('consent').checked, false);
  assert.equal(field('name').value, '');
  field('name').value = name;
  field('personal').checked = true;
  field('consent').checked = true;
  await field('sign').fire('click');
}

it('requires separate decisions and comparison input, preserves exact bytes and clears all fields after switching clients', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'packet-ui-'));
  try {
    const { field, pause, reopen } = simulation(dir);
    await create(field);
    await field('compare').fire('click');
    assert.match(field('status').textContent, /Paste current document/);
    await sign(field, 'taxpayer', 'Synthetic One');
    assert.match(field('history').textContent, /Synthetic Two · Signature missing/);
    field('current').value = original + '!';
    await field('compare').fire('click');
    assert.match(field('result').textContent, /differs/);
    await sign(field, 'spouse', 'Synthetic Two');
    assert.match(field('status').textContent, /differs/);
    assert.equal(readLocalPackets(dir)[0]!.events.length, 1);
    field('current').value = original;
    await field('current').fire('input');
    assert.equal(field('result').textContent, '');
    await sign(field, 'spouse', 'Synthetic Two');
    assert.equal(field('signing').hidden, true);
    assert.match(field('title').textContent, /Signed locally/);
    field('current').value = original;
    await field('compare').fire('click');
    assert.match(field('result').textContent, /all local signatures.*separate review/);
    field('actor').value = 'Synthetic One';
    field('reason').value = 'Subsequent change';
    field('confirm').checked = true;
    await field('revoke').fire('click');
    assert.match(field('title').textContent, /Revoked/);
    assert.match(field('history').textContent, /Subsequent change/);
    await field('close').fire('click');
    const stale = reopen();
    field('client').value = 'different';
    await field('client').fire('change');
    pause.resolve(true);
    await stale;
    assert.equal(field('review').hidden, true);
    assert.equal(field('copy').textContent, '');
    assert.equal(field('history').textContent, '');
    assert.equal(field('current').value, '');
    await reopen();
    assert.equal(field('copy').textContent, original);
    assert.match(field('title').textContent, /Revoked/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
