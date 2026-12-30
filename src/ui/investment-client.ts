/** Form 8949 columns, Schedule D answers and client questions on the live workstation. */
import type { DispositionRow, ReportingBox } from '../federal/dispositions.ts';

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

/** Investment review is populated from the adjusted rows used to compute the return. */
export const INVESTMENT_CLIENT = `
  function gfDispositionRow(lot) {
    var cells = ${JSON.stringify(COLUMNS)}.map(function (col) {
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
        ' lot(s)<strong>' + gfMoney(total) + '</strong></summary>' + (header ? header.innerHTML : '') +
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
        return '<p><b>' + esc(q.date + ' · ' + q.accountId + ' · ' + q.quantity + ' ' + q.symbol) + ' · ' + value +
          '</b><br>' + esc(q.question) + '</p>';
      }).join('') + '</section>';
  }
  function gfScheduleAnswers() {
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
      el.textContent = line16 == null ? 'Review' : !applies ? 'Skip' : yes ? 'Yes' : 'No';
    }
    answer('17', line16 > 0, both);
    answer('20', both, !amount('schD:18') && !amount('schD:19') && !filing);
    answer('22', !both, amount('1040:3a') > 0);
  }
  function rwInvestmentStatus(ws) {
    var group = document.getElementById('rw-invest-review');
    if (!group || !ws.individual) return;
    var tie = gfState.data && gfState.data.tieOut;
    var rows = (tie && tie.rows || []).filter(function (row) {
      return ['2b','3b','8z','7a'].indexOf(row.line) !== -1;
    });
    var draft = (tie && tie.checks || []).find(function (check) { return check.checkId === 'draft'; });
    var summary = rows.map(function (r) {
      return '<div class="sum-row"><span>' + esc(r.label) + '</span><strong>' + gfMoney(r.amountCents) + '</strong></div>';
    }).join('');
    group.innerHTML = (draft ? '<p class="rw-error">' + esc(draft.detail) + '</p>' : summary) + rwWalletHtml(tie && tie.wallet);
  }
`;
