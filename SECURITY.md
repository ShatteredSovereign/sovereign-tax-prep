# Security Policy

## Phase 1 IRS Software Developer Boundary
`sovereign-tax-prep` runs 100% locally with zero telemetry. Infinite Systems LLC never collects, hosts, or transmits taxpayer PII. Electronic filing transmission happens strictly through a CPA firm's own EFIN/transmitter or a licensed third-party MeF transmitter gateway configured by the user.

## IRC § 7216 Guardrail
If a user configures a third-party cloud BYOK AI endpoint, `evaluateIrc7216Warning()` emits a high-severity IRC § 7216 / 26 CFR § 301.7216-1 disclosure warning. Local loopback endpoints (`127.0.0.1` / `localhost`) trigger no external disclosure warning.

## Reporting a Vulnerability
Open a GitHub Security Advisory at https://github.com/ShatteredSovereign/sovereign-tax-prep/security/advisories/new. Do not include real SSNs, EINs, or taxpayer PII in reports.
