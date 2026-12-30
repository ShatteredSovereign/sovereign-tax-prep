/** Exercise detached-view lifecycle and actual inline scripts with isolated synthetic windows. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Script } from 'node:vm';
import { GOVERNMENT_FORM_CLIENT_SCRIPT } from '../src/ui/government-form-client.ts';
import { GF_LOAD_JS } from '../src/ui/government-form-load-client.ts';
import { renderGovernmentFormPopoutHtml } from '../src/ui/government-form-pages.ts';

const origin = 'http://127.0.0.1:9200';
type View = 'source' | 'workpaper' | 'form';
class Holder {
  textContent = '';
  innerHTML = '';
  replaceChildren() { this.textContent = ''; this.innerHTML = ''; }
  appendChild(node: { label: string }) { this.textContent += node.label; }
  ownerDocument = { importNode: (node: { label: string }) => ({ label: node.label, querySelectorAll: () => [] }) };
}
function popup(parent: object, view: View) {
  const root = new Holder();
  const document = { body: { getAttribute: () => view }, getElementById: () => root };
  return { root, document, opener: parent, closed: false, location: { origin, pathname: '/gov/popout' }, focus: () => undefined };
}
function page(name: string, form = '1040', year = 2025, owner = 0) {
  const columns = { finalCents: 42000, pyCents: null };
  const source = { sourceId: 'shared-0', kind: 'w2' };
  const boxes = [
    { formId: form, boxId: form + ':1', line: '1', columns, drillDown: { kind: 'source', sources: [source] } },
    { formId: form, boxId: form + ':2', line: '2', columns, estimate: true, drillDown: { kind: 'workpaper', workpaperId: 'wp2', sources: [] } },
    { formId: form, boxId: form + ':3', line: '3', columns, label: 'Not calculated', unsupported: true },
  ];
  const totals = { autoFlowCents: 42000, pyCents: null, overrideCents: 51000, deltaCents: 9000, finalCents: 51000 };
  return {
    returnForm: form, liveReturn: true, taxYear: year, boxes,
    workspace: { returnId: name, form, taxYear: year, business: { selectedOwner: owner } },
    sources: [{ sourceId: 'unrelated', title: 'Wrong document' }, { ...source, title: name + ' salary', fields: [] }],
    workpapers: [{ workpaperId: 'wp2', title: name + ' net', line: '2', formId: form, totals, rows: [] }],
    comparison: { [form + ':2']: { amount: 88000, estimate: true } },
  };
}
type Page = ReturnType<typeof page>;
type EventCallback = (ev: unknown) => void;
interface Primary {
  gfPopout(view: View): void;
  gfOpenBox(key: string): void;
  gfShowForm(id: string): void;
  gfLoad(expected?: Page['workspace']): Promise<void>;
  gfState: { data: Page | null; formId: string; sourceId: string | null };
  gfPost: () => Promise<unknown>;
  gfChannel: { onmessage: EventCallback };
}

function workstation() {
  const events = new Map<string, EventCallback>();
  const messages: unknown[] = [];
  const children = new Map<View, ReturnType<typeof popup>>();
  const window = {
    location: { origin },
    addEventListener: (id: string, callback: EventCallback) => events.set(id, callback),
    open: (path: string) => {
      const view = path.split('=')[1] as View;
      const child = popup(window, view);
      children.set(view, child);
      return child;
    },
  };
  class Channel {
    postMessage(payload: unknown) { messages.push(payload); }
  }
  const items = ['1040', 'f1120s', 'f1065'].map(form => ({
    getAttribute: (id: string) => id === 'data-form' ? form : form === 'f1120s' ? '1120-S' : form === 'f1065' ? '1065' : '1040',
    querySelector: () => null, addEventListener: () => undefined, style: {}, classList: { toggle: () => undefined },
  }));
  let sheets: { label: string; style: object; getAttribute: () => string; querySelectorAll: () => never[] }[] = [];
  const document = {
    body: { classList: { toggle: () => undefined } }, getElementById: () => null,
    querySelectorAll: (query: string) => {
      if (query === '.gov-nav-item') return items;
      if (query === '#gf-boxes .irs-sheet[data-form-sheet]') return sheets;
      return [];
    },
  };
  const context = { document, window, BroadcastChannel: Channel, esc: (s: string) => s.replaceAll('<', '&lt;') };
  new Script(GOVERNMENT_FORM_CLIENT_SCRIPT + '\n' + GF_LOAD_JS).runInNewContext(context);
  const client = context as unknown as Primary;
  function ready(view: View, source = children.get(view), from = origin) {
    events.get('message')!({ origin: from, source, data: { type: 'govform-ready', view } });
  }
  function detach(view: View) {
    client.gfPopout(view);
    ready(view);
    return children.get(view)!.root;
  }
  async function show(data: Page) {
    const form = data.returnForm === '1120-S' ? 'f1120s' : data.returnForm === '1065' ? 'f1065' : '1040';
    sheets = [1, 2].map(number => ({
      label: data.workspace.returnId + ' · ' + form + ' · ' + String(data.taxYear) + ' · page ' + String(number) + ' · Est. $420.00',
      getAttribute: () => form, style: {}, querySelectorAll: () => [],
    }));
    client.gfPost = () => Promise.resolve(data);
    await client.gfLoad(data.workspace);
    assert.equal(client.gfState.data, data);
  }
  return { client, messages, show, ready, detach, children, events };
}

describe('Detached Government Form views', () => {
  it('renders only the selected source, clears it on a derived or unsupported line and never falls back to a first entry', async () => {
    const { show, detach, client } = workstation();
    await show(page('Filer'));
    const source = detach('source');
    const workpaper = detach('workpaper');
    assert.match(source.textContent, /Select a supported amount/);
    assert.match(workpaper.textContent, /Select a supported amount/);
    client.gfOpenBox('1040:1');
    assert.match(source.innerHTML, /Filer salary/);
    assert.doesNotMatch(source.innerHTML, /Wrong document/);
    assert.equal(workpaper.innerHTML, '');
    client.gfOpenBox('1040:2');
    assert.equal(client.gfState.sourceId, null);
    assert.match(source.textContent, /Direct entry/);
    assert.doesNotMatch(source.innerHTML, /salary/);
    assert.match(workpaper.innerHTML, /Filer net.*Prior year.*Est. \$880.00.*Proposed.*\$510.00.*Return.*Est. \$420.00/);
    client.gfOpenBox('1040:3');
    assert.equal(workpaper.innerHTML, '');
    assert.match(workpaper.textContent, /Select a supported amount/);
    client.gfOpenBox('1040:missing');
    assert.equal(source.innerHTML, '');
  });

  it('clears all views through pending, rejected, delayed and resolved client, year and owner changes', async () => {
    const { show, detach, client } = workstation();
    await show(page('Previous'));
    const form = detach('form');
    const source = detach('source');
    assert.match(form.textContent, /Previous.*page 1.*Est. \$420.00.*page 2/);
    client.gfOpenBox('1040:1');
    assert.match(source.innerHTML, /Previous salary/);
    const deferred = Promise.withResolvers<Page>();
    client.gfPost = () => deferred.promise;
    const late = client.gfLoad(page('Previous', '1040', 2026).workspace);
    assert.equal(source.innerHTML, '');
    assert.doesNotMatch(form.textContent, /Previous/);
    await show(page('Next', '1120-S'));
    deferred.resolve(page('Previous', '1040', 2026));
    await late;
    assert.match(form.textContent, /Next.*f1120s/);
    assert.doesNotMatch(form.textContent, /1040|Previous/);
    assert.equal(source.innerHTML, '');
    await show(page('Next', '1120-S', 2026, 1));
    assert.match(form.textContent, /Next.*2026/);
    client.gfPost = () => Promise.reject(new Error('Offline'));
    await client.gfLoad();
    assert.doesNotMatch(form.textContent, /Next/);
    assert.equal(source.innerHTML, '');
  });

  it('requires an origin-checked ready event from the exact child and rejects unrelated navigation', async () => {
    const { show, children, client, ready, events } = workstation();
    await show(page('Company', '1065'));
    client.gfPopout('form');
    const actual = children.get('form')!;
    ready('form', popup({}, 'form'));
    ready('form', actual, 'http://127.0.0.1:9201');
    assert.equal(actual.root.textContent, '');
    ready('form');
    assert.match(actual.root.textContent, /Company.*f1065/);
    client.gfShowForm('1040');
    assert.doesNotMatch(actual.root.textContent, /Company|1040/);
    client.gfShowForm('f1065');
    events.get('pagehide')!({});
    assert.doesNotMatch(actual.root.textContent, /Company/);
  });

  it('uses a data-free invalidation only, ignores other-window selections, and never rebroadcasts', async () => {
    const { show, client, messages, detach } = workstation();
    await show(page('Example'));
    const form = detach('form');
    const before = messages.length;
    client.gfChannel.onmessage({ data: { formId: 'f1065', boxId: '1040:1' } });
    assert.equal(client.gfState.formId, '1040');
    assert.equal(client.gfState.sourceId, null);
    client.gfChannel.onmessage({ data: { type: 'govform-invalidated' } });
    assert.equal(client.gfState.data, null);
    assert.doesNotMatch(form.textContent, /Example/);
    assert.equal(messages.length, before);
    assert.equal(JSON.stringify(messages), '[{"type":"govform-invalidated"}]');
  });

  it('the child never fetches tax data and clears displayed amounts when its opener closes', () => {
    const html = renderGovernmentFormPopoutHtml('source');
    const script = html.match(/<script>([\s\S]+)<\/script>/)![1]!;
    assert.doesNotMatch(script, /fetch\(|window\.__gf|BroadcastChannel/);
    const listeners = new Map<string, () => void>();
    const events: unknown[] = [];
    const opener = { location: { origin }, closed: false, postMessage: (msg: unknown, target: string) => events.push({ msg, target }) };
    const window = { opener, addEventListener: (key: string, cb: () => void) => listeners.set(key, cb), setInterval: (cb: () => void) => listeners.set('check', cb) };
    const root = new Holder();
    const document = { getElementById: () => root, body: { getAttribute: () => 'source' } };
    new Script(script).runInNewContext({ document, window, location: { origin } });
    listeners.get('pageshow')!();
    assert.equal(JSON.stringify(events), JSON.stringify([{ msg: { type: 'govform-ready', view: 'source' }, target: origin }]));
    root.textContent = 'Prior amounts';
    opener.closed = true;
    listeners.get('check')!();
    assert.doesNotMatch(root.textContent, /Prior amounts/);
  });
});
