/** The visible engagement fields and the set cleared during a client change must stay in sync. */
export const LETTER_FIELDS = [
  ['firmSigner', 'Firm representative', 'text'],
  ['firmTitle', 'Representative title', 'text'],
  ['engagementDate', 'Engagement date', 'date'],
  ['dueDate', 'Documents due', 'date'],
  ['fees', 'Fee structure', 'text'],
  ['paymentTerms', 'Payment terms', 'text'],
  ['retention', 'Record retention in years', 'number'],
  ['portal', 'Secure portal name', 'text'],
  ['states', 'State returns · separate with commas, blank for none', 'text'],
] as const;

const DOCUMENT_FIELDS = [
  'cloudUse', 'sharing', 'noticeType',
  ...LETTER_FIELDS.map(([key]) => key),
  'entityType', 'authorized', 'entityForm',
];

/** Consent records use one local route. Scope edits invalidate previews, decisions and pending responses. */
export const COMPLIANCE_CLIENT_SCRIPT = `
  (function () {
    var panel = document.getElementById('compliance-card');
    if (!panel) return;
    var generation = 0;
    var busy = false;
    var preview;
    var evidence = ['signer', 'signedDate', 'affirmed', 'secondSigner', 'secondDate', 'secondAffirmed', 'copyProvided'];
    var details = ['firmName', 'email', 'taxpayer', 'joint', 'spouse', 'title', 'expires'];
    var scope = ['firm', 'client', 'year', 'category', 'provider', 'recipient', 'location', 'downstream', 'purposeCode', 'purpose', 'information'];
    var other = ${JSON.stringify(DOCUMENT_FIELDS)};
    function field(key) { return document.getElementById('cmp-' + key); }
    function value(key) {
      var el = field(key);
      return el.type === 'checkbox' ? el.checked : el.value.trim();
    }
    function clear(keys) {
      keys.forEach(function (key) {
        var el = field(key);
        if (el.type === 'checkbox') el.checked = false;
        else if (el.tagName === 'SELECT') el.selectedIndex = 0;
        else el.value = '';
      });
    }
    function notice(text) {
      field('out').textContent = text;
      field('action-status').textContent = text;
    }
    function resetPreview() {
      generation++;
      preview = undefined;
      clear(evidence);
      field('preview').hidden = true;
      field('evidence').hidden = true;
      field('document').textContent = '';
      field('review-note').textContent = '';
      field('history').replaceChildren();
      notice('');
    }
    function showFields() {
      var individual = value('category') === 'form1040';
      field('joint-area').hidden = !individual;
      field('spouse-area').hidden = !individual || !value('joint');
      field('entity-area').hidden = individual;
      field('business-letter').hidden = value('category') !== 'entity';
      field('downstream-area').hidden = value('provider') !== 'openrouter';
      field('recipient-area').hidden = value('provider') !== 'named-recipient';
    }
    function edit(key) {
      resetPreview();
      if (key === 'firm' || key === 'client') {
        clear(details.concat(other, scope.slice(4)));
        if (key === 'firm') clear(['client']);
      }
      if (key === 'category') clear(['taxpayer', 'spouse', 'joint', 'title'].concat(other));
      if (key === 'joint') clear(['spouse']);
      if (key === 'provider') clear(['recipient', 'location', 'downstream']);
      showFields();
    }
    function collect(keys) {
      return Object.fromEntries(keys.map(function (key) { return [key, value(key)]; }));
    }
    function yesNo(key) {
      if (!value(key)) throw new Error('Confirm cloud use and firm sharing for the document.');
      return value(key) === 'yes';
    }
    function letterClient(business) {
      if (!value('client')) throw new Error('Enter the client ID.');
      var client = { clientId:value('client'), clientName:value('taxpayer') };
      if (business) {
        if (!value('entityForm')) throw new Error('Choose a business return.');
        client.entityName = value('taxpayer'); client.entityType = value('entityType');
        client.authorizedSignerName = value('authorized'); client.authorizedSignerTitle = value('title');
      } else if (value('joint')) {
        if (!value('spouse')) throw new Error('Enter the spouse name.');
        client.spouseName = value('spouse');
      }
      return client;
    }
    function separateDraft(action) {
      var firm = { firmId:value('firm'), firmName:value('firmName'), firmEmail:value('email'), sharesBeyondExceptions:yesNo('sharing') };
      var cloud = yesNo('cloudUse');
      var year = Number(value('year'));
      if (!year) throw new Error('Choose a year.');
      if (action === 'glba') {
        return {firm:firm, annual:value('noticeType') === 'annual', noticeYear:year, cloudAiUsed:cloud};
      }
      var business = value('category') === 'entity';
      if (!business && value('category') !== 'form1040') throw new Error('Engagement drafts support individual and business returns.');
      return {
        firm:firm, kind:business ? 'business-entity' : 'individual-1040', taxYear:year, cloudAiEnabled:cloud,
        client:letterClient(business), signerName:value('firmSigner'), signerTitle:value('firmTitle'),
        engagementDate:value('engagementDate'), documentDueDate:value('dueDate'), feeStructure:value('fees'),
        paymentTerms:value('paymentTerms'), retentionYears:Number(value('retention')), portalName:value('portal'),
        stateReturns:value('states').split(',').map(function (s) { return s.trim(); }).filter(Boolean),
        scope:business ? {forms:[value('entityForm')]} : {}
      };
    }
    function request(action, row) {
      var data = collect(scope);
      data.action = action;
      if (row) { data.id = row.id; data.sequence = row.sequence; }
      if (['disclose', 'use', 'record'].includes(action)) Object.assign(data, collect(details));
      if (action === 'record') {
        if (!preview || !preview.reviewId) throw new Error('Preview the consent again before recording it.');
        Object.assign(data, collect(evidence), {kind:preview.kind, reviewId:preview.reviewId});
      }
      return data;
    }
    function recordButton(text, action, row) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.addEventListener('click', function () { run(action, row); });
      return button;
    }
    function history(rows) {
      var list = field('history');
      list.replaceChildren();
      rows.forEach(function (row) {
        var card = document.createElement('div');
        card.className = 'item';
        var summary = document.createElement('p');
        summary.textContent = [row.title, row.id, row.purposeCode, row.recipients.join(', '),
          'Signed ' + (row.signedDate || 'unknown'), 'Through ' + (row.expiresOn || 'unknown'), row.status].filter(Boolean).join(' · ');
        card.append(summary, recordButton('View recorded terms', 'copy', row));
        if (!row.revoked) {
          var revoke = recordButton('Revoke consent', 'revoke', row);
          revoke.hidden = true;
          var verify = document.createElement('input');
          verify.type = 'checkbox';
          var label = document.createElement('label');
          label.append(verify, ' I verified the request to revoke this record.');
          verify.addEventListener('change', function () { revoke.hidden = !verify.checked; });
          card.append(' ', label, ' ', revoke);
        }
        list.append(card);
      });
    }
    function showDocument(doc) {
      preview = doc;
      field('document').textContent = doc.text;
      field('review-note').textContent = doc.note;
      field('preview').hidden = false;
      field('evidence').hidden = !doc.reviewId;
      field('second').hidden = !doc.joint;
      field('document').scrollTop = 0;
      if (field('preview').scrollIntoView) field('preview').scrollIntoView({block:'nearest'});
    }
    function display(data) {
      resetPreview();
      if (data.rows) history(data.rows);
      if (data.document) showDocument(data.document);
      notice(data.message);
    }
    async function run(action, row) {
      if (busy) return;
      var current = ++generation;
      busy = true;
      notice('Checking the local record…');
      try {
        var independent = action === 'engagement' || action === 'glba';
        var body = independent ? { input:separateDraft(action), format:'text' } : request(action, row);
        if (action === 'revoke') body.confirmRevoke = true;
        var path = independent ? '/api/compliance/' + action : '/api/compliance/review';
        var response = await fetch(path, {
          method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)
        });
        var data = await response.json();
        if (current !== generation) return;
        if (independent && response.ok && data.encoding === 'utf8' && data.content) {
          data = {message:'Separate draft · No consent was recorded.', document:{text:data.content,
            note:data.warnings.join(' '), filename:action === 'glba' ? 'privacy-notice.txt' : 'engagement-letter.txt'}};
        }
        var denial = response.status === 403 && data.decision && data.decision.allowed === false;
        if ((!response.ok && !denial) || !data.message) throw new Error(data.error || 'The local check is incomplete.');
        display(data);
      } catch (err) {
        if (current !== generation) return;
        if (action !== 'record') resetPreview();
        notice((err.message || 'The local check is incomplete.') + ' No disclosure was made.');
      } finally { busy = false; }
    }
    field('clear').addEventListener('click', function () {
      clear(scope.concat(details, other)); resetPreview(); showFields();
    });
    field('save').addEventListener('click', function () {
      if (!preview) return;
      var link = document.createElement('a');
      var url = URL.createObjectURL(new Blob([preview.text], {type:'text/plain;charset=utf-8'}));
      link.href = url; link.download = preview.filename || 'consent-terms.txt'; link.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    });
    panel.querySelectorAll('[data-consent-action]').forEach(function (button) {
      button.addEventListener('click', function () { run(button.dataset.consentAction); });
    });
    scope.concat(details, other).forEach(function (key) {
      var el = field(key);
      el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', function () { edit(key); });
    });
    showFields();
  })();
`;
