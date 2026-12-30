/** Form 8949 columns, Schedule D answers and client questions on the live workstation. */
import type { DispositionRow, ReportingBox } from '../federal/dispositions.ts';
import { CUSTODY_CLIENT } from './custodial-cash-client.ts';

const COLUMNS = [
  ['description', '(a) Description', 'text'],
  ['dateAcquired', '(b) Acquired', 'text'],
  ['dateSold', '(c) Sold', 'text'],
  ['proceedsCents', '(d) Proceeds', 'money'],
  ['costBasisCents', '(e) Basis', 'money'],
  ['code', '(f) Code', 'text'],
  ['adjustmentCents', '(g) Adjustment', 'money'],
  ['gainOrLossCents', '(h) Gain or (loss)', 'money'],
] as const satisfies readonly (readonly [keyof DispositionRow, string, 'text' | 'money'])[];

const BOX_ORDER: readonly ReportingBox[] = [
  'A', 'B', 'C', 'G', 'H', 'I',
  'D', 'E', 'F', 'J', 'K', 'L',
];

/** Keep the printed heading order aligned with each transaction on the worksheet. */
export function dispositionHeader(): string {
  const cells = COLUMNS.map(([, label]) => '<span>' + label + '</span>');
  return '<div class="irs-8949-head">' + cells.join('') + '</div>';
}

/** A saved workpaper can be corrected without re-entering its transaction as new income. */
export function investmentPickers(): string {
  return [
    '<div class="rw-group"><h3>Review saved entries</h3>',
    '<p class="rw-help">Choose a saved entry to correct it below. Check the account at the top before saving. Enter one account at a time.</p>',
    '<p class="rw-help">For split RSU deliveries, enter the total net shares for that account, symbol and vest date.</p>',
    '<div class="form-grid">',
    '<div class="field"><label for="rw-stake-choice">Staking reward</label><select id="rw-stake-choice"></select></div>',
    '<div class="field"><label for="rw-rsu-choice">RSU vest</label><select id="rw-rsu-choice"></select></div>',
    '</div><div id="rw-invest-choice-error" class="rw-error" role="alert"></div></div>',
  ].join('');
}

const INVESTMENT_CHOICES = `
  function rwRewardFields(r) {
    return {'rw-stake-sym': r.symbol, 'rw-stake-date': r.date, 'rw-stake-qty': r.quantity,
      'rw-stake-fmv': r.rewardId ? rwContractDollars(r.fmvCents) : ''};
  }
  function rwVestFields(r) {
    return {'rw-rsu-sym': r.symbol, 'rw-rsu-date': r.vestDate, 'rw-rsu-net': r.shares, 'rw-rsu-sh': r.grossShares,
      'rw-rsu-fmv': r.vestId ? rwContractDollars(r.fmvPerShareCents) : ''};
  }
  function rwFillInvestment(fields) {
    Object.keys(fields).forEach(function (id) { document.getElementById(id).value = fields[id] || ''; });
  }
  function rwInvestmentPicker(scope, spec, other) {
    var select = document.getElementById(spec.id);
    if (!select) return;
    var changed = select.dataset.scope !== scope;
    if (changed) rwFillInvestment(spec.fields({}));
    var previous = changed ? '' : select.value;
    select.dataset.scope = scope;
    select.replaceChildren(new Option(spec.prompt, ''));
    spec.rows.forEach(function (row, index) {
      var label = [String(index + 1) + '.', row.date || row.vestDate, row.accountId, row.quantity || row.shares, row.symbol,
        gfMoney(row.rewardId ? row.fmvCents : row.fmvPerShareCents)].filter(Boolean).join(' ');
      select.add(new Option(label, row.rewardId || row.vestId));
    });
    select.value = previous;
    if (previous && select.value !== previous) {
      previous = '';
      select.value = '';
      rwFillInvestment(spec.fields({}));
    }
    select.onchange = function () {
      var row = spec.rows.find(function (r) { return (r.rewardId || r.vestId) === select.value; });
      if (row && Object.keys(other.fields({})).some(function (id) { return rwVal(id); })) {
        select.value = previous;
        rwError('rw-invest-choice-error', 'Save or clear the other entry first so its account stays unchanged.');
        return;
      }
      previous = select.value;
      rwError('rw-invest-choice-error', '');
      rwError('rw-invest-save-error', '');
      rwError('rw-invest-save-status', '');
      if (row) document.getElementById('rw-acct').value = row.accountId || '';
      rwFillInvestment(spec.fields(row || {}));
    };
  }
  function rwInvestmentPickers(ws) {
    var scope = [ws.returnId, ws.form, ws.taxYear].join('/');
    var rewards = {id:'rw-stake-choice', prompt:'New staking reward', rows:ws.individual.stakingRewards, fields:rwRewardFields};
    var vests = {id:'rw-rsu-choice', prompt:'New RSU vest', rows:ws.individual.rsuVests, fields:rwVestFields};
    rwInvestmentPicker(scope, rewards, vests);
    rwInvestmentPicker(scope, vests, rewards);
  }
`;

const CONTRACT_CLIENT = `
  function rwContractDollars(cents) {
    if (cents == null) return '';
    var abs = Math.abs(cents);
    return (cents < 0 ? '-' : '') + Math.floor(abs / 100).toLocaleString('en-US') + '.' + String(abs % 100).padStart(2, '0');
  }
  function rwContractRow(account) {
    var row = document.createElement('div');
    row.className = 'form-grid';
    row.innerHTML = '<label>Broker and account or transaction<input data-name /></label>' +
      '<label>Gain or (loss) ($)<input data-amount inputmode="decimal" /></label>' +
      '<button type="button" class="btn-sm">Remove entry</button>';
    row.querySelector('[data-name]').value = account.description || '';
    row.querySelector('[data-amount]').value = rwContractDollars(account.gainLossCents);
    row.querySelector('button').onclick = function () { row.remove(); };
    document.getElementById('rw-1256-accounts').appendChild(row);
    return row;
  }
  function rwLoadContracts(form) {
    var method = document.getElementById('rw-1256-method');
    var accounts = document.getElementById('rw-1256-accounts');
    var detail = form && form.accounts;
    var adjustment = form && form.adjustment;
    method.value = detail ? 'detail' : 'net';
    document.getElementById('rw-1256').value = form && !detail ? rwContractDollars(form.section1256GainLossCents) : '';
    accounts.replaceChildren();
    if (detail) detail.forEach(rwContractRow);
    document.getElementById('rw-1256-adjustment').value = adjustment ? rwContractDollars(adjustment.amountCents) : '';
    document.getElementById('rw-1256-explanation').value = adjustment ? adjustment.explanation : '';
    document.getElementById('rw-1256-add').onclick = function () {
      rwContractRow({}).querySelector('[data-name]').focus();
    };
    method.onchange = function () {
      var detailed = method.value === 'detail';
      document.getElementById('rw-1256-net').hidden = detailed;
      document.getElementById('rw-1256-detail').hidden = !detailed;
      if (detailed && !accounts.children.length) rwContractRow({});
    };
    method.onchange();
  }
  function rwContractInput() {
    if (rwVal('rw-1256-method') !== 'detail') return rwVal('rw-1256');
    var rows = Array.from(document.getElementById('rw-1256-accounts').children);
    return {
      accounts: rows.map(function (row) {
        return { description: row.querySelector('[data-name]').value, gainLoss: row.querySelector('[data-amount]').value };
      }),
      adjustment: rwVal('rw-1256-adjustment'), explanation: rwVal('rw-1256-explanation')
    };
  }
  function gfContractRows(accounts, message) {
    if (!accounts) return '<tr><td>1</td><td colspan="3">' + esc(message) + '</td></tr>';
    return accounts.map(function (row) {
      var amount = row.gainLossCents;
      return '<tr><td>1</td><td style="overflow-wrap:anywhere">' + esc(row.description) +
        '</td><td class="num">' + (amount < 0 ? gfMoney(amount) : '') + '</td><td class="num">' +
        (amount >= 0 ? gfMoney(amount) : '') + '</td></tr>';
    }).join('');
  }
  function gfContractStatus(root, py) {
    var sheet = root.querySelector('[data-form-sheet="f6781"]');
    if (!sheet) return;
    var ws = gfState.data.workspace;
    var line3 = gfFindBox('f6781:3');
    var ready = !py && line3 && !line3.unsupported;
    var form = ready && ws && ws.individual.form6781;
    var message = py ? 'Prior account detail unavailable.' : !line3 ? 'Review the return before using these amounts.' :
      form ? 'Manually entered net only. Account gains and losses were not provided.' : 'No Section 1256 amount entered.';
    sheet.querySelector('[data-6781-accounts]').innerHTML = gfContractRows(form && form.accounts, message);
    sheet.querySelector('[data-6781-statement]').textContent = form && form.adjustment ? 'Line 4 statement · ' + form.adjustment.explanation : '';
    sheet.querySelector('[data-box-row="f6781:3"] .lbl').textContent = form ? line3.label : 'Net gain or (loss) from Section 1256 contracts';
    sheet.querySelector('[data-box-row="f6781:4"] .lbl').textContent =
      form && !form.adjustment ? 'No Form 1099-B adjustment applied' : 'Form 1099-B adjustments. Attach a statement if applicable';
    sheet.querySelector('[data-box-row="f6781:6"] .lbl').textContent =
      form && form.section1256GainLossCents <= 0 ? 'Loss carried back. No box D election applied' : 'Loss carried back under box D. Skip if line 5 is a gain';
    function status(line, text) {
      var cell = sheet.querySelector('[data-box="f6781:' + line + '"]');
      cell.textContent = text;
      cell.classList.remove('unsupported');
    }
    if (!form || !form.accounts) ['2b','2c'].forEach(function (line) { status(line, 'Not provided'); });
    if (form && form.section1256GainLossCents > 0) status('6', 'Skip');
    if (!form) ['3','4','5','6','7','8','9'].forEach(function (line) {
      status(line, py ? 'Unavailable' : !line3 ? 'Review' : 'Not entered');
    });
  }
`;

/** Investment review is populated from the adjusted rows used to compute the return. */
export const INVESTMENT_CLIENT = INVESTMENT_CHOICES + CONTRACT_CLIENT + CUSTODY_CLIENT + `
  function gfDispositionRow(lot) {
    var cells = ${JSON.stringify(COLUMNS)}.map(function (col) {
      if (lot[col[0]] == null) return '';
      return col[2] === 'money' ? gfMoney(lot[col[0]]) : esc(lot[col[0]]);
    });
    return '<div class="irs-8949-row">' + cells.map(function (value) { return '<span>' + value + '</span>'; }).join('') + '</div>';
  }
  function gfPaint8949() {
    var box = document.getElementById('gf-8949-lots');
    if (!box) return;
    var rows = gfState.data.dispositions || [];
    var header = document.getElementById('gf-8949-head');
    box.innerHTML = ${JSON.stringify(BOX_ORDER)}.map(function (letter) {
      var lots = rows.filter(function (r) { return r.reportingBox === letter; });
      if (!lots.length) return '';
      var part = lots[0].term === 'short' ? 'Part I · Short-term' : 'Part II · Long-term';
      var total = lots.reduce(function (n, lot) { return n + lot.gainOrLossCents; }, 0);
      return '<details class="irs-sales"><summary>' + part + ' · Box ' + letter + ' · ' + lots.length +
        (lots.some(function (r) { return r.source === 'form-7203'; }) ? ' entries including Form 7203 distributions' : ' lot(s)') +
        '<strong>' + gfMoney(total) + '</strong></summary>' + (header ? header.innerHTML : '') +
        lots.map(gfDispositionRow).join('') + '</details>';
    }).join('') || 'No dispositions to display.';
  }
  function rwWalletHtml(wallet) {
    if (!wallet || !wallet.questions.length) return '';
    var total = wallet.suspenseCents == null ? 'Value needed' : gfMoney(wallet.suspenseCents);
    return '<section class="rw-questions"><h3>Client questions</h3><div class="sum-row"><span>Deposits in suspense</span><strong>' +
      total + '</strong></div><p>Unexplained deposits are excluded from income and available lots until identified.</p>' +
      wallet.questions.map(function (q) {
        var value = q.amountCents == null ? 'Value needed' : gfMoney(q.amountCents);
        return '<p><b>' + esc(q.date + ' · ' + q.accountId + ' · ') + rwSourceNumber(q.quantity,false) + ' ' + esc(q.symbol) + ' · ' + value +
          '</b><br>' + esc(q.question) + '</p>';
      }).join('') + '</section>';
  }
  function gfScheduleAnswers() {
    gfContractStatus(document, false);
    gfPassiveSkips();
    function amount(id) {
      var b = gfFindBox(id);
      return b && !b.unsupported ? b.columns.finalCents : null;
    }
    var line16 = amount('schD:16');
    var both = line16 > 0 && amount('schD:15') > 0;
    var filing = gfState.data.workspace && gfState.data.workspace.individual.filing4952;
    function answer(line, applies, yes) {
      var el = document.querySelector('[data-box="schD:' + line + '"]');
      if (!el) return;
      el.classList.remove('unsupported');
      el.textContent = line16 == null ? 'Review' : !applies ? 'Skip' : yes == null ? 'Review' : yes ? 'Yes' : 'No';
    }
    function skip(line) {
      var el = document.querySelector('[data-box="schD:' + line + '"]');
      if (el) el.textContent = 'Skip';
    }
    if (line16 != null && !both) { skip('18'); skip('19'); }
    if (line16 != null && line16 >= 0) skip('21');
    answer('17', line16 > 0, both);
    var rate = amount('schD:18');
    var recapture = amount('schD:19');
    var special = filing || rate > 0 || recapture > 0;
    answer('20', both, special ? false : rate == null || recapture == null ? null : true);
    answer('22', !both, amount('1040:3a') > 0);
  }
  function rwInvestmentStatus(ws) {
    rwCustodyReview(ws);
    var group = document.getElementById('rw-invest-review');
    if (!group || !ws.individual) return;
    var tie = gfState.data && gfState.data.tieOut;
    var rows = (tie && tie.rows || []).filter(function (row) {
      return ['2b','3b','8v','7a'].indexOf(row.line) !== -1;
    });
    var draft = (tie && tie.checks || []).find(function (check) { return check.checkId === 'draft'; });
    var summary = rows.map(function (r) {
      return '<div class="sum-row"><span>' + esc(r.label) + '</span><strong>' + gfMoney(r.amountCents) + '</strong></div>';
    }).join('');
    group.innerHTML = (draft ? '<p class="rw-error">' + esc(draft.detail) + '</p>' : summary) + rwWalletHtml(tie && tie.wallet);
  }
`;
