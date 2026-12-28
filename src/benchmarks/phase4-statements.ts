/**
 * Non-standard talent / NIL / IP royalty recaps mapped through payer templates.
 */
import { applyPayerTemplate, mapStatementField, savePayerTemplate, tokenizeStatement } from '../workpapers/statement-mapping.ts';
import type { PayerTemplate } from '../workpapers/types.ts';
import type { Phase4Statement } from './phase4-types.ts';
import { dollars } from '../core/money.ts';
const STMT = {
  talentGross: 12_400, talentGrossDelta: 800, talentComm: 1_860, talentCommDelta: 120,
  nilGross: 8_800, nilGrossDelta: 400, nilComm: 1_320, nilCommDelta: 60,
  ipGross: 6_200, ipGrossDelta: 300, ipComm: 620, ipCommDelta: 30, centsPerDollar: 100,
  priorTaxYear: 2024, currentTaxYear: 2025,
} as const;

function moneyToken(cents: number): string {
  const whole = Math.floor(cents / STMT.centsPerDollar);
  const frac = String(cents % STMT.centsPerDollar).padStart(2, '0');
  return `$${whole.toLocaleString('en-US')}.${frac}`;
}

function statementText(opts: {
  readonly payer: string;
  readonly year: number;
  readonly gross: number;
  readonly commissions: number;
  readonly net: number;
}): string {
  return [
    `PAYER: ${opts.payer}`,
    `PERIOD: ${String(opts.year)}`,
    `GROSS RECEIPTS ${moneyToken(opts.gross)}`,
    `COMMISSIONS ${moneyToken(opts.commissions)}`,
    `NET PAYABLE ${moneyToken(opts.net)}`,
  ].join('\n');
}

function buildStatement(opts: {
  readonly statementId: string;
  readonly payerName: string;
  readonly statementKind: Phase4Statement['statementKind'];
  readonly year: number;
  readonly grossDollars: number;
  readonly commissionDollars: number;
}): Phase4Statement {
  const grossReceiptsCents = dollars(opts.grossDollars);
  const commissionsCents = dollars(opts.commissionDollars);
  const netPayableCents = grossReceiptsCents - commissionsCents;
  return {
    statementId: opts.statementId,
    payerName: opts.payerName,
    statementKind: opts.statementKind,
    text: statementText({ payer: opts.payerName, year: opts.year, gross: grossReceiptsCents, commissions: commissionsCents, net: netPayableCents }),
    grossReceiptsCents,
    commissionsCents,
    netPayableCents,
  };
}

/** Three non-standard recaps: talent, NIL, and IP royalty. */
export function generatePhase4Statements(priorYear: boolean): readonly Phase4Statement[] {
  const year = priorYear ? STMT.priorTaxYear : STMT.currentTaxYear;
  const scale = priorYear ? 0 : 1;
  return [
    buildStatement({ statementId: 'stmt-talent', payerName: 'Crescent Talent LLC', statementKind: 'talent', year, grossDollars: STMT.talentGross + scale * STMT.talentGrossDelta, commissionDollars: STMT.talentComm + scale * STMT.talentCommDelta }),
    buildStatement({ statementId: 'stmt-nil', payerName: 'Bayou NIL Collective', statementKind: 'nil', year, grossDollars: STMT.nilGross + scale * STMT.nilGrossDelta, commissionDollars: STMT.nilComm + scale * STMT.nilCommDelta }),
    buildStatement({ statementId: 'stmt-ip', payerName: 'Magnolia IP Royalty Desk', statementKind: 'ip_royalty', year, grossDollars: STMT.ipGross + scale * STMT.ipGrossDelta, commissionDollars: STMT.ipComm + scale * STMT.ipCommDelta }),
  ];
}

function templateFor(statement: Phase4Statement): PayerTemplate {
  const tokens = tokenizeStatement(statement.text, statement.statementKind).tokens;
  const grossIndex = tokens.findIndex((token) => token === moneyToken(statement.grossReceiptsCents));
  const commissionIndex = tokens.findIndex((token) => token === moneyToken(statement.commissionsCents));
  const netIndex = tokens.findIndex((token) => token === moneyToken(statement.netPayableCents));
  return savePayerTemplate({
    templateId: `tmpl-${statement.statementId}`,
    payerName: statement.payerName,
    statementKind: statement.statementKind,
    mappings: [
      mapStatementField({ fieldId: 'gross', tokenIndex: grossIndex, tokens, taxField: 'scheduleC.grossReceiptsCents' }),
      mapStatementField({ fieldId: 'commissions', tokenIndex: commissionIndex, tokens, taxField: 'scheduleC.operatingExpensesCents' }),
      mapStatementField({ fieldId: 'net', tokenIndex: netIndex, tokens, taxField: 'scheduleC.netPayableCents' }),
    ],
  });
}

/** Build reusable payer templates from the generated recaps. */
export function buildPhase4PayerTemplates(statements: readonly Phase4Statement[]): readonly PayerTemplate[] {
  return statements.map(templateFor);
}

function mappedAmount(mapped: readonly { readonly fieldId: string; readonly amountCents: number }[], fieldId: string): number {
  return mapped.find((row) => row.fieldId === fieldId)?.amountCents ?? 0;
}

function mappedStatement(
  statement: Phase4Statement | undefined,
  template: PayerTemplate | undefined,
): { readonly grossReceiptsCents: number; readonly commissionsCents: number; readonly netPayableCents: number } {
  if (statement === undefined || template === undefined) {
    return { grossReceiptsCents: 0, commissionsCents: 0, netPayableCents: 0 };
  }
  const tokens = tokenizeStatement(statement.text, statement.statementKind).tokens;
  const mapped = applyPayerTemplate(template, tokens);
  return {
    grossReceiptsCents: mappedAmount(mapped, 'gross'),
    commissionsCents: mappedAmount(mapped, 'commissions'),
    netPayableCents: mappedAmount(mapped, 'net'),
  };
}

/** Re-apply templates and return mapped Schedule C gross / expense / net totals. */
export function mapPhase4Statements(statements: readonly Phase4Statement[], templates: readonly PayerTemplate[]): {
  readonly grossReceiptsCents: number;
  readonly commissionsCents: number;
  readonly netPayableCents: number;
} {
  let grossReceiptsCents = 0;
  let commissionsCents = 0;
  let netPayableCents = 0;
  for (let i = 0; i < statements.length; i += 1) {
    const mapped = mappedStatement(statements[i], templates[i]);
    grossReceiptsCents += mapped.grossReceiptsCents;
    commissionsCents += mapped.commissionsCents;
    netPayableCents += mapped.netPayableCents;
  }
  return { grossReceiptsCents, commissionsCents, netPayableCents };
}
