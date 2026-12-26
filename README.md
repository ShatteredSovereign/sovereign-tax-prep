<p align="center">
  <img src="media/icon.png" alt="Sovereign 4-Pointed Crown Emblem" width="64" height="64" />
</p>

# sovereign-tax-prep

[![CI](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/ci.yml/badge.svg)](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/ci.yml)
[![PR Gate](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/pr-gate.yml/badge.svg)](https://github.com/ShatteredSovereign/sovereign-tax-prep/actions/workflows/pr-gate.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Zero-dependency TypeScript US federal (`1040`, `1120-S`, `1065`, `1120`) and 50-state tax preparation engine, CLI (`stax`), and local Web UI — built for **Node.js**, **Grok Build**, standalone local use, and seamless bolting into `sovereign-accounting` via `sovereign.module.v1`.

## Standalone & Suite Bolt-In

- **100% Standalone**: Own CLI (`stax`), own local `127.0.0.1` Web UI, own user-chosen data directory, zero runtime dependencies, zero dependency on `sovereign-accounting`.
- **Suite Bolt-In (`sovereign.module.v1`)**: Exports `TAX_PREP_MODULE_MANIFEST` (`id: 'tax-prep'`, `moduleContractTag: 'sovereign.tax-prep.v1'`) with non-destructive storage under `<dataDir>/tax-prep/`.

## Locked Legal Boundary (Phase 1 IRS Software Developer Only)

- **Zero Telemetry / Zero PII Hosting**: All calculations, Form 8879 e-sign packets, and MeF XML envelopes are generated strictly on your local machine. Infinite Systems LLC never receives or stores taxpayer PII.
- **Transmission**: Plug into your CPA firm's own EFIN/transmitter or a licensed third-party MeF transmitter gateway via `MefTransmitterAdapter`.
- **Decoupled Clickwrap Terms & Pre-Filing Attestation**: `TERMS_VERSION` is hashed with SHA-256 independently of the app version (AS-IS MIT disclaimer, $0 liability cap, not tax/legal advice, B2B/CPA firm indemnification under Infinite Systems LLC), paired with an explicit pre-filing review attestation and an **IRC § 7216** warning whenever a cloud BYOK AI endpoint is configured.

## Core Capabilities

1. **Dual-Mode Filing**:
   - **DIY / Self-Prepared (no PTIN)**: IRS **Self-Select PIN** method (5-digit non-zero PIN + DOB + prior-year AGI/PIN or IP PIN).
   - **CPA / Paid Preparer (PTIN + EFIN)**: IRS **Practitioner PIN** method + **Form 8879 / 8878 / 8879-S / 8879-PE / 8879-CORP**.
2. **Versioned Year-Indexed Federal Packs**:
   - `2024` (`FINAL` — IRS Rev. Proc. 2023-34), `2025` (`FINAL` — IRS Rev. Proc. 2024-40), `2026` (`DRAFT`).
   - Form 1040 + Schedules 1, 2, 3, A, B, C, D, E, SE, Form 8949, Form 8995 (QBI), Form 8606, Form 4562 (bolted from `sovereign-fixed-assets`), LTCG/QDIV 0%/15%/20% worksheet, NIIT 3.8%, Additional Medicare 0.9%, CTC/ACTC, EITC, Saver's Credit.
   - Business returns: Form **1120-S** (+ Shareholder K-1s), **1065** (+ Partner K-1s & guaranteed payments), and **1120** (21% flat corporate tax + Schedule M-1).
3. **50-State + DC Plugin Architecture (`sovereign.state-tax.v1`)**:
   - **Wave 1 (Implemented in full)**: **Louisiana** (`IT-540` 2024 multi-bracket AND 2025 Act 11 flat 3% with $12,500/$25,000 standard deduction, `CIFT-620`, `IT-565`) + all **9 no-individual-income-tax states and their real business/franchise forms** (`TX` Franchise + PIR, `WA` B&O + Capital Gains, `TN` Franchise & Excise, `FL` F-1120, `NH` BPT & BET, `NV` Commerce Tax, `AK` Form 6000, `SD` Bank Franchise, `WY` Annual Report).
   - **Waves 2 & 3**: Complete 51-jurisdiction catalog with 2025 statutory metadata and zero-engine-change `registerStatePlugin()` hooks.
4. **Native IRS Pub 1345 E-Sign Engine**: SHA-256 document binding, chained audit trail, local in-person photo-ID verification, and pluggable remote KBA adapter enforcing the IRS 3-attempt KBA limit with automatic handwritten fallback.
5. **Phase 1 IRS MeF XML Generator & Validator**: Produces well-formed `<Return>` envelopes (`<ReturnHeader>` + `<ReturnData>`) with deterministic business-rule validation.
6. **Client Copy, Accountant/Preparer Copy & Print-Ready Paper File**: Plain-English Client Copy with `1040-V` voucher, Accountant Copy with line-by-line IRS citations and SALY carryforwards, and `@media print` HTML.

## Quick Start

```bash
npx stax --help
npx stax states
npx stax packs
npx stax compute ./return.json --state LA
npx stax mef ./return.json --software-id 12345678 --etin 54321 --efin 720001
npx stax ui --data-dir ./my-tax-data --port 4173
```

## Honest Limits & Known Gaps

- **ATS Certification Required Before Live IRS Production E-File**: Infinite Systems LLC must complete IRS Pub 3112 Software Developer registration, obtain production Software IDs, and pass IRS Assurance Testing System (ATS) scenarios before transmitting live returns.
- **Wave 2 & Wave 3 State Calculators**: 40 remaining income-tax states + DC are currently cataloged with 2025 statutory metadata and plugin hooks; full form-level calculators ship in Waves 2 & 3.
- **PDF Rendering**: Print-ready output is emitted as self-contained `@media print` HTML ready for browser/headless-Chromium print-to-PDF.
- **Compliance templates**: Engagement letters, IRC section 7216 consents, and the GLBA privacy notice are drafts for review by the firm and counsel, not legal advice. The consent gate is tamper-evident (SHA-256 hash chain), not tamper-proof against someone who can rewrite the whole ledger. A BYOK model router must call the gate itself before sending client data.

See [docs/BENCHMARK.md](docs/BENCHMARK.md) for reproducible throughput and memory measurements.

## License

MIT © 2026 Infinite Systems LLC (Tyler Tolbert)
