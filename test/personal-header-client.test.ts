/** The shipping identity scripts run against synthetic controls. This is not an installed-app check. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { emptyReturnWorkspace } from '../src/return-workspace/empty.ts';
import { saveIndividualIdentity } from '../src/return-workspace/individual-identity.ts';
import { buildLiveGovernmentFormWorkstation } from '../src/return-workspace/live-workstation.ts';
import { loadReturnWorkspace, returnContext } from '../src/return-workspace/store.ts';
import type { ReturnWorkspace } from '../src/return-workspace/types.ts';
import { escapeHtml } from '../src/ui/brand.ts';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { IDENTITY_CLIENT, identityPaper } from '../src/ui/identity-client.ts';
import { renderIrsForm1040Html } from '../src/ui/irs-form-1040-html.ts';
import { startLocalUiServer } from '../src/ui/server.ts';

class Field {
  value = '';
  checked = false;
  hidden = false;
  onclick = () => {};
  removeAttribute() {}
  innerHTML = '';
  textContent = '';
  parentElement = { style: {display: ''} };
}

class Card {
  controls = new Map<string, Field & { name: string; type: string }>();
  button = new Field();
  legend = new Field();
  style = {};
  remove = () => {};
  set innerHTML(html: string) {
    for (const match of html.matchAll(/<(input|select) (?:type="(checkbox)" )?name="(\w+)"/g)) {
      const name = match[3]!;
      this.controls.set(name, Object.assign(new Field(), { name, type: match[2] ?? match[1]! }));
    }
  }
  querySelector(selector: string) { return selector === 'button' ? this.button : this.legend; }
  querySelectorAll() { return [...this.controls.values()]; }
}

class List {
  children: Card[] = [];
  set textContent(_text: string) { this.children = []; }
  appendChild(card: Card) {
    this.children.push(card);
    card.remove = () => { this.children = this.children.filter(row => row !== card); };
  }
}

interface Client {
  gfState: { data: ReturnType<typeof buildLiveGovernmentFormWorkstation> };
  gfFillIdentity(): void;
  rwShowIdentity(ws: ReturnWorkspace): void;
  rwIdentityBody(ws: ReturnWorkspace): Record<string, unknown>;
}

function workstation() {
  const html = identityPaper() + renderIrsForm1040Html();
  const controls = new Map([...html.matchAll(/ id="([\w-]+)"/g)].map(m => [m[1]!, new Field()]));
  const get = (id: string) => controls.get(id)!;
  const list = new List();
  const document = {
    getElementById: (id: string) => id === 'rw-dependent-list' ? list : get(id),
    querySelectorAll: () => [], createElement: () => new Card(),
  };
  const runtime = { document, esc: escapeHtml, rwVal: (id: string) => get(id).value };
  new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\n' + IDENTITY_CLIENT).runInNewContext(runtime);
  const api = runtime as unknown as Client;
  const show = (ws: ReturnWorkspace) => {
    api.gfState.data = buildLiveGovernmentFormWorkstation(ws);
    api.gfFillIdentity();
    api.rwShowIdentity(ws);
  };
  function add(name: string) {
    get('rw-add-dependent').onclick();
    const row = list.children.at(-1)!.controls;
    row.get('firstName')!.value = name;
    row.get('lastName')!.value = 'Example';
    row.get('relationship')!.value = 'Child';
    row.get('credit')!.value = 'other';
    row.get('student')!.checked = true;
  }
  return { get, show, add, list, body: (ws: ReturnWorkspace) => api.rwIdentityBody(ws) };
}

describe('Annual identity editor and numbered sheet', () => {
  it('requires deliberate status and digital answers, handles a continuation and drops stale markers across years', () => {
    const { get, show, list, add, body } = workstation();
    const current = emptyReturnWorkspace('1040', 2026);
    show(current);
    assert.equal(get('rw-fs').value, '');
    assert.doesNotMatch(get('irs-fs-single').innerHTML, /box on/);
    assert.match(get('irs-filing-review').textContent, /estimates use Single/);
    assert.doesNotMatch(get('irs-digital-no').innerHTML + get('irs-digital-yes').innerHTML, /box on/);
    get('rw-fs').value = 'mfj';
    get('rw-id-spouseFirst').value = 'Casey';
    get('rw-id-spouseLast').value = 'Example';
    get('rw-id-spouseAuthorized').value = 'yes';
    get('rw-id-authorized').value = 'no';
    get('rw-id-digitalAssets').value = 'no';
    get('rw-id-apartment').value = '21';
    get('rw-id-deceased').value = '2026-12-17';
    get('rw-id-homeUS').checked = true;
    get('rw-id-campaign').checked = true;
    for (const first of ['A', 'B', 'C', 'D', '<span>XX</span>']) add(first);
    const saved = saveIndividualIdentity(current, body(current));
    show(saved);
    assert.equal(get('irs-spouse-first').textContent, 'Casey');
    assert.match(get('irs-fs-mfj').innerHTML, /box on/);
    assert.match(get('irs-digital-no').innerHTML, /box on/);
    assert.match(get('irs-home-us').innerHTML, /box on/);
    assert.match(get('irs-pec-you').innerHTML, /box on/);
    assert.equal(get('irs-apt').textContent, '21');
    assert.match(get('irs-deceased').innerHTML, /12\/17\/2026/);
    assert.equal(get('irs-authorized').hidden, false);
    assert.match(get('irs-authorized-you').innerHTML, /box on">X<\/span>No/);
    assert.match(get('irs-authorized-spouse').innerHTML, /box on">X<\/span>Yes/);
    assert.match(get('irs-deps-body').innerHTML, /Dependents continued.*Dependent 5.*&lt;span&gt;XX/);
    assert.match(get('irs-deps-body').innerHTML, /\(5\) Lived with you over half of 2026/);
    assert.match(get('irs-more-dependents').innerHTML, /box on/);
    assert.match(get('irs-credit-review').textContent, /exclude child/);
    assert.deepEqual(saveIndividualIdentity(saved, body(saved)).individual, saved.individual);
    list.children[1]!.button.onclick();
    assert.equal(list.children[1]?.legend.textContent, 'Dependent 2');
    const edited = saveIndividualIdentity(saved, body(saved));
    show(edited);
    assert.doesNotMatch(get('irs-more-dependents').innerHTML, /box on/);
    assert.equal(edited.individual.personalHeader?.dependents[1]?.firstName, 'C');
    show(emptyReturnWorkspace('1040', 2024));
    assert.equal(list.children.length, 0);
    assert.equal(get('irs-spouse-first').textContent, '');
    assert.equal(get('irs-apt').textContent, '');
    assert.equal(get('rw-id-digitalAssets').value, '');
    assert.equal(get('irs-annual-status').hidden, true);
    assert.equal(get('irs-authorized').hidden, true);
    assert.equal(get('irs-credit-review').hidden, true);
    assert.match(get('irs-deps-body').innerHTML, /\(1\) First name \/ Last name/);
    assert.doesNotMatch(get('irs-deps-body').innerHTML, /XX|Full-time/);
  });

  it('prints the separate-return spouse name in the correct space, with the number above', () => {
    const { get, show, body } = workstation();
    const current = emptyReturnWorkspace('1040', 2025);
    show(current);
    get('rw-fs').value = 'mfs';
    get('rw-id-spouseFirst').value = 'River';
    get('rw-id-spouseLast').value = 'Example';
    get('rw-id-spouseSsn').value = '400000089';
    get('rw-id-separated').checked = true;
    show(saveIndividualIdentity(current, body(current)));
    assert.equal(get('irs-mfs-name').textContent, 'River Example');
    assert.equal(get('irs-spouse-first').textContent, '');
    assert.equal(get('irs-spouse-ssn').textContent, '400-00-0089');
    assert.equal(get('irs-authorized').hidden, true);
    assert.match(get('irs-separation').innerHTML, /box on/);
  });

  it('round trips the editor body through the local route and rejects stale clients and invalid replacements', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-header-'));
    const server = await startLocalUiServer({ dataDir: dir, port: 0 });
    async function post(path: string, payload: object, status = 200) {
      const response = await fetch(server.url + '/api/return-workspace/' + path, {
        method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(payload),
      });
      assert.equal(response.status, status, await response.text());
    }
    try {
      const { get, show, add, body } = workstation();
      const setup = { form: '1040', taxYear: 2025 };
      await post('start', setup);
      const current = loadReturnWorkspace(dir)!;
      show(current);
      get('rw-fs').value = 'hoh';
      get('rw-id-digitalAssets').value = 'yes';
      add('Sample');
      const context = returnContext(current);
      const payload = { ...body(current), context };
      await post('action', payload);
      const saved = loadReturnWorkspace(dir)!;
      assert.equal(saved.individual.personalHeader?.digitalAssets, 'yes');
      assert.equal(saved.individual.personalHeader?.dependents[0]?.credit, 'other');
      await post('action', { ...payload, details: { taxYear: 2025 } }, 400);
      assert.deepEqual(loadReturnWorkspace(dir), saved);
      await post('roll-forward', {context});
      const rolled = loadReturnWorkspace(dir)!;
      assert.equal(rolled.individual.personalHeader, undefined);
      await post('open-year', {taxYear: 2025, context: returnContext(rolled)});
      assert.deepEqual(loadReturnWorkspace(dir)?.individual.personalHeader, saved.individual.personalHeader);
      await post('start', { ...setup, context });
      await post('action', payload, 400);
      assert.equal(loadReturnWorkspace(dir)?.individual.personalHeader, undefined);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
