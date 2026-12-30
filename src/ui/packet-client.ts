/** Packet controls are deliberately isolated from general workspace data, clipboard and browser storage. */
const ORIGINAL = ['document', 'taxpayer', 'spouse', 'mode', 'kind', 'expiry'];
const PERSONAL = ['name', 'actor', 'reason', 'current'];
const CHECKS = ['personal', 'consent', 'confirm'];

function clearValues(names: readonly string[]) {
  return names.map(name => "el('" + name + "').value = '';").join('\n');
}

function uncheck(names: readonly string[]) {
  return names.map(name => "el('" + name + "').checked = false;").join('\n');
}

const SETUP = `
(function () {
  var panel = document.getElementById('panel-esign');
  if (!panel) return;
  var active = null, generation = 0, busy = false;
  var list = document.getElementById('esign-list');
  var filter = document.getElementById('filter-esign-status');
  function el(id) { return document.getElementById('ep-' + id); }
  function text(id, value) { el(id).textContent = value; }
  function inform(message) {
    text('status', message);
    if (message) el('status').focus();
  }
  function pending(value) {
    busy = value;
    panel.querySelectorAll('button,input,textarea,select').forEach(function (field) { field.disabled = value; });
  }
  function clearPersonal() {
    ${clearValues(PERSONAL)}
    ${uncheck(CHECKS)}
    el('role').replaceChildren();
    el('withdraw').open = false;
    text('result', '');
  }
  function clearReview() {
    generation += 1;
    pending(false);
    active = null;
    clearPersonal();
    text('copy', '');
    text('title', '');
    text('history', '');
    el('review').hidden = true;
    el('new').hidden = false;
    inform('');
  }
  function reset() {
    clearReview();
    ${clearValues(ORIGINAL)}
    el('checked').checked = false;
    el('new').open = false;
    el('spouse-label').hidden = true;
    var selected = el('client').selectedOptions[0];
    var form = selected && selected.dataset.form;
    el('kind').options[2].disabled = form !== '1040';
    el('kind').options[3].disabled = form !== 'IT-540' && form !== 'IT-540B';
    el('mode').options[2].disabled = ['1040', 'IT-540', 'IT-540B'].indexOf(form) < 0;
  }
  function filterCards() {
    list.querySelectorAll('.esign-card').forEach(function (card) {
      card.hidden = filter.value !== 'all' && filter.value !== card.dataset.status;
    });
  }
  async function request(path, body) {
    var options = body ? { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body) } : {};
    var response = await fetch('/api/esign/' + path, options);
    var data;
    try { data = await response.json(); } catch { throw Error('Cannot confirm this packet. Reopen the original.'); }
    if (!response.ok || data.error) throw Error(data.error || 'Cannot confirm this packet.');
    return data;
  }
  async function refresh() {
    reset();
    var version = generation;
    var count = document.getElementById('esign-count');
    if (count) count.textContent = '—';
    list.replaceChildren();
    el('client').replaceChildren();
    pending(true);
    try {
      var data = await request('packets');
      if (version !== generation) return;
      el('client').innerHTML = data.choices;
      list.innerHTML = data.cards;
      if (count) count.textContent = data.count;
      filterCards();
    } catch (e) {
      if (version === generation) inform('Unable to refresh packets. Check the local records and try again.');
    } finally {
      if (version === generation) pending(false);
    }
  }
`;

const REVIEW = `
  function scope() {
    var choice = el('client').selectedOptions[0];
    if (!choice || !choice.value) throw Error('Select the client, form and year first.');
    return { engagementId:choice.value, scope:choice.dataset.scope };
  }
  function showRecord(data) {
    clearReview();
    active = { packetId:data.packetId, revision:data.revision };
    var status = data.revoked ? 'Revoked' : data.expired ? 'Expired' : data.missingRoles.length ? 'Awaiting signatures' : 'Signed locally';
    var title = data.documentKind === 'form_8879' ? 'Form 8879' :
      data.documentKind === 'la_8453' ? 'Louisiana IT-8453' : 'Engagement letter';
    text('title', title + ' · ' + status + ' · ' + el('client').selectedOptions[0].textContent);
    var lines = ['Created ' + data.createdAt + ' · Expires ' + data.expiresAt];
    el('role').add(new Option('Select your own name', ''));
    data.signers.forEach(function (slot) {
      var missing = data.missingRoles.indexOf(slot.role) >= 0;
      lines.push(slot.name + ' · ' + (missing ? 'Signature missing' : 'Signed'));
      if (missing) el('role').add(new Option(slot.name + ' (' + slot.role + ')', slot.role));
    });
    data.history.forEach(function (event) {
      lines.push(event.at + ' · ' + (event.action === 'signed' ? event.role + ' signed in person with electronic consent'
        : 'Revoked by ' + event.name + ' · ' + event.reason));
    });
    text('history', lines.join('\\n'));
    text('copy', data.documentText);
    el('copy').scrollTop = 0;
    el('new').hidden = true;
    el('signing').hidden = data.revoked || data.expired || !data.missingRoles.length;
    el('withdraw').hidden = data.revoked;
    el('review').hidden = false;
    inform('Review the saved original below. Filing authorization needs separate review.');
  }
  function fields(action) {
    if (action === 'create') {
      if (!el('mode').value) throw Error('Choose the required signers.');
      var expiry = new Date(el('expiry').value);
      if (!isFinite(expiry.getTime())) throw Error('Choose an expiration date and time.');
      return { documentKind:el('kind').value, taxpayer:el('taxpayer').value, joint:el('mode').value === 'joint',
        spouse:el('spouse').value, reviewed:el('checked').checked, documentText:el('document').value, expiresAt:expiry.toISOString() };
    }
    if (!active) throw Error('Open the saved packet first.');
    if (action === 'compare') {
      if (!el('current').value.trim()) throw Error('Paste current document text to compare it with the saved original.');
      return Object.assign({}, active, {currentDocumentText:el('current').value});
    }
    if (action === 'sign' && el('current').value && el('current').value !== el('copy').textContent) {
      throw Error('The current text differs. Review the original before signing.');
    }
    if (action === 'sign') return Object.assign({}, active, {name:el('name').value, role:el('role').value,
      consent:el('consent').checked, reviewed:el('personal').checked});
    return Object.assign({}, active, {name:el('actor').value, reason:el('reason').value, confirm:el('confirm').checked});
  }
  async function perform(action, id) {
    if (busy) return;
    var version = generation;
    var submitted = false;
    try {
      var body = Object.assign(scope(), {action:action}, id ? {packetId:id} : fields(action));
      pending(true);
      submitted = true;
      var data = await request(action === 'compare' ? 'preflight' : 'review', body);
      if (generation !== version) return;
      if (action === 'compare') {
        inform('');
        text('result', data.reasons.join(' '));
        return;
      }
      if (action === 'open') { showRecord(data); return; }
      var chosen = body.engagementId;
      filter.value = 'all';
      await refresh();
      if (generation !== version + 1) return;
      el('client').value = chosen;
      reset();
      if (scope().scope === body.scope) showRecord(data);
    } catch (error) {
      if (generation !== version) return;
      if (submitted && action !== 'create' && action !== 'compare') clearReview();
      inform(error.message || 'Check the saved packet before retrying.');
    } finally {
      if (generation === version) pending(false);
    }
  }
`;

/** Clear transcribed signatures and private details before switching tabs, packet or signer. */
export const PACKET_CLIENT_SCRIPT = SETUP + REVIEW + `
  filter.addEventListener('change', filterCards);
  el('refresh').addEventListener('click', refresh);
  el('client').addEventListener('change', reset);
  el('close').addEventListener('click', clearReview);
  el('mode').addEventListener('change', function () {
    el('spouse-label').hidden = el('mode').value !== 'joint';
    el('spouse').value = '';
  });
  el('new').addEventListener('input', function (event) {
    if (event.target !== el('checked')) el('checked').checked = false;
  });
  el('role').addEventListener('change', function () {
    el('name').value = '';
    ${uncheck(CHECKS)}
  });
  el('name').addEventListener('input', function () {
    el('personal').checked = false;
    el('consent').checked = false;
  });
  el('withdraw').addEventListener('input', function (event) {
    if (event.target !== el('confirm')) el('confirm').checked = false;
  });
  el('current').addEventListener('input', function () { text('result', ''); });
  ['create','sign','revoke','compare'].forEach(function (cmd) {
    el(cmd).addEventListener('click', function () { return perform(cmd); });
  });
  list.addEventListener('click', function (event) {
    var btn = event.target.closest('[data-open-packet]');
    if (!btn || busy) return;
    el('client').value = btn.dataset.engagement;
    reset();
    return perform('open', btn.dataset.openPacket);
  });
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      if (panel.classList.contains('hidden')) reset();
      else refresh();
    }).observe(panel, { attributes:true, attributeFilter:['class'] });
  }
  reset();
})();
`;
