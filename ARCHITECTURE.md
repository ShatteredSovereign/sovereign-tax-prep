# Architecture

`sovereign-tax-prep` is a zero-dependency TypeScript tax preparation engine structured around Ousterhout deep modules and strict layer boundaries:

- `src/core/` — 100% pure deterministic primitives: integer-cent money math (`money.ts`), zero-LLM input sanitizer (`sanitizer.ts`), and typed errors (`errors.ts`). Zero filesystem or network I/O.
- `src/storage/` — Symlink-safe, path-contained atomic filesystem I/O (`fs-atomic.ts`, FM-006/FM-008/FM-031).
- `src/module/` — `sovereign.module.v1` (`sovereign.tax-prep.v1`) bolt-in manifest and standalone context adapter.
- `src/compliance/` — Decoupled `TERMS_VERSION` clickwrap acceptance, pre-filing review attestation, and IRC § 7216 cloud-BYOK disclosure warnings. `documents/` generates engagement letters, §7216 consents (verbatim Rev. Proc. 2013-14 §5.04 blocks pinned by SHA-256), and GLBA notices; `consent/` holds the append-only hash-chained consent ledger and the fail-closed Consent7216Gate (FM-C1 to FM-C7, FM-014). See `docs/COMPLIANCE_TEMPLATES.md`.
- `src/tax-packs/` — Versioned year-indexed federal packs (`2024` FINAL, `2025` FINAL, `2026` FINAL).
- `src/federal/` — Form 1040 (Schedules 1, 2, 3, A, B, C, D, E, SE, Forms 8949, 8995, 8606, 4562) and Business returns (1120-S, 1065, 1120).
- `src/states/` — 50-state + DC `sovereign.state-tax.v1` plugin architecture (Wave 1: LA + 9 no-income-tax states with business/franchise forms; Waves 2 & 3: cataloged with drop-in registration).
- `src/esign/` — Native IRS Pub 1345 tamper-evident Form 8879/8878/8879-S/8879-PE/8879-CORP e-sign engine with in-person photo-ID verification and 3-attempt KBA cap + handwritten fallback.
- `src/mef/` — Phase 1 IRS Software Developer MeF XML generator, business-rule validator, and `MefTransmitterAdapter` interface.
- `src/reports/` — Client Copy, Accountant/Preparer Copy (with IRS citations & SALY carryforwards), and print-ready HTML/PDF-ready output.
- `src/profile/` — Fail-closed canonical `sovereign.entity-profile.v1` reader/writer, Version-Invariant Exchange of unknown keys, TIN and account-number masking, and Form 1040 identity overlay.
- `src/support/` — Zero-PII Support Info, offline Ed25519 `SOV1` verification, embedded production public key, and tamper-evident `license-activation.json`.
- `src/workpapers/` — 3-tier Government Form drill-down, PY | Auto-Flow | Override | Delta | Final cross-foot workpapers, Form 1116 reconciliation, payer templates, Oil & Gas LOS mapping, and live-formula binder export.
- `src/cli/` & `src/ui/` — Standalone `stax` CLI and local `127.0.0.1` Web UI, including `stax license` and CSRF-protected `/api/license`.
