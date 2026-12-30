/** Allowed forms and workpapers. Form 1120 currently has business workpapers only. */
const openings = new Map([['1040', '1040'], ['1065', 'f1065'], ['1120-S', 'f1120s'], ['1120', 'wp-biz']]);
const scopes = new Map<string, string>();
for (const id of ['1040', 'f1116', 'f6251', 'f8582', 'f8949', 'f8959', 'f8960', 'f8995A', 'f6781', 'wp-w2', 'wp-scha', 'wp-schc', 'wp-sche', 'wp-k1', 'wp-invest', 'wp-8582', 'los', 'statements', 'sch1', 'sch2', 'sch3', 'schA', 'schB', 'schC', 'schD', 'schE', 'schF', 'schSE']) scopes.set(id, '1040');
for (const id of ['f1120s', 'f1120sK', 'f1120sL', 'f1120sM1', 'f1120sM2', 'f1120sK1', 'f7203', 'f1125e', 'wp-officers']) scopes.set(id, '1120-S');
for (const id of ['f1065', 'f1065K', 'f1065L', 'f1065M1', 'f1065M2', 'f1065K1', 'partnerBasis']) scopes.set(id, '1065');
for (const id of ['f4562', 'f4797', 'wp-4562', 'wp-4797']) scopes.set(id, '1040 1120-S 1065');
for (const id of ['wp-identity', 'wp-takeover', 'wp-tieout', 'cpa-queue']) scopes.set(id, '1040 1120-S 1065 1120');
for (const id of ['wp-biz', 'wp-schl']) scopes.set(id, '1120-S 1065 1120');
for (const id of ['wp-owner']) scopes.set(id, '1120-S 1065');

/** The same whitelist drives the visible buttons and the client routing table. */
export function formScope(id: string): string {
  const scope = scopes.get(id);
  if (!scope) throw new Error('Unknown workstation form ' + id);
  return scope;
}

/** Unknown form and return pairs cannot be selected. */
export function formBelongsToReturn(formId: string, returnForm: string): boolean {
  return scopes.get(formId)?.split(' ').includes(returnForm) === true;
}

/** Initial view for a supported return. */
export function defaultFormForReturn(returnForm: string): string {
  return openings.get(returnForm) ?? 'wp-tieout';
}

/** Index an immutable workstation response once. Replacing the response drops every earlier lookup. */
export const FORM_NAV_CLIENT = `
  var gfScopes = new Map(${JSON.stringify([...scopes])});
  var gfOpenings = new Map(${JSON.stringify([...openings])});
  function gfOpening(form) { return gfOpenings.get(form) || 'wp-tieout'; }
  var gfLookup;
  function gfIndex() {
    var rows = gfState.data && gfState.data.boxes;
    if (gfLookup && gfLookup.rows === rows) return gfLookup;
    var index = { rows: rows, byId: new Map(), values: new Set(), overrides: new Set() };
    (rows || []).forEach(function (box) {
      if (!index.byId.has(box.boxId)) index.byId.set(box.boxId, box);
      if (box.reviewBadge) index.overrides.add(box.formId);
      if (box.reviewBadge || (box.columns && box.columns.finalCents)) index.values.add(box.formId);
    });
    gfLookup = index;
    return index;
  }
  function gfFindBox(boxId) {
    return gfIndex().byId.get(boxId);
  }
  function gfReturnForm() {
    return (gfState.data && (gfState.data.returnForm || (gfState.data.workspace && gfState.data.workspace.form))) || '1040';
  }
  function gfNavAllowed(btn) {
    var allowed = (btn.getAttribute('data-returns') || '1040').split(' ');
    return allowed.indexOf(gfReturnForm()) >= 0;
  }
  function gfPaintNav() {
    document.querySelectorAll('.gov-nav-item').forEach(function (btn) {
      var id = btn.getAttribute('data-form');
      var show = gfNavAllowed(btn);
      btn.style.display = show ? '' : 'none';
      btn.classList.toggle('active', id === gfState.formId);
      var dot = btn.querySelector('.gov-nav-dot');
      if (!dot) return;
      var support = id === 'los' || id === 'statements' || id === 'cpa-queue' || (id && id.indexOf('wp-') === 0);
      var on = support || gfIndex().values.has(id);
      dot.classList.toggle('empty', !on);
      dot.classList.toggle('override', gfIndex().overrides.has(id));
    });
  }
  function gfShowForm(formId, painting) {
    var allowed = gfScopes.get(formId);
    if (!allowed || !allowed.split(' ').includes(gfReturnForm())) {
      formId = painting ? gfOpening(gfReturnForm()) : '';
    }
    if (formId !== gfState.formId) {
      gfCloseComparison();
      gfClearSelection();
    }
    gfState.formId = formId;
    var title = document.getElementById('gf-form-title');
    if (title) title.textContent = GF_TITLES[formId] || 'Choose a form for this return';
    document.querySelectorAll('[data-form-sheet]').forEach(function (el) {
      el.style.display = el.getAttribute('data-form-sheet') === formId ? '' : 'none';
    });
    gfPaintNav();
    gfSyncDetached();
    if (painting) return;
    var pane = document.getElementById('gf-form-pane');
    if (pane && pane.scrollIntoView) pane.scrollIntoView({block:'start'});
  }
`;

function navItem(id: string, label: string): string {
  return `<button type="button" class="gov-nav-item" data-form="${id}" data-returns="${formScope(id)}"><span class="gov-nav-dot empty" data-dot="${id}"></span>${label}</button>`;
}

function navReturns(): string {
  return [
    '<div class="gov-nav-group">',
    navItem('1040', 'Form 1040'),
    navItem('f1120s', 'Form 1120-S'),
    navItem('f1065', 'Form 1065'),
    '</div>',
  ].join('');
}

function navSchedules(): string {
  return [
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="schedules">Schedules</button>',
    ...['1', '2', '3', 'A', 'B', 'C', 'D', 'E', 'F', 'SE'].map(code => navItem('sch' + code, 'Schedule ' + code)),
    navItem('f1120sK', 'Schedule K'),
    navItem('f1120sL', 'Schedule L'),
    navItem('f1120sM1', 'Schedule M-1'),
    navItem('f1120sM2', 'Schedule M-2'),
    navItem('f1120sK1', 'Schedule K-1'),
    navItem('f1065K', 'Schedule K'),
    navItem('f1065L', 'Schedule L'),
    navItem('f1065M1', 'Schedule M-1'),
    navItem('f1065M2', 'Schedule M-2'),
    navItem('f1065K1', 'Schedule K-1'),
    '</div>',
  ].join('');
}

function navForms(): string {
  return [
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="forms">Forms</button>',
    navItem('f1116', 'Form 1116'),
    navItem('f4562', 'Form 4562'),
    navItem('f4797', 'Form 4797'),
    navItem('f6251', 'Form 6251'),
    navItem('f8582', 'Form 8582'),
    navItem('f8949', 'Form 8949'),
    navItem('f8959', 'Form 8959'),
    navItem('f8960', 'Form 8960'),
    navItem('f8995A', 'Form 8995-A'),
    navItem('f6781', 'Form 6781'),
    navItem('f7203', 'Form 7203'),
    navItem('f1125e', 'Form 1125-E'),
    navItem('partnerBasis', 'Partner Outside Basis'),
    '</div>',
  ].join('');
}

function navSupport(): string {
  return [
    '<div class="gov-nav-group"><button type="button" class="gov-nav-label" data-group="support">Supporting Input / Statements</button>',
    navItem('wp-identity', 'Identity'),
    navItem('wp-w2', 'W-2 / wages'),
    navItem('wp-scha', 'Schedule A workpaper'),
    navItem('wp-schc', 'Schedule C workpaper'),
    navItem('wp-sche', 'Schedule E workpaper'),
    navItem('wp-k1', 'Schedule K-1 received'),
    navItem('wp-4562', 'Form 4562 assets'),
    navItem('wp-4797', 'Form 4797 sales'),
    navItem('wp-invest', 'Brokerage / crypto'),
    navItem('wp-8582', 'Form 8582 inputs'),
    navItem('wp-biz', 'Business amounts'),
    navItem('wp-schl', 'Schedule L workpaper'),
    navItem('wp-owner', 'Owners and basis'),
    navItem('wp-officers', 'Officer compensation'),
    navItem('wp-takeover', 'Prior-year takeover'),
    navItem('wp-tieout', 'Internal checks'),
    navItem('los', 'Oil &amp; Gas LOS'),
    navItem('statements', 'Non-Standard Statements'),
    navItem('cpa-queue', 'CPA Review Queue'),
    '</div>',
  ].join('');
}

/** Render the grouped list with one return scope per button. */
export function formNavigator(): string {
  return [
    '<nav id="gf-nav" class="gov-nav" aria-label="Return forms">',
    '<input id="gf-nav-expand" class="gov-nav-expand" type="checkbox" aria-label="Show all forms and schedules" />',
    '<label for="gf-nav-expand" class="gov-nav-toggle"><span>Choose form or schedule ▾</span></label>',
    '<h2>Return Forms</h2>',
    navReturns(),
    navSchedules(),
    navForms(),
    navSupport(),
    '</nav>',
  ].join('');
}
