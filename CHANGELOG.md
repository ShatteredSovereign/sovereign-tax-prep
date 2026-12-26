# Changelog

## Unreleased — 2026-12-26

- `stax override-support-package` (CLI and local Web UI) now reports the same short build SHA as `stax support-info` via the shared `build-sha.ts` helper, instead of the hardcoded `build: local` placeholder.
- npm package contents: the published tarball now includes `CHANGELOG.md` and `SECURITY.md` alongside `README.md` and `LICENSE`, and explicitly excludes source maps (`*.map`) and `*.tsbuildinfo` build metadata. `tsconfig.build.json` no longer emits source or declaration maps.
- Zero-PII Support Info: `support-info [--json] [--license-file <path> --public-key-file <path>]` prints app, exact package version, short build SHA, tax/rules pack version, entitlement tier, license type, entitled-through date, and OS/arch/Node only. The local Web UI gains a collapsed **Support Info** panel with **Copy Support Info** and an `mailto:support@infinitesystems.org` link carrying only that header. No telemetry, no network calls.
- Offline Ed25519 license entitlement support (`src/support/licensing.ts`): verifies `SOV1.<payload>.<signature>` keys and reads `license_type`, `entitled_through`, and `snapshot_branch`; `isVersionEntitled(releaseDate, releaseSemver, entitlement)` allows releases dated on or before `entitled_through` plus critical patches on the same `major.minor` branch. The account email inside a signed key is never copied into Support Info.
- Busy-season deadline & extension tracker (src/deadlines/): deterministic federal and Louisiana statutory deadlines with weekend and DC Emancipation Day adjustments, workflow stages, missing-document checklists with blocker counts, signing partner / preparer / reviewer ownership chain, partner review queue, overdue and due-soon risk buckets, and Form 4868 / 7004 / LA R-2868 extension draft payloads in integer cents.
- Zero-SaaS client e-signature packets (src/esign/packet-engine.ts, preflight.ts, verify.ts): document-hash-bound packets for Form 8879, engagement letters, IRC 7216 consents, and LA IT-8453; ESIGN/UETA consent capture; hash-chained signature certificates; fail-closed verification on document alteration, missing required signer (spouse on joint returns), expiry, and revocation; e-file signature preflight. The legacy boolean verifyEsignPacket(packet) behavior is preserved.
- CLI: stax deadlines and stax esign subcommands. Added bounded, symlink-safe readSafeBytesOrNull.
- Hostile-review fixes: joint packets must declare a spouse slot; certificate signer names must match the declared slot; null or duplicate certificates fail verification closed instead of throwing.

## 0.1.0 — 2026-12-25
- Initial standalone & `sovereign.module.v1` (`sovereign.tax-prep.v1`) release.
- Dual-mode DIY (IRS Self-Select PIN) and CPA (PTIN + EFIN + Practitioner PIN + Form 8879) filing engine.
- Versioned federal tax packs: 2024 (`FINAL`), 2025 (`FINAL`), and 2026 (`DRAFT`).
- Form 1040 (Schedules 1, 2, 3, A, B, C, D, E, SE, Form 8949, Form 8995 QBI, Form 8606, Form 4562 bolt-in) + Business Form 1120-S, 1065, 1120 calculators.
- 50-state + DC plugin architecture (`sovereign.state-tax.v1`) with Wave 1 implemented in full (LA IT-540 2024 & 2025 Act 11 flat 3%, CIFT-620, IT-565 + all 9 no-income-tax states and their business/franchise returns).
- Native IRS Pub 1345 tamper-evident Form 8879/8878/8879-S/8879-PE/8879-CORP e-sign engine with in-person photo-ID verification and 3-attempt KBA cap + handwritten fallback.
- Phase 1 IRS Software Developer MeF XML generator, business-rule validator, and pluggable Transmitter Adapter interface.
- Client Copy, Accountant/Preparer Copy (with IRS line citations & SALY carryforwards), and print-ready HTML/PDF-ready output.
- Standalone `stax` CLI and local `127.0.0.1` Web UI with decoupled `TERMS_VERSION` clickwrap gate.
- Compliance documents: ready-to-sign Markdown, printable HTML, plain text, and PDF drafts of the individual Form 1040, business/entity, and bookkeeping/CAS + payroll engagement letters (AICPA SSTS 2024 incl. SSTS 1.3 and 1.4, Circular 230), separate IRC section 7216 Consent to Disclose / Consent to Use forms with the verbatim Rev. Proc. 2013-14 section 5.04 statements, and the GLBA simplified privacy notice. Exposed through stax compliance, local API routes, and a Web UI panel.
- Fail-closed Consent7216Gate: cloud, third-party, or BYOK AI disclosure of taxpayer return information is denied unless an unexpired, signed, purpose-specific, recipient-specific section 7216 consent is on file. Records live in an append-only SHA-256 hash-chained ledger; engagement-letter acceptance never counts as consent. Drafts are for CPA / counsel review and are not legal advice. See docs/COMPLIANCE_TEMPLATES.md.
