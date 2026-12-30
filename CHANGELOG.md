# Changelog

All notable changes to `sovereign-tax-prep` are documented here.

The format is based on Keep a Changelog, and this project adheres to Semantic Versioning.

## [Unreleased]

### Features

- Keep unreviewed Form 1040 declarations blank. Record joint mailing details and dependent rows, with separate credit review.
- Enter rental costs by Schedule E line, keep direct costs separate and compare matching prior properties and issuers. Identify partial totals and unresolved releases.
- Open the selected work area from Return Setup or Quick Jump. Show counts for automatic checks and scope the navigator to the active return.
- Manage local deadline engagements, document requests and estimated extension balances. Track historical extensions separately from saved drafts.
- Compare local packets to their saved text. Show signer status separately from filing authorization and withhold sensitive fields from the board.
- Preview disclosure and use documents, record existing paper consent evidence, check recipient and purpose, and revoke by client.
- Reconcile portfolio draws against property amounts, retain the selected rental for repeated asset entry and distinguish unknown draws from a confirmed zero.

- Save S corporation and partnership identity separately from individual taxpayer details. Flag incomplete balance sheets, missing officer support and unresolved partner allocations.
- Track equipment sale corrections and section 1231 loss history. Require support for the holding period and preserve an audit history when restoring an asset.
- Edit dated workpaper rows in the selected return, form and owner. Keep earlier years read-only and retire proposals when the underlying wage box changes.

- Compare saved years by source line and selected owner. Keep the beginning and ending balances on Schedule L separate from the annual comparison. Clear detached views on client changes.
- Distinguish unknown W-2 amounts from reported zero. Review regular Schedule SE, itemized deductions, self-employed adjustments and Schedule D worksheet results. Identify draft subtotals and unsupported lines.
- Prevent unreviewed owner gains and unreconciled depreciation overrides from silently changing next-year balances. Retain unresolved officer compensation warnings on rollover.
- Correct asset and sale entries on the register. Track suspended rental losses by property. Review owner basis, officer compensation, retained earnings and supported nondividend distribution gains.

- Reconcile custodial USD, open holdings, retirement purchases and carried losses. Review business and individual opening changes before applying them.
- Enter received K-1s, suspended rental losses, investment income adjustments and W-2 Medicare evidence. Review year-specific tax forms and owner schedules.
- Keep an empty workspace free of example clients and honor verified terms acceptance after restart.

- Reopen saved engagements and tax years. Review a prior-year investment correction before applying changes to the next opening.
- Edit W-2s, manual lots, staking credits and stock vestings, and review duplicate activity and Section 1256 account amounts. Separate Schedule 1 digital asset income and reflect receipt of rewards on Form 1040.
- Retain property expenses, depreciation, asset sales, owner basis and takeover balances by year. Show workpaper proposals separately from calculated return amounts in the workbook.
- Clear comparison panes and statement mappings when switching returns, reject delayed writes to another return and keep unresolved drafts out of computed totals. Automatic corrections of business openings and loss carryback elections remain outside this workflow.

- Reconcile broker statements to account lots, show adjusted 8949 detail, separate wallet questions from income and preserve basis across saved years.
- Link asset depreciation, sales and rental use to the return. Add shareholder stock and debt basis, owner-specific statements and opening and closing Schedule L detail.
- Keep draft errors visible without substituting partial return totals. Opening a comparison or pop-out preserves unsupported lines.

- Rebuilt Government Form sheets for Forms 1120-S, 1065, Schedules K, L, M-1, M-2, K-1, Schedule D, and Forms 7203, 4562, 4797, 8582, 6781, and 8949 as full official numbered line grids. Schedule L shows beginning and end of tax year. Lines the engine cannot fill stay on the form and are marked Unsupported.
- Scoped the form navigator to the open return and stopped the 1120-S masthead from wrapping.
- Stopped the What's New banner from rewriting changelog text as a JSON read error. Import and save errors now appear next to the control that failed.
- Brokerage and crypto CSV import now lists imported rows, counts, proceeds, basis, gain or loss, and rejected rows.
- Added ordinary dollar-input Government Form screens for Form 1120-S (Schedules K, L, M-2, Form 7203), Form 1065 (partner capital, §752 liabilities, outside basis), and Form 1040 workpapers for W-2, Schedule C/E, Forms 4562/4797/8582/6781, brokerage/crypto CSV import, wash-sale lots, RSUs, and staking.
- Replaced the raw JSON / cents return-entry path with a persisted working return. Accounting tax-handoff import now lands on that same return through one adapter.
- Added prior-year takeover and roll-forward of Schedule L, AAA, basis, and capital-loss / passive-loss carryovers.
- Replaced the hardcoded Form 1040 `$0.00` balanced plug with labeled internal checks. Schedule L is reported as not applying to Form 1040.

- Added the Phase 4 Obscene Master Return benchmark (`npm run benchmark:phase4`): a deterministic synthetic pack with 100 Schedule K-1s, 100 consolidated 1099s, Oil & Gas LOS, talent/NIL/IP payer templates, Form 1040 schedules, Form 1116/6251/8582/8995-A, multi-state apportionment, and a 2024 prior-year companion, with zero-cent tie-outs and JSON/Markdown artifacts.
- Added Schedule F farm-income mapping onto Form 1040 Schedule 1, optional Form 6251 AMT on Schedule 2, and a Form 8995-A W-2/UBIA/SSTB calculator used by the Phase 4 pack.
- Added a Government Form workstation so preparers work directly on Form 1040, Schedules A–F/SE/1–3, and Forms 1116/4562/4797/6251/8582/8949/8959/8960/8995-A, with 3-tier adaptive drill-down, split-pane and pop-out multi-monitor sync, PY | Auto-Flow | Override | Delta | Final workpapers, prior-year compare, unified Form 1116 reconciliation, click-to-map payer templates, and Oil & Gas LOS mapping.
- Rebuilt the Government Form Workstation as a CPA shell with a left form navigator, authentic IRS paper facsimiles (Form 1040 pages 1–2 and schedules/forms), and a contextual right drill-down drawer so workpapers no longer stack under the return.
- Updated in-app Terms of Use and printable copies to cite the Infinite Systems Source-Available License 1.0.
- Added Form 1120-S / Form 1065 Schedule L beginning and ending balance sheets with an integer-cent Assets = Liabilities + Equity tie-out flag and diagnostics.
- Added Form 1120-S Schedule M-2 AAA / OAA / PTI rollforward with IRC §1368 distribution ordering.
- Added Form 7203 S-corporation shareholder stock and debt basis, including §1368(b)(2) excess-distribution gain, loss limits, debt-basis restoration, and suspended-loss carryforward.
- Added IRC §705 / §752 partner outside-basis tracking, including recourse / nonrecourse / qualified nonrecourse liability shares, §731 excess-distribution gain, and §704(d) suspended losses.
- Added `stax compute --form 1065` and `stax 1065` so partnership returns compute from the CLI the same way as Form 1120-S and Form 1040.
- Added `stax compare <prior.json> <current.json> [--json]` for line-by-line prior-year vs current-year dollar and percentage deltas with notable-variance flags.
- Added Form 8582 passive-activity loss netting, the $25,000 active-participation rental real estate allowance with MAGI phase-out, and suspended PAL carryforward.
- Added Form 6781 Section 1256 60% long-term / 40% short-term split into Schedule D.
- Added IRC §1091 wash-sale detection, Form 8949 code `W` disallowance, and replacement-lot basis adjustment.
- Added Form 1099-B Box 1f accrued market discount (`marketDiscountCents`, IRS adjustment code `D`) on Form 8949, with the recognized amount reported as ordinary interest.

- Added zero-config offline Ed25519 `SOV1` license activation. The production Infinite Systems LLC public key is embedded; `--public-key-file` and `SOVEREIGN_LICENSE_PUBLIC_KEY` override it. `stax license status` and `stax license activate <key>` write a PII-free tamper-evident `license-activation.json` (fingerprint only in output). The local Web UI License & Updates panel posts to CSRF-protected `GET/POST /api/license`. After the 2-year update window, perpetual offline fallback stays active. No network calls.
- Added a fail-closed reader for the Sovereign Suite shared `entity-profile.json` (`sovereign.entity-profile.v1`). `stax profile import <path>` validates the file and prints masked EIN/SSN values (`**-***XXXX`) and masked state/payroll account numbers (`****XXXX`). `stax compute --entity-profile <path>` fills blank taxpayer address and Schedule C identity fields. The local Web UI loads the same file from `--entity-profile` or `<data-dir>/entity-profile.json` and autofills entity metadata. Unknown root and nested keys are preserved on read-modify-write. Symlinks, oversized files, invalid JSON, prototype-pollution keys, and unknown schema versions are rejected.
- Aligned `engines.node` to `>=22.12.0` so Node 22 LTS installs no longer emit `EBADENGINE`.
- Hardened `stax ui` launch: `--host` defaults to `127.0.0.1` and still fails closed on non-loopback binds; `--port` is validated as an integer; `--open` / `--no-open` launch the loopback URL with `spawn` (`shell: false`, detached, unref) on Linux, macOS, and Windows.
- Added year-gated Form 1040 deduction line labels: TY2025 keeps the senior deduction on line 13b, and TY2026 reports Schedule 1-A additional deductions (including the OBBBA senior deduction) on line 13a with QBI on line 13b.
- Added optional Schedule 1-A MAGI add-backs for the senior deduction: `foreignEarnedIncomeExclusionCents` (IRC §911), `section931ExclusionCents` (IRC §931), and `section933ExclusionCents` (IRC §933). Omitted fields default to `$0`.
- Added a structured Keep a Changelog parser, multi-version `check-update` changelog delta (spanning skipped versions), and dismissible first-launch What's New state. `stax check-update` and `stax whats-new` are user-initiated, read local files only, refuse vault paths, and never phone home in the background.
- What's New and `stax check-update` now include `[Unreleased]` changelog notes when the requested target version is the latest release, so in-progress highlights remain visible while the package version stays `0.1.0`.
- Added Glass-Box Calculation Worksheets, governed overrides, 3-tier tickmarks, cell notes, zero-PII support packages, and live-formula `.xlsx` export.
- Added CPA Client Delivery Package, Accountant Copy, Government Copy, and one-click collated print packages.
- Added quarterly estimated-tax planning, multi-scenario what-if advisory, and linked entity-to-owner K-1 flow-through with multi-owner quarterly estimates.
- Added TY2026 IRS MeF (`2026v5.0` / `2026v5.1`) plus Louisiana IT-540 / IT-540B XML generation and an ATS harness.
- Added user-initiated License & Billing handoff links in the CLI and local Web UI.
- Added zero-PII Support Info and offline Ed25519 license entitlement verification.
- Added a busy-season deadline and extension tracker, plus zero-SaaS client e-signature packets.

### Bug fixes

- Kept the Calculated Return Lines worksheet aligned in narrow windows, with a dedicated horizontal scroll area for extremely small views.

- Aligned the prior-year and current-year amount boxes of paired Form 1040 lines with the full-width lines above and below them, with or without the prior-year column.

- Stacked paired Form 1040 income lines on narrow screens, preventing descriptions from overlapping amount fields and aligning those amounts with the other lines.
- Fixed the Government Form navigator and drill-down drawer covering the IRS form when Tax Prep is displayed in a narrow desktop window. Both now stay in normal page flow.

- Government Form Workstation rows now keep LINE, DESCRIPTION, PRIOR YEAR, CURRENT YEAR, and FLAG on fixed CSS Grid tracks, with accounting-style column headers, right-aligned tabular currency, and thousands separators (`$82,000.00`) so PY/CY amounts stay aligned whether a variance badge is present.
- IRC §1091 wash-sale matching now treats replacement lots as substantially identical when descriptions differ only by case, whitespace, or trailing lot annotations such as `(replacement shares)`, and prefers explicit ticker / CUSIP / ISIN identifiers when both lots carry them.
- Broker-reported Form 1099-B Box 1g wash-sale disallowances (`washSaleDisallowedCents`, adjustment code `W`, or covered lots with explicit Box 1g) are no longer recomputed by the §1091 matcher. Broker Box 1g totals and inferred §1091 totals stay separated and reconcile to `washSaleDisallowedCents` with zero double-counting.
- Form 1120-S CLI mapping now keeps `distributionsCents` (entity total or per-shareholder) so Schedule K-1 Box 16D reports actual distributions instead of `$0.00`.
- Form 1065 K-1 Box 19A reports actual per-partner distributions when supplied and falls back to ownership-percentage pro-rata only when the input has a single aggregate distribution.
- Tax-exempt interest is routed to K-1 Box 16A (1120-S) / Box 18A (1065) and Form 1040 line 2a; it is never included in taxable interest.
- `stax import-handoff --entity-profile` reads `taxIds.ein` from `sovereign.entity-profile.v1` (falling back to top-level `ein`) and copies the real EIN onto Form 1120-S. Missing EINs stay blank; placeholder identifiers are never invented.
- `stax import-handoff` detects `entityType` from the handoff itself when `--entity-profile` is omitted, including top-level `entityType`, `entity.entityType`, and nested `profile.entityType`. S-Corp packets compute Form 1120-S with `$0` Schedule C self-employment tax.
- Form 1120-S Schedule L now subtracts shareholder distributions and other contra-equity accounts, closes unclosed current-year net income into ending retained earnings (Line 24), and requires Total Assets to equal Liabilities + Shareholders' Equity to the exact cent.
- `stax import-handoff` routes `s_corp` / `1120-S`, `partnership` / `1065`, and `c_corp` / `1120` Accounting packets to the matching entity-return engine. S-Corp ordinary income, Schedule K / K-1, and Schedule L are computed with `$0` Schedule C self-employment tax. `--form` and `--entity-profile` override or fill routing and identity.
- `stax import-handoff` never fabricates placeholder taxpayer SSNs, EINs, or street addresses. Missing identifiers stay omitted and are listed in `missingFields`. `--out` and `--data-dir` write a workspace JSON that `stax 1120-s` and the local UI can reload.
- The local Web UI now exposes Delivery Package, What-If Tax Planning, and Quarterly Estimates tabs wired to the existing engine, with one-click print/save PDF for collated packages.
- Quick Compute now renders a CPA summary card (filing status, AGI, tax, refund/balance due, effective rate, marginal bracket) and keeps the raw JSON/audit trace in a collapsible details block.
- `stax --help` now documents a real `stax 1120-s` command, and `stax compute --form 1120-S` computes Form 1120-S plus shareholder K-1s.
- `stax import-handoff` accepts current `sovereign-accounting` `sovereign.tax-handoff.v1` packets (including structured trial-balance rows and CLI envelopes) and legacy Accounting JSON that omitted `schemaVersion`.
- The local Web UI Glass-Box Worksheets tab now shows the worksheets panel instead of leaving it hidden.
- `stax compute --state LA` now credits W-2 Box 17 `stateWithheldCents` and estimated state payments. Negative wages/withholding, invalid SSNs, impossible calendar dates, unknown state codes, and invalid filing status fail closed.
- `stax override-support-package` now reports the same short build SHA as `stax support-info`.
- The published npm tarball includes `CHANGELOG.md` and `SECURITY.md` and excludes source maps and `*.tsbuildinfo`.
- Joint e-sign packets must declare a spouse slot; certificate signer names must match the declared slot; null or duplicate certificates fail verification closed.

### Tax-law updates

- TY2025 / TY2026 OBBBA `$6,000` enhanced deduction for seniors (IRC §151(d)(5)(C), P.L. 119-21, TY2025–TY2028): `$6,000` per qualifying taxpayer or spouse age 65+, available to standard-deduction and itemizing filers, in addition to the IRC §63(f) age-65 additional standard deduction. Each `$6,000` phases out by 6% of MAGI over `$75,000` (`$150,000` MFJ) and floors at `$0`. Married filing separately is ineligible. MAGI is AGI plus §§911/931/933 exclusions.
- Spec A statutory tables: post-OBBBA Form 1040 standard deduction `$15,750 / $31,500 / $23,625` (2025) and `$16,100 / $32,200 / $24,150` (2026); Child Tax Credit `$2,200` per qualifying child; 2026 pack is FINAL (Rev. Proc. 2025-32) with full brackets, EITC, QBI, OASDI `$184,500`, and retirement/HSA/FSA limits. Form 8995 QBI is reduced by deductible half of SE tax plus SE health insurance and SE retirement before the 20% calculation (IRC §199A).
- Louisiana Form IT-540 / IT-540B TY2026: flat **3.00%** income-tax rate with `$12,875` Single / `$25,750` MFJ standard deduction. 3.09% is Louisiana payroll withholding only.

## [0.2.1] - 2026-12-27

- Release fix: the npm tarball contents test now accepts both the npm 11 array and the npm 12 object-keyed `npm pack --dry-run --json` output, so the OIDC publish workflow passes on `npm@latest`.

## [0.2.0] - 2026-12-27

- Clean Alpha release. Includes the Wave 1-3 fresh-buyer fixes: accounting handoff import reads the EIN and entity type from the handoff, routes S-Corps to Form 1120-S with $0 self-employment tax, keeps Schedule L balanced, and stops fabricating PII.

## [0.1.0] - 2026-12-25

### Features

- Compare saved years by source line and selected owner. Keep the beginning and ending balances on Schedule L separate from the annual comparison. Clear detached views on client changes.
- Distinguish unknown W-2 amounts from reported zero. Review regular Schedule SE, itemized deductions, self-employed adjustments and Schedule D worksheet results. Identify draft subtotals and unsupported lines.
- Prevent unreviewed owner gains and unreconciled depreciation overrides from silently changing next-year balances. Retain unresolved officer compensation warnings on rollover.
- Correct asset and sale entries on the register. Track suspended rental losses by property. Review owner basis, officer compensation, retained earnings and supported nondividend distribution gains.

- Reconcile custodial USD, open holdings, retirement purchases and carried losses. Review business and individual opening changes before applying them.
- Enter received K-1s, suspended rental losses, investment income adjustments and W-2 Medicare evidence. Review year-specific tax forms and owner schedules.
- Keep an empty workspace free of example clients and honor verified terms acceptance after restart.

- Initial standalone and `sovereign.module.v1` (`sovereign.tax-prep.v1`) release.
- Dual-mode DIY (IRS Self-Select PIN) and CPA (PTIN + EFIN + Practitioner PIN + Form 8879) filing engine.
- Form 1040 (Schedules 1, 2, 3, A, B, C, D, E, SE, Form 8949, Form 8995 QBI, Form 8606, Form 4562 bolt-in) plus business Form 1120-S, 1065, and 1120 calculators.
- 50-state + DC plugin architecture (`sovereign.state-tax.v1`) with Wave 1 implemented in full.
- Native IRS Pub 1345 tamper-evident Form 8879/8878/8879-S/8879-PE/8879-CORP e-sign engine.
- Phase 1 IRS Software Developer MeF XML generator, business-rule validator, and pluggable Transmitter Adapter interface.
- Client Copy, Accountant/Preparer Copy, and print-ready HTML/PDF-ready output.
- Standalone `stax` CLI and local `127.0.0.1` Web UI with decoupled `TERMS_VERSION` clickwrap gate.
- Compliance documents: engagement letters, IRC section 7216 consents, and the GLBA simplified privacy notice, plus a fail-closed Consent7216Gate.

### Tax-law updates

- Versioned federal tax packs: 2024 (`FINAL`), 2025 (`FINAL`), and 2026 (`DRAFT` at initial release).
- Louisiana IT-540 2024 multi-bracket tables and 2025 Act 11 flat 3% with `$12,500` / `$25,000` standard deduction.
