# Changelog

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
