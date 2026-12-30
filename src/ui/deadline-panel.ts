/** Server-rendered board fragments keep the initial view and refreshed counts on the same terms. */
import { DEADLINE_RETURN_TYPES, STAGE_TRANSITIONS, type BoardRow, type WorkflowStage } from '../deadlines/index.ts';
import { escapeHtml as esc } from './brand.ts';

type Snapshot = {
  readonly asOf: string;
  readonly withinDays: number;
  readonly board: readonly BoardRow[];
  readonly reviewQueue: readonly BoardRow[];
  readonly missingSummary: { readonly rows: readonly BoardRow[] };
};

const STAGES = new Map<WorkflowStage, string>([
  ['intake', 'Intake'], ['missing_docs', 'Missing documents'], ['in_prep', 'In preparation'],
  ['partner_review', 'Partner review'], ['awaiting_8879', 'Awaiting authorization'],
  ['ready_to_efile', 'Ready in workflow'], ['filed', 'Filed elsewhere'], ['extended', 'Extended'],
]);

/** The board stores its original 1120S code, while the label follows the return workspace. */
export function formName(value: string) {
  return value === '1120S' ? '1120-S' : value;
}

/** Use plain language without implying that a local stage grants e-file authority. */
export function stageName(value: WorkflowStage) {
  return STAGES.get(value) ?? 'Review stage';
}

function risk(row: BoardRow, days: number) {
  if (row.stage === 'filed') return ['completed', 'ok', 'Filed elsewhere'] as const;
  if (row.daysUntilDue < 0) return ['overdue', 'danger', String(-row.daysUntilDue) + 'd overdue'] as const;
  if (row.daysUntilDue === 0) return ['dueSoon', 'amber', 'Today'] as const;
  const left = String(row.daysUntilDue) + 'd left';
  return row.daysUntilDue <= days ? ['dueSoon', 'amber', left] as const : ['later', 'ok', left] as const;
}

function attributes(row: BoardRow, days: number) {
  const [bucket] = risk(row, days);
  return [
    `data-risk="${bucket}" data-type="${esc(row.returnType)}" data-stage="${esc(row.stage)}"`,
    `data-partner="${esc(row.signingPartnerId)}" data-reviewer="${esc(row.reviewerId)}"`,
    `data-preparer="${esc(row.preparerId)}" data-year="${row.taxYear}" data-client="${esc(row.clientName)}"`,
  ].join(' ');
}

function open(row: BoardRow, extension = false) {
  const text = extension ? 'Extension' : 'Manage';
  const target = extension ? 'extension' : 'manage';
  return `<button type="button" class="btn-sm" data-open="${esc(row.engagementId)}" data-view="${target}">${text}</button>`;
}

function tableRow(row: BoardRow, days: number) {
  const [, color, timing] = risk(row, days);
  const blockers = row.blockerCount ? `<span class="pill pill-danger">${row.blockerCount} missing</span>` : 'Clear';
  const draft = row.extensionDraft ? 'Draft saved' : '';
  return [
    `<tr ${attributes(row, days)}><td><strong>${esc(row.clientName)}</strong><div class="mono">${esc(row.clientId)}</div>${open(row)}</td>`,
    `<td><span class="pill pill-gold">${formName(row.returnType)}</span> ${row.taxYear}</td>`,
    `<td>${stageName(row.stage)}</td><td>${row.effectiveDueDate}<div class="pill pill-${color}">${timing}</div>`,
    row.extensionFiled ? '<div>Extension recorded</div>' : '', '</td>',
    `<td>${blockers}<div>${esc(row.missingDocuments.join(', '))}</div></td>`,
    `<td>${esc(row.signingPartnerId)}<br/>${esc(row.reviewerId)}</td><td>${open(row, true)}<div>${draft}</div></td></tr>`,
  ].join('');
}

function queueRow(row: BoardRow, days: number) {
  return [
    `<div class="item review-item" ${attributes(row, days)}>`,
    `<div class="item-head"><strong>${esc(row.clientName)}</strong>${open(row)}</div>`,
    `<div class="mono">${esc(row.clientId)} · ${formName(row.returnType)} · ${row.taxYear} · Due ${row.effectiveDueDate}</div>`,
    `<div class="mono">Partner ${esc(row.signingPartnerId)} · Reviewer ${esc(row.reviewerId)}</div>`,
    row.blockerCount ? `<div class="pill pill-danger">${row.blockerCount} missing</div> ${esc(row.missingDocuments.join(', '))}` : '',
    '</div>',
  ].join('');
}

function filter(id: string, label: string, values: readonly (readonly [string, string])[]) {
  const options = values.map(([v, text]) => `<option value="${esc(v)}">${esc(text)}</option>`).join('');
  return `<select id="filter-${id}" data-filter="${id}" aria-label="${label}"><option value="">${label}</option>${options}</select>`;
}

function filters(rows: readonly BoardRow[]) {
  const staff = new Set(rows.flatMap(r => [r.signingPartnerId, r.reviewerId, r.preparerId]));
  const years = new Set(rows.map(r => String(r.taxYear)));
  return [
    '<div class="filters">',
    filter('risk', 'All risks', [['overdue', 'Overdue'], ['dueSoon', 'Due soon'], ['later', 'On track'], ['completed', 'Filed']]),
    filter('type', 'All returns', DEADLINE_RETURN_TYPES.map(type => [type, formName(type)])),
    filter('stage', 'All stages', [...STAGE_TRANSITIONS.keys()].map(stage => [stage, stageName(stage)])),
    filter('partner', 'All staff', [...staff].sort().map(person => [person, person])),
    filter('year', 'All years', [...years].sort().reverse().map(year => [year, year])),
    '<button type="button" data-dl="reset">Clear filters</button></div>',
  ].join('');
}

/** The board and both work queues share the same selection key and filter metadata. */
export function deadlineList(snap: Snapshot) {
  const days = snap.withinDays;
  const rows = snap.board.map(row => tableRow(row, days)).join('') ||
    '<tr><td colspan="7">No deadline engagements yet. Create an engagement to start tracking one.</td></tr>';
  const board = [
    `<h2>Busy-Season Deadline &amp; Extension Board <span class="mono">As of ${esc(snap.asOf)}</span></h2>`,
    '<div class="item-head"><button class="btn-accent" type="button" data-dl="new">New engagement</button>',
    '<button type="button" data-dl="archives">Archived</button><button type="button" data-dl="reload">Refresh board</button></div>',
    filters(snap.board),
    '<div id="dl-visible" role="status"></div>',
    '<table><thead><tr><th>Client</th><th>Return</th><th>Stage</th><th>Effective due</th><th>Documents</th><th>Partner / reviewer</th><th>Extension</th></tr></thead>',
    `<tbody id="board-tbody">${rows}</tbody></table>`,
    '<p class="mono">Calendar-year planning dates. Check holidays, special relief and return-specific rules separately. Workflow status does not verify authorization or file a return.</p>',
  ].join('');
  const queue = snap.reviewQueue.map(row => queueRow(row, days)).join('') || 'No returns currently waiting in Partner Review.';
  const none = snap.board.length ? 'No active document blockers.' : 'No document checklists yet.';
  const missing = snap.missingSummary.rows.map(row => queueRow(row, days)).join('') || none;
  return {
    board, review: `<h2>Partner Review Queue</h2>${queue}`,
    missing: `<h2>Missing-Docs Blockers</h2>${missing}`,
  };
}

/** Render only saved data. Editor requests are scoped to the selected engagement. */
export function renderDeadlinePanel(snapshot: Snapshot): string {
  const { board, review, missing } = deadlineList(snapshot);
  return [
    '<section id="panel-deadlines" class="grid"><div>',
    '<div id="dl-message" role="status" aria-live="polite" tabindex="-1"></div>',
    '<div id="dl-editor" class="card" tabindex="-1" hidden></div>',
    `<div id="dl-board" class="card">${board}</div></div>`,
    `<aside><div class="card" id="partner-review-queue">${review}</div>`,
    `<div class="card" id="missing-docs-strip">${missing}</div></aside></section>`,
  ].join('');
}

/** Bind the local deadline board once. All fragments are escaped on the local server. */
export const DEADLINE_CLIENT = String.raw`
  (function () {
    var board = document.getElementById('panel-deadlines');
    if (!board) return;
    function byId(id) { return document.getElementById(id); }
    var editor = byId('dl-editor');
    var note = byId('dl-message');
    var busy = false;
    var dirty = new Set();
    var current = 'manage';

    function announce(text, error) {
      note.className = text ? (error ? 'notice rw-error' : 'notice') : '';
      note.setAttribute('role', error ? 'alert' : 'status');
      note.textContent = text;
    }
    function filters() {
      var selections = new Map();
      board.querySelectorAll('[data-filter]').forEach(function (el) { selections.set(el.dataset.filter, el.value); });
      return selections;
    }
    function matches(row, filters) {
      for (var pair of filters) {
        var key = pair[0], value = pair[1];
        if (!value || row.dataset[key] === value) continue;
        if (key === 'partner' && (row.dataset.reviewer === value || row.dataset.preparer === value)) continue;
        return false;
      }
      return true;
    }
    function filterBoard() {
      var active = filters();
      board.querySelectorAll('[data-risk]').forEach(function (row) { row.hidden = !matches(row, active); });
      var count = board.querySelectorAll('#board-tbody tr[data-risk]:not([hidden])').length;
      var total = board.querySelectorAll('#board-tbody tr[data-risk]').length;
      byId('dl-visible').textContent = count === total ? '' : count + ' of ' + total + ' engagements shown. Totals include all active rows.';
      board.querySelectorAll('aside .card').forEach(function (card) {
        var old = card.querySelector('[data-filter-empty]');
        if (old) old.remove();
        if (card.querySelector('[data-risk]') && !card.querySelector('[data-risk]:not([hidden])')) {
          var empty = document.createElement('div');
          empty.setAttribute('data-filter-empty', '');
          empty.textContent = 'No matching entries.';
          card.appendChild(empty);
        }
      });
    }
    function updateLists(data) {
      var previous = filters();
      byId('dl-board').innerHTML = data.board;
      byId('partner-review-queue').innerHTML = data.review;
      byId('missing-docs-strip').innerHTML = data.missing;
      board.querySelectorAll('[data-filter]').forEach(function (el) {
        el.value = previous.get(el.dataset.filter) || '';
        if (el.selectedIndex < 0) el.selectedIndex = 0;
      });
      ['overdue', 'soon', 'later', 'blockers'].forEach(function (key) {
        byId('dl-' + key).textContent = String(data.counts[key]);
      });
      filterBoard();
    }
    function section(view) {
      current = view;
      editor.querySelectorAll('[data-section]').forEach(function (el) {
        el.hidden = el.dataset.section !== view;
      });
      editor.querySelectorAll('.actions [data-dl]').forEach(function (button) {
        button.classList.toggle('btn-accent', button.dataset.dl === view);
      });
    }
    function show(html, view) {
      editor.innerHTML = html;
      editor.hidden = !html;
      dirty.clear();
      section(view);
      if (html) editor.focus({preventScroll:true});
      note.scrollIntoView({block:'start'});
    }
    function scope(button) {
      var parent = button.closest('[data-engagement]');
      if (!parent) return {};
      var data = parent.dataset;
      return { engagementId:data.engagement, clientId:data.clientId, taxYear:Number(data.year),
        returnType:data.return, revision:Number(data.revision) };
    }
    function fields(entry) {
      if (!entry) return {};
      var pairs = Array.from(entry.querySelectorAll('[name]'), function (input) {
        return [input.name, input.type === 'checkbox' ? input.checked : input.value];
      });
      var values = Object.fromEntries(pairs);
      if (entry.dataset.item) values.itemId = entry.dataset.item;
      if (values.taxYear !== undefined) values.taxYear = /^\d{4}$/.test(values.taxYear) ? Number(values.taxYear) : null;
      if (values.requestedDocuments !== undefined) {
        values.requestedDocuments = values.requestedDocuments.split(/\r?\n/).filter(function (line) { return line.trim(); });
      }
      return values;
    }
    function saving(action) {
      return !['open','new','archives','close','archive','discard-draft','remove-document','reload'].includes(action);
    }
    function allowed(button, action, entry) {
      if (action !== 'preview') {
        var others = Array.from(dirty).some(function (el) { return !saving(action) || el !== entry; });
        if (others && !window.confirm('Discard other unsaved edits in this engagement?')) return false;
      }
      return !button.dataset.confirm || window.confirm(button.dataset.confirm);
    }
    async function request(action, body) {
      var response = action === 'reload' ? await fetch('/api/deadlines/board', {cache:'no-store'}) :
        await fetch('/api/deadlines/action', {
          method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)
        });
      var data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Could not open this deadline.');
      return data;
    }
    function sync(data, view) {
      if (data.preview) {
        var preview = byId('dl-preview');
        preview.innerHTML = data.preview;
        preview.scrollIntoView({block:'nearest'});
        return;
      }
      if (data.board) updateLists(data);
      announce(data.saved ? 'Saved locally. Nothing was filed or sent.' : '', false);
      show(data.editor || '', view);
    }
    function setBusy(value) {
      busy = value;
      board.setAttribute('aria-busy', String(value));
      board.querySelectorAll('button, input, textarea, select').forEach(function (field) { field.disabled = value; });
    }
    async function run(button) {
      var action = button.dataset.open ? 'open' : button.dataset.dl;
      if (['manage','extension','team'].includes(action)) { section(action); announce('', false); return; }
      if (action === 'reset') {
        board.querySelectorAll('[data-filter]').forEach(function (el) { el.value = ''; });
        filterBoard();
        return;
      }
      var entry = button.closest('[data-entry]');
      if (!allowed(button, action, entry)) return;
      if (action === 'close') { show('', 'manage'); announce('', false); return; }
      var body = {...fields(entry), ...scope(button), action:action};
      if (action === 'open') body.engagementId = button.dataset.open;
      if (button.dataset.confirm) body.confirmed = true;
      var view = button.dataset.view || current;
      if (['create','new','restore'].includes(action)) view = 'manage';
      setBusy(true);
      announce('', false);
      try {
        sync(await request(action, body), view);
      } catch (err) {
        announce(err.message || 'Could not verify the save. Refresh the board before retrying.', true);
        note.focus();
      } finally {
        setBusy(false);
      }
    }
    function track(field) {
      var entry = field.closest('[data-entry]');
      if (!entry) return;
      dirty.add(entry);
      var preview = byId('dl-preview');
      if (preview) preview.replaceChildren();
      if (field.name === 'includeLouisiana') entry.querySelector('[data-state-fields]').hidden = !field.checked;
    }
    board.addEventListener('input', function (event) { track(event.target); });
    board.addEventListener('change', function (event) {
      if (event.target.hasAttribute('data-filter')) filterBoard();
      else track(event.target);
    });
    board.addEventListener('click', function (event) {
      var target = event.target.closest('button[data-open],button[data-dl]');
      if (target && !busy) run(target);
    });
  })();
`;
