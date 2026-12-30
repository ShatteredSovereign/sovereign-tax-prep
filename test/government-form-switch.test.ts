/** Exercise the actual client callbacks with synthetic controls and delayed local responses. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { GF_LOAD_JS } from '../src/ui/government-form-load-client.ts';

class Classes extends Set<string> {
  contains(key: string) { return this.has(key); }
  remove(key: string) { this.delete(key); }
  toggle(key: string, on: boolean) { if (on) this.add(key); else this.delete(key); }
}
class Control {
  value = '';
  defaultValue = 'Example';
  selectedIndex = 0;
  disabled = false;
  style = { display: '' };
  innerHTML = '';
  textContent = '';
  classList = new Classes();
  events = new Map<string, () => unknown>();
  token?: Control;
  children: Control[] = [];
  addEventListener(name: string, handler: () => unknown) { this.events.set(name, handler); }
  attributes = new Map<string, string>();
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute() { return '0'; }
  scrollIntoView() { this.scrolled = true; }
  scrolled = false;
  replaceChildren() { this.children = []; this.innerHTML = ''; this.textContent = ''; }
  appendChild(child: Control) { this.children.push(child); }
  querySelectorAll(selector: string) { return selector === '.map-token' && this.token ? [this.token] : []; }
}

function data(id: string, year = 2025, owner = 0) {
  return { liveReturn: true, returnForm: '1040', taxYear: year, priorTaxYear: year - 1,
    boxes: [{ formId: '1040', line: '1a', boxId: '1040:1a', label: 'Wages', columns: { finalCents: 510000 } }],
    workspace: { returnId: id, form: '1040', taxYear: year, business: { selectedOwner: owner } } };
}
type Page = ReturnType<typeof data>;
interface Client {
  gfState: { data: Page | null; tokens: unknown[]; mappings: unknown[]; split: boolean };
  gfLoad(expected?: Page['workspace']): Promise<void>;
  gfPost(path: string): Promise<unknown>;
  gfTokenize(): Promise<void>;
  gfSaveTemplate(): Promise<void>;
}

function workstation() {
  const controls = new Map(['compare', 'compare-btn', 'form-pane', 'shell', 'detail', 'detail-pane', 'tokens',
    'payer', 'statement', 'map-custom', 'map-field', 'form-title', 'review-badge', 'export-xlsx'].map(id => ['gf-' + id, new Control()]));
  const get = (id: string) => controls.get('gf-' + id)!;
  get('compare').classList.add('hidden');
  get('tokens').token = new Control();
  const document = {
    createElement: () => new Control(), body: new Control(),
    getElementById: (id: string) => controls.get(id), querySelectorAll: () => [],
  };
  const runtime = { document, esc: (text: string) => text };
  new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\n' + GF_LOAD_JS).runInNewContext(runtime);
  const client = runtime as unknown as Client;
  async function open(page: Page) {
    client.gfPost = () => Promise.resolve(page);
    await client.gfLoad(page.workspace);
    assert.equal(client.gfState.data, page);
  }
  return { get, client, open };
}

describe('Government Form return switching', () => {
  it('removes comparison amounts, statements and drawer data across a client, year or owner switch', async () => {
    const { get, open, client } = workstation();
    await open(data('first'));
    for (const next of [data('second'), data('second', 2026), data('second', 2026, 1)]) {
      get('compare-btn').events.get('click')!();
      assert.match(get('compare').innerHTML, /\$5,100\.00/);
      assert.equal(get('compare').scrolled, true);
      assert.equal(get('compare-btn').attributes.get('aria-pressed'), 'true');
      assert.equal(get('form-pane').classList.contains('hidden'), true);
      get('detail').innerHTML = 'private details';
      get('tokens').innerHTML = 'amounts';
      get('map-custom').value = 'prior field';
      get('map-field').selectedIndex = 4;
      get('payer').value = 'prior payer';
      get('statement').value = 'prior statement';
      client.gfState.mappings.push('prior mapping');
      client.gfState.tokens.push('prior token');
      client.gfState.split = true;
      await open(next);
      assert.equal(get('compare').innerHTML, '');
      assert.equal(get('compare-btn').attributes.get('aria-pressed'), 'false');
      assert.equal(get('shell').classList.contains('gov-comparing'), false);
      assert.equal(get('compare').classList.contains('hidden'), true);
      assert.equal(get('compare').style.display, 'none');
      assert.equal(get('form-pane').classList.contains('hidden'), false);
      assert.equal(get('detail').innerHTML, '');
      assert.equal(get('tokens').innerHTML, '');
      assert.equal(get('map-custom').value, '');
      assert.equal(get('map-field').selectedIndex, 0);
      assert.equal(get('payer').value, '');
      assert.equal(get('statement').value, '');
      assert.equal(client.gfState.mappings.length, 0);
      assert.equal(client.gfState.tokens.length, 0);
      assert.equal(client.gfState.split, false);
    }
  });

  it('keeps unsaved statement text on ordinary refresh but rejects late token and mapping responses', async () => {
    const { get, open, client } = workstation();
    await open(data('one'));
    get('statement').value = 'first statement';
    await open(data('one'));
    assert.equal(get('statement').value, 'first statement');
    const tokens = Promise.withResolvers<unknown>();
    client.gfPost = () => tokens.promise;
    const oldText = client.gfTokenize();
    await open(data('two'));
    tokens.resolve({ tokens: ['old amount'] });
    await oldText;
    assert.equal(get('tokens').innerHTML, '');
    client.gfPost = () => Promise.resolve({ tokens: ['second amount'] });
    await client.gfTokenize();
    assert.match(get('tokens').innerHTML, /second amount/);
    const map = Promise.withResolvers<unknown>();
    client.gfPost = () => map.promise;
    const pending = get('tokens').token!.events.get('click')!();
    await open(data('two', 2026));
    map.resolve({ mapping: { label: 'old selection' } });
    await pending;
    assert.equal(client.gfState.mappings.length, 0);
    assert.equal(get('tokens').token!.classList.contains('mapped'), false);
  });

  it('hides the old return immediately and leaves it hidden if the load fails or returns another client', async () => {
    const { client, get, open } = workstation();
    await open(data('old'));
    const response = Promise.withResolvers<unknown>();
    client.gfPost = () => response.promise;
    const loading = client.gfLoad(data('new').workspace);
    assert.equal(get('shell').classList.contains('hidden'), true);
    assert.equal(get('shell').style.display, 'none');
    assert.equal(get('export-xlsx').disabled, true);
    response.resolve(data('old'));
    await loading;
    assert.equal(client.gfState.data, null);
    assert.equal(get('shell').classList.contains('hidden'), true);
    client.gfPost = () => Promise.resolve({ error: 'stale context' });
    await client.gfLoad();
    assert.equal(get('export-xlsx').disabled, true);
    assert.match(get('form-title').textContent, /Unable to verify/);
    client.gfPost = () => Promise.reject(new Error('offline'));
    await client.gfLoad();
    assert.equal(get('shell').classList.contains('hidden'), true);
    await open(data('new'));
    assert.equal(get('shell').classList.contains('hidden'), false);
    assert.equal(get('shell').style.display, '');
    assert.equal(get('export-xlsx').disabled, false);
  });

  it('keeps the requested identity through an overlapping refresh and discards mismatched data', async () => {
    const { client, get, open } = workstation();
    await open(data('source'));
    const response = Promise.withResolvers<unknown>();
    client.gfPost = () => response.promise;
    const switching = client.gfLoad(data('target').workspace);
    const second = client.gfLoad();
    response.resolve(data('source'));
    await Promise.all([switching, second]);
    assert.equal(client.gfState.data, null);
    assert.equal(get('shell').style.display, 'none');
  });

  it('ignores a superseded load and delayed stale save without reverting to an earlier client', async () => {
    const { client, get, open } = workstation();
    await open(data('one'));
    const response = Promise.withResolvers<unknown>();
    client.gfPost = () => response.promise;
    const save = client.gfSaveTemplate();
    const load = client.gfLoad();
    const latest = data('last');
    await open(latest);
    get('review-badge').textContent = 'current';
    response.resolve({ error: 'stale save' });
    await Promise.all([save, load]);
    assert.equal(client.gfState.data, latest);
    assert.equal(get('review-badge').textContent, 'current');
    assert.equal(get('shell').classList.contains('hidden'), false);
  });
});
