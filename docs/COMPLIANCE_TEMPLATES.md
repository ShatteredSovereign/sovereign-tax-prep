# Compliance Documents and the IRC §7216 Consent Gate

`sovereign-tax-prep` generates ready-to-sign CPA engagement letters, separate IRC §7216 consents, and the annual GLBA / FTC Safeguards Rule privacy notice, and it enforces a fail-closed `Consent7216Gate` before any third-party, cloud, or BYOK AI service may receive taxpayer return information.

These are drafting aids. They are **not legal advice**. Every template is marked for CPA / counsel review, and the open review items at the end of this document still need a decision.

## What is generated

| Document | Command | Notes |
|---|---|---|
| Individual Form 1040 engagement letter | `stax compliance engagement` (`kind: individual-1040`) | AICPA SSTS (2024 revision), including SSTS 1.3 Data Protection and SSTS 1.4 Reliance on Tools, plus Circular 230 language. |
| Business / entity engagement letter | `stax compliance engagement` (`kind: business-entity`) | Entity, authorized signer, and entity return scope. |
| Bookkeeping / CAS + payroll engagement letter | `stax compliance engagement` (`kind: cas-payroll`) | Optional BYOK AI pass-through cost disclosure. Estimates are labeled as estimates; only provider-reported amounts are labeled as reported (FM-C7). |
| IRC §7216 Consent to Disclose / Consent to Use | `stax compliance consent` | Mandatory Rev. Proc. 2013-14 §5.04 statements inserted verbatim, including the TIGTA reporting line, offshore statements when applicable, and the cloud BYOK AI consent language. |
| GLBA simplified privacy notice | `stax compliance glba` | Refused with `FULL_NOTICE_REQUIRED` when the firm shares beyond the GLBA exceptions, because a simplified notice would then be misleading. |

Formats: `markdown`, printable `html`, plain `text`, and `pdf` (US Letter, 12-pt Courier at 10 characters per inch, 0.75-inch margins). PDF output requires `--out <file>`.

An engagement letter never contains a §7216 consent signature block. Signing an engagement letter is recorded separately (`accept-engagement`) and never counts as §7216 consent (FM-C2).

## Consent rules enforced

- Mandatory statutory text is locked in code and pinned by SHA-256. Generation and gate evaluation both re-verify it, so an edited mandatory paragraph is rejected (`mandatory-language-mismatch`, FM-C1).
- Duration: an explicit end date, otherwise one year from the signature date (Treas. Reg. §301.7216-3(b)(5)). Expiry is inclusive: a consent is valid through its `expiresOn` date (FM-C3).
- Conditioning: a consent may not condition tax preparation on signing, except the narrow preparation-or-auxiliary disclosure exception. Bundled or coerced consent is refused at generation.
- Disclose and use are separate consents. A Consent to Use never authorizes a disclosure.
- Offshore: an unmasked SSN disclosed offshore requires a safeguard attestation; otherwise the gate denies `ssn-offshore-blocked`.
- Joint returns (a spouse is named) require the spouse's signature.
- Local-only processing (deterministic rules, or `ollama-local` on a loopback host: `127.0.0.1`, `::1`, `localhost`) needs no consent. A remote endpoint labeled local is treated as cloud (FM-C4).
- Every recipient, including downstream providers behind a router such as OpenRouter, must be named on the consent (FM-C5).
- A copy must have been provided to the taxpayer (`copyProvidedToTaxpayer`), which is the strict default.

## Ledger and audit trail

Signed consents, revocations, and engagement acceptances are appended to `<dataDir>/compliance/consent-ledger.jsonl`. Records are never edited; a revocation is a new entry. Each entry is linked by a SHA-256 hash chain. The exact displayed consent text is stored beside the record and bound by `displayedTextSha256`:

- Editing the stored text is reported as `altered-consent-text`.
- Editing record fields, reordering, or deleting entries breaks the chain and is reported as `record-integrity-failure`.

Gate decisions are appended to `<dataDir>/compliance/gate-audit.jsonl` with request metadata only (no return figures).

The hash chain is tamper-evident, not tamper-proof: someone who can rewrite the whole ledger file can recompute the chain. Keep the data directory access-controlled and back it up.

## CLI

```text
stax compliance engagement --input <letter.json> [--format markdown|html|text|pdf] [--out <file>]
stax compliance consent    --input <consent.json> [--format markdown|html|text|pdf] [--out <file>]
stax compliance glba       --input <notice.json>  [--format markdown|html|text|pdf] [--out <file>]
stax compliance record     --data-dir <dir> --input <signed-consent.json>
stax compliance revoke     --data-dir <dir> --input <revocation.json>
stax compliance accept-engagement --data-dir <dir> --input <acceptance.json>
stax compliance status     --data-dir <dir> --firm <firmId> [--client <clientId>] [--now <iso>]
stax compliance gate       --data-dir <dir> --input <gate-request.json>   (exit 3 when denied)
stax compliance providers
```

## Local API and UI

The local `127.0.0.1` Web UI serves:

- `POST /api/compliance/engagement`, `POST /api/compliance/consent`, `POST /api/compliance/glba`
- `POST /api/compliance/consents/record`, `POST /api/compliance/consents/revoke`, `POST /api/compliance/engagement/accept`
- `GET /api/compliance/consents?firmId=...&clientId=...&now=...`
- `POST /api/compliance/gate`, `GET /api/compliance/providers`

The Compliance panel generates drafts, lists consent status, and checks the cloud AI gate. It never signs a consent and never marks one as signed.

## Failure-Mode Registry

| ID | Failure class | What could slip through | Invariant | Permanent check |
|---|---|---|---|---|
| FM-C1 | Verbatim drift | A template edit changes mandatory §7216 language | Mandatory blocks are byte-exact | Pinned SHA-256 test plus post-render verification |
| FM-C2 | Consent confusion | An engagement-letter signature is treated as §7216 consent | Separate documents and records | Test A24; engagement letters contain no §7216 signature lines |
| FM-C3 | Expiry | An expired consent still allows cloud disclosure | Deny after expiry; expiry date inclusive | Tests A2–A4 |
| FM-C4 | Local spoofing | A remote endpoint labeled local bypasses the gate | Local means a loopback endpoint | Test A20 |
| FM-C5 | Recipient gap | A downstream provider behind a router is not named | Every recipient is named | Test A11 |
| FM-C6 | Layout | PDF text under 12 pt or over 12 cpi | Rev. Proc. 2013-14 formatting | PDF layout tests |
| FM-C7 | Cost disclosure | Estimated API costs shown as verified charges | Estimates labeled as estimates | Template test |
| FM-014 | Prototype pollution | `__proto__`, `constructor`, or `prototype` keys in inputs or ledger lines | Hostile keys rejected | Adversarial input and ledger tests |

## Limits

- The gate is a library, CLI, and API check. A BYOK model router must call `evaluateConsent7216Gate` before sending client data; this repository does not itself make cloud AI calls.
- Electronic-signature capture records the method and signer-entered data supplied by the caller. It does not verify identity.
- Templates follow the sources compiled for this feature (Rev. Proc. 2013-14, Treas. Reg. §301.7216-3, AICPA SSTS 2024, Circular 230, GLBA / FTC Safeguards Rule). They have not been reviewed by counsel.

## Open review items (CPA / counsel)

1. Confirm the conservative position that any cloud BYOK AI disclosure of taxpayer return information requires §7216 consent.
2. Decide whether both spouses must sign joint-return consents (currently required).
3. Decide whether `copyProvidedToTaxpayer` stays a hard gate (currently required) or becomes a warning.
4. Confirm whether a footer consent ID or page numbers are acceptable on consent pages.
5. Confirm the approach for listing downstream recipients behind OpenRouter.
