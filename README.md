<p align="center">
  <img src="media/icon.png" alt="Sovereign 4-Pointed Crown Emblem" width="64" height="64" />
</p>

# sovereign-tax-prep

[![CI](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/ci.yml/badge.svg)](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/ci.yml)
[![PR Gate](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/pr-gate.yml/badge.svg)](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/pr-gate.yml)
[![License: Source-Available](https://img.shields.io/badge/license-Source--Available-blue.svg)](LICENSE)

Zero-dependency TypeScript US federal (`1040`, `1120-S`, `1065`, `1120`) and 50-state tax preparation engine, CLI (`stax`), and local Web UI, built for **Node.js**, **Grok Build**, standalone local use, and bolting into `sovereign-accounting` via `sovereign.module.v1`.

## Local practice records

On the **Deadline Board**, add each engagement, assign staff and track missing documents. Enter the actual estimated tax and payments before previewing an extension. Record a filed extension separately after checking the original confirmation. Dates are estimates for the supported calendars. Check exceptions and relief manually. The board never submits an extension.

**Form 8879 & E-Sign Packets** keeps a local history of documents and personal acknowledgements. Compare current text with the saved original and review each signer. The workstation does not collect PINs, independently establish identity or authorize filing. Legacy packets stay read-only. Keep the underlying records protected.

Use **Compliance** to review separate disclosure and use documents, record evidence of paper consent, check a named scope or revoke consent for the same client. Verify the firm, client and year each time. Older records without a matching scope need further review. The panel works offline. Its decision cannot enforce what a separate sender does.

## Return workpapers

**Return Setup & Tax Packet** saves the current return when starting another or importing a packet. Give each engagement a recognizable label. Reopen clients by name and tax year. After correcting an investment in the previous year, open the following saved year and review the proposed changes to carried lots, replacement basis and capital losses. The preview retains later entries. Conflicts, unrelated opening changes and older files without a verifiable opening history require manual review. A draft opened during that review withholds totals and binder export. The same review protects business openings, including assets, Schedule L, owner basis and retained earnings. A taxpayer correction can be applied when the original identity still matches the saved opening.

In **Government Form Workstation**, select **Identity** to review the current filing status, mailing address, spouse, dependents and annual questions. Unanswered digital asset questions remain open. Dependent entries on the form alone do not establish eligibility for tax credits. Review the relevant credits and any missing income separately. Only the supported worksheets are available for Form 1120.

On **Schedule E**, open **Property workpaper** and answer the annual information return questions. Record full expenses by line, distinguish shared and rental-only amounts, and check the breakdown against any existing totals before confirming it. Review changes in participation every year. Compare properties and issuers by their saved links. An uncertain prior match stays blank. Known amounts may still appear in an incomplete total. Review each flagged amount, including any released losses without a matching property or issuer. Joint venture spouse allocation, royalty activity, special loss limitations, REMIC interests and farm rental income require separate review.

For **Schedule E**, record the portfolio statement total including amounts assigned to individual properties. Review the unassigned difference separately from deductions. Blank amounts remain unknown. Select the specific property or Schedule C before adding assets to a return with rentals. Check the selection when continuing to another asset.

In **Brokerage / crypto**, enter each opening USD balance and compare calculated cash to a statement when available. Keep retirement holdings with unknown cost separate from taxable basis. Unidentified deposits stay in suspense. Review each [Form 8960](https://www.irs.gov/instructions/i8960) adjustment and any active business exclusions. Record W-2 Boxes 5 and 6 to reconcile additional Medicare withholding. Figures remain estimates when supporting information is missing.

Enter received Schedule K-1 items and passive classifications on the individual return. Supply eligible QBI after applicable limits, and review any current participation before releasing prior losses. For entity returns, check S corporation Schedule M-2 accounts or partner tax capital against the books. Resolve missing opening basis and any unconfirmed shareholder distributions before carrying amounts into another year. A confirmed zero is valid. Review unsupported lines and elections separately, including Form 1062 and Schedule 3-A when applicable.

Use the W-2, opening lot, vesting and staking selectors to correct saved entries. Import activity one account at a time. Review batch counts for duplicates and earlier-year records. Correct prior activity in its original year. Reconcile bank or wallet transfers before relying on FIFO. Enter either combined net Section 1256 income or individual account results and supported adjustments. The workstation does not elect a loss carryback. Review [Form 6781 instructions](https://www.irs.gov/pub/irs-pdf/f6781.pdf) and [Form 1040 instructions](https://www.irs.gov/instructions/i1040gi) before finalizing a return. Staking income appears on Schedule 1, line 8v.

**Compare saved years** from a numbered form. The prior column uses the linked preceding return. Compare by owner only after confirming a unique match. Schedule L keeps its opening and closing columns. A dash in the annual comparison means a matching amount is unavailable. A detached form mirrors the selected sheet in a window linked to the current workstation. If the host blocks that connection, use the inline view.

**Income and payments.** Enter the documented amounts in [W-2 Boxes 1, 2, 3, 5, 6 and 7](https://www.irs.gov/instructions/iw2w3). An older manual row may need confirmation of zero withholding or wages copied from Box 1. A missing Box 3 uses Box 1 provisionally, counting reported tips once. Review the regular Schedule SE calculation by spouse on a joint return. Church employment, railroad compensation and Forms 4137 and 8919 need separate review. Review [Schedule D](https://www.irs.gov/pub/irs-pdf/f1040sd.pdf) lines 18 and 19 from the completed worksheets when applicable. These entries guide line 20. They do not calculate tax at special rates.

**Deductions.** Review eligible medical expenses, state and local income and property taxes, qualified mortgage interest and eligible gifts through 2025 on Schedule A. Check sales tax elections, forced itemization and 2026 gifts separately. On Schedule 1, enter annual retirement and [Form 7206](https://www.irs.gov/pub/irs-pdf/f7206.pdf) worksheet results for one supported business per deduction. Check business-specific QBI, loss limits and carryovers independently. Annual rental participation must be reviewed when rolling suspended losses forward.

**Shareholders.** Review salaries and other allocations on [Form 1125-E](https://www.irs.gov/instructions/i1125e) when applicable. Only the last four digits of an officer identifier appear on this workpaper. Verify the receipt threshold inputs and other allocations manually. For a distribution in excess of stock basis, confirm the issuer, reviewed [Form 7203](https://www.irs.gov/pub/irs-pdf/f7203.pdf) amounts, one stock block and its holding period on the received K-1. Mixed holding periods need separate review.

Use **Identity** for the S corporation or partnership name, EIN and mailing address. Enter the opening and closing balance sheets separately. Compare each partner's allocated liabilities with the corresponding book amounts and record the reason for a difference. Recheck those explanations when balances change. Confirm whether a partner had zero distributions before using an older return that also records distributions for the business.

For equipment sales, check the acquisition date, proceeds, depreciation and prior section 1231 losses before using the gain. Correct an accidental sale from the asset register and review the restored asset and its depreciation. Real property and prior section 179 deductions may require separate analysis.

Select a workpaper row to correct its description, date or amount. Archive obsolete entries and review linked prior-year rows in their own year. Source edits change live return amounts. A workpaper override records a proposal for review. The exported binder distinguishes the proposed amount from the current return. Unidentified legacy review files are left in place when the client cannot be determined. The local UI sends the current client, form, year and owner with each edit so that a delayed upload cannot overwrite a different return. The supporting workpapers extend the existing Government Form workstation and its linked-year storage.

For an individual return, enter opening lots before importing activity. Use consistent account names and transaction identifiers, include January replacement purchases and import broker statements after the activity. Review unmatched deposits, basis corrections and Form 8949 detail before rolling forward. Reopen either saved year to inspect the carried lots. Follow [Form 8949 instructions](https://www.irs.gov/instructions/i8949) and [IRS digital asset guidance](https://www.irs.gov/individuals/international-taxpayers/frequently-asked-questions-on-digital-asset-transactions) when reviewing statement coverage and fees.

For an entity, enter owners, separately stated items and both Schedule L balances. Correct purchases and equipment sales in the register. Use the register-only setting for a pre-depreciation workpaper. Review sales of real property and prior Section 179 deductions separately. A blank net depreciation override uses the asset register. For a partnership, the separate amount in this mode is additional depreciation outside that register. If you supply a net override, its sum with depreciation claimed elsewhere must reconcile to registered depreciation before a linked sale or rollover. An explicit zero remains an override. Review special depreciation methods and short tax years separately. Form 7203 supports the default loss ordering and one debt per shareholder. Unsupported lines stay marked for review.

## Standalone & Suite Bolt-In

- **100% Standalone**: Own CLI (`stax`), own local `127.0.0.1` Web UI, own user-chosen data directory, zero runtime dependencies, zero dependency on `sovereign-accounting`.
- **Suite Bolt-In (`sovereign.module.v1`)**: Exports `TAX_PREP_MODULE_MANIFEST` (`id: 'tax-prep'`, `moduleContractTag: 'sovereign.tax-prep.v1'`) with non-destructive storage under `<dataDir>/tax-prep/`.

## Locked Legal Boundary (Phase 1 IRS Software Developer Only)

- **Zero Telemetry / Zero PII Hosting**: All calculations, Form 8879 e-sign packets, and MeF XML envelopes are generated strictly on your local machine. Infinite Systems LLC never receives or stores taxpayer PII.
- **Transmission**: Plug into your CPA firm's own EFIN/transmitter or a licensed third-party MeF transmitter gateway via `MefTransmitterAdapter`.
- **Decoupled Clickwrap Terms & Pre-Filing Attestation**: `TERMS_VERSION` is hashed with SHA-256 independently of the app version (AS-IS disclaimer, $0 liability cap, not tax/legal advice, B2B/CPA firm indemnification under Infinite Systems LLC), paired with an explicit pre-filing review attestation and an **IRC § 7216** warning whenever a cloud BYOK AI endpoint is configured.

## Core Capabilities

1. **Dual-Mode Filing**:
   - **DIY / Self-Prepared (no PTIN)**: IRS **Self-Select PIN** method (5-digit non-zero PIN + DOB + prior-year AGI/PIN or IP PIN).
   - **CPA / Paid Preparer (PTIN + EFIN)**: IRS **Practitioner PIN** method + **Form 8879 / 8878 / 8879-S / 8879-PE / 8879-CORP**.
2. **Versioned Year-Indexed Federal Packs**:
   - `2024` (`FINAL`, IRS Rev. Proc. 2023-34), `2025` (`FINAL`, IRS Rev. Proc. 2024-40 as amended by P.L. 119-21 / OBBBA: standard deduction `$15,750 / $31,500 / $23,625`, CTC `$2,200`), `2026` (`FINAL`, IRS Rev. Proc. 2025-32: standard deduction `$16,100 / $32,200 / $24,150`, CTC `$2,200`).
   - Form 1040 + Schedules 1, 1-A (OBBBA senior deduction), 2, 3, A, B, C, D, E, SE, Form 8949, Form 8995 (QBI), Form 8606, Form 4562 (bolted from `sovereign-fixed-assets`), LTCG/QDIV 0%/15%/20% worksheet, NIIT 3.8%, Additional Medicare 0.9%, CTC/ACTC, EITC, Saver's Credit.
   - Business returns: Form **1120-S** (+ Shareholder K-1s, Schedule L, Schedule M-2 AAA, Form 7203), **1065** (+ Partner K-1s, guaranteed payments, Schedule L, §705/§752 basis), and **1120** (21% flat corporate tax + Schedule M-1).
   - Form 1040 passive-activity limits (Form 8582), Section 1256 contracts (Form 6781), IRC §1091 wash-sale adjustments that honor broker-reported 1099-B Box 1g, and Box 1f accrued market discount.
3. **50-State + DC Plugin Architecture (`sovereign.state-tax.v1`)**:
   - **Wave 1 (Implemented in full)**: **Louisiana** (`IT-540` 2024 multi-bracket; 2025 Act 11 flat **3.00%** with `$12,500` / `$25,000` standard deduction; 2026 Act 11 flat **3.00%** Form IT-540 rate with `$12,875` / `$25,750` standard deduction; 3.09% is Louisiana payroll withholding only, `CIFT-620`, `IT-565`) + all **9 no-individual-income-tax states and their real business/franchise forms** (`TX` Franchise + PIR, `WA` B&O + Capital Gains, `TN` Franchise & Excise, `FL` F-1120, `NH` BPT & BET, `NV` Commerce Tax, `AK` Form 6000, `SD` Bank Franchise, `WY` Annual Report).
   - **Waves 2 & 3**: Complete 51-jurisdiction catalog with 2025 statutory metadata and zero-engine-change `registerStatePlugin()` hooks.
4. **Native IRS Pub 1345 E-Sign Engine**: SHA-256 document binding, chained audit trail, local in-person photo-ID verification, and pluggable remote KBA adapter enforcing the IRS 3-attempt KBA limit with automatic handwritten fallback.
5. **Phase 1 IRS MeF XML Generator & Validator**: Produces well-formed `<Return>` envelopes (`<ReturnHeader>` + `<ReturnData>`) with deterministic business-rule validation.
6. **Client Copy, Accountant/Preparer Copy & Print-Ready Paper File**: Plain-English Client Copy with `1040-V` voucher, Accountant Copy with line-by-line IRS citations and SALY carryforwards, and `@media print` HTML.

7. **Busy-Season Deadline & Extension Tracker (src/deadlines/)**: Tracks client returns across federal and Louisiana statutory deadlines for calendar-year filers: Forms 1065/1120-S (Mar 15, extended Sep 15 via Form 7004), Forms 1040/1120/1041 (Apr 15, extended Oct 15 via Form 4868/7004), and Louisiana IT-540/IT-540B (May 15, extended Nov 15). Saturday, Sunday, and DC Emancipation Day rollovers are computed deterministically. Workflow stages run intake -> missing_docs -> in_prep -> partner_review -> awaiting_8879 -> ready_to_efile -> filed / extended, with per-client missing-document checklists and blocker counts, an explicit signing partner / preparer / reviewer ownership chain, a filterable partner review queue, and overdue / due-within-N-days risk buckets. generateExtensionDraft produces structured Form 4868, Form 7004, and Louisiana R-2868 draft payloads in exact integer cents and states that an extension to file is not an extension to pay. CLI: stax deadlines due|board|review|risk|extension.
8. **Zero-SaaS Client E-Signature Packets (src/esign/packet-engine.ts)**: Portable, tamper-evident packets for Form 8879, engagement letters, IRC section 7216 consents, and Louisiana IT-8453. Each packet is bound to the SHA-256 of the exact document bytes and records taxpayer/spouse signer slots, the 5-digit ERO PIN and optional Self-Select PINs, and an expiry. recordClientSignature requires explicit ESIGN/UETA consent and records the identity method (in_person, knowledge_based, prior_year_agi, returning_client_pin) in a hash-chained certificate. verifyEsignPacket(packet, currentDocumentBytes) (also verifyClientEsignPacket) fails closed if the document changed by even one byte, a required signer is missing (including the spouse on a joint packet), the packet expired, or it was revoked. evaluateEfileSignaturePreflight blocks e-file readiness for a return that requires Form 8879 unless that verification returns valid: true. The earlier Pub 1345 engine and its boolean verifyEsignPacket(packet) are unchanged. CLI: stax esign create|sign|verify|revoke|preflight.

> **Source-Available for public code audit, math verification, and non-commercial evaluation.** This repository is part of Sovereign Suite, which is commercial software, not a free MIT npm package. For production or commercial use, get the official Sovereign Suite desktop installer and a license at https://infinitesystems.org.

## Quick Start

```bash
npx stax --help
npx stax states
npx stax packs
npx stax compute ./return.json --state LA
npx stax 1120-s ./scorp.json
npx stax compute --form 1065 ./partnership.json
npx stax compare ./prior-return.json ./current-return.json --json
npx stax import-handoff ./handoff.json --state LA
npx stax import-handoff --file ./handoff.json --entity-profile ./entity-profile.json --out ./return.json
npx stax profile import ./entity-profile.json
npx stax compute ./return.json --state LA --entity-profile ./entity-profile.json
npx stax mef ./return.json --software-id 12345678 --etin 54321 --efin 720001
npx stax ui --data-dir ./my-tax-data --port 4173 --host 127.0.0.1 --no-open
npx stax license status --data-dir ./my-tax-data
npx stax license activate "$SOV1_KEY" --data-dir ./my-tax-data
npx stax check-update
npx stax whats-new
```

`stax license status` and `stax license activate` verify Infinite Systems `SOV1` keys offline with the embedded Ed25519 public key. Override the key with `--public-key-file` or `SOVEREIGN_LICENSE_PUBLIC_KEY`. Activation stores a PII-free `license-activation.json` and prints only a 16-character key fingerprint.

`stax check-update` and `stax whats-new` are user-initiated. They read the local `CHANGELOG.md` and a local What's New state file, print a multi-version delta when versions were skipped, refuse vault paths, and make zero background network calls.

## Honest Limits & Known Gaps

- **ATS Certification Required Before Live IRS Production E-File**: Infinite Systems LLC must complete IRS Pub 3112 Software Developer registration, obtain production Software IDs, and pass IRS Assurance Testing System (ATS) scenarios before transmitting live returns.
- **Wave 2 & Wave 3 State Calculators**: 40 remaining income-tax states + DC are currently cataloged with 2025 statutory metadata and plugin hooks; full form-level calculators ship in Waves 2 & 3.
- **PDF Rendering**: Print-ready output is emitted as self-contained `@media print` HTML ready for browser/headless-Chromium print-to-PDF.
- **Compliance templates**: Engagement letters, IRC section 7216 consents, and the GLBA privacy notice are drafts for review by the firm and counsel, not legal advice. The consent gate is tamper-evident (SHA-256 hash chain), not tamper-proof against someone who can rewrite the whole ledger. A BYOK model router must call the gate itself before sending client data.

- **Deadline calendar scope**: Deadlines assume calendar-year filers. Weekend and DC Emancipation Day adjustments are applied; disaster postponements, fiscal-year returns, and Louisiana-specific state holidays are not modeled.
- **Working-return screens**: Preparers start a Form 1040, 1120-S, or 1065 and enter amounts in dollars on the Government Form workstation. Brokerage and crypto source CSVs import into FIFO lots. Internal checks are labeled as self-consistency tests, not an external grader result. Bookkeeping close of bank and card statements remains in Sovereign Accounting; this product consumes the tax handoff and the remaining return facts.
- **Client e-signature packets**: Packets are tamper-evident (SHA-256 seal plus hash-chained certificates), not tamper-proof against someone who can rewrite and reseal the whole packet, and they are not a third-party trust-service signature. Identity checks (knowledge_based, prior_year_agi, returning_client_pin) are recorded as the method used; the engine does not itself contact a KBA provider. PIN fields are stored in the packet JSON, so packets should be kept in the firm's protected client storage. evaluateEfileSignaturePreflight is a library check that callers must invoke before transmission; the MeF generator does not call it automatically.

See [docs/BENCHMARK.md](docs/BENCHMARK.md) for reproducible throughput and memory measurements.

## Part of Infinite Systems

Sovereign Tax Prep is a desktop-first tax preparation module with **BYOK AI**. This repository is the public, source-available source. If you connect an AI provider, you supply your own key.

- [Desktop product page](https://infinitesystems.org/products/tax-prep)
- [Live interactive browser sandbox](https://infinitesystems.org/demo/tax-prep): no signup required
- [Full CPA workflow sandbox](https://infinitesystems.org/demo/cpa-workflow)
- [Scale x Module pricing](https://infinitesystems.org/pricing)
- [Companion open-source packages](https://infinitesystems.org/open-source)

## License

**Source-Available (Infinite Systems Commercial License)** — public and auditable for inspection and math verification; production/commercial use requires a Sovereign Suite license from https://infinitesystems.org.

Copyright (c) 2026 Infinite Systems, LLC. See [LICENSE](LICENSE).