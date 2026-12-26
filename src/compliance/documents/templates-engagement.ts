/**
 * CPA engagement letter templates (AICPA SSTS Nos. 1-4, effective Jan 1, 2024, incl. SSTS 1.3 Data
 * Protection and SSTS 1.4 Reliance on Tools; Circular 230). Drafts for firm review by counsel or the
 * firm's malpractice carrier before adoption. Section 7216 consents are never part of these letters.
 */

/** Template version stamped on every generated engagement letter. */
export const ENGAGEMENT_TEMPLATE_VERSION = '2026-12-25.1';

const HEADER = `{{firmName}}
{{#if hasFirmAddress}}{{firmAddress}}
{{/if}}
{{engagementDate}}

`;

const STANDARDS_INDIVIDUAL = `### 4. Professional standards, reliance, and prior-year errors

We will perform this engagement under the AICPA Statements on Standards for Tax Services and, where applicable, Treasury Department Circular 230.

- We may rely in good faith on information you provide without verification, but we will not ignore information that appears incorrect, incomplete, or inconsistent (SSTS 2.3; Circular 230 §10.34(d)).
- If we become aware of an error in a previously filed return, a failure to file a required return, or an error in a return under examination, we will tell you and advise you of the possible consequences and corrective steps. We will not tell a taxing authority about an error without your permission unless the law requires it. If you do not correct a prior-year error, we may consider withdrawing from this engagement (SSTS 1.2; Circular 230 §10.21).
- We will tell you about penalties that are reasonably likely to apply to a position on your return and about any opportunity to avoid them through disclosure (Circular 230 §10.34(c); SSTS 2.1.7).
- Tax positions must meet the applicable standards. We will not sign a return that reports a position lacking the required support.
- Any advice we give reflects our professional judgment based on the facts as we understand them and the law in effect on the date of the advice. Later changes in facts or law may affect that advice (SSTS 3.1.11).
`;

const COST_INDIVIDUAL = `{{#if apiCostPassthrough}}
**Pass-through technology costs.** Our fees may include pass-through charges for third-party AI or API usage related to your engagement, estimated at {{apiCostEstimate}}. {{costBasisSentence}} They are not verified provider invoices. We will identify estimated amounts as estimates on your bill.
{{/if}}`;

const COST_OTHER = `{{#if apiCostPassthrough}}
**Pass-through technology costs.** Pass-through AI or API charges related to this engagement are estimated at {{apiCostEstimate}}. {{costBasisSentence}} They are not verified provider invoices, and estimated amounts will be labeled as estimates.
{{/if}}`;

const FEES_LINE = `Our fee is based on {{feeStructure}}. {{#if retainerAmount}}A retainer of {{retainerAmount}} is requested.{{/if}} {{paymentTerms}}`;

const SIGN_OFF = `
Sincerely,

{{firmName}}

{{signerName}}, {{signerTitle}}
`;

/** Template 1: Individual Tax Return Engagement Letter (Form 1040 + state). */
export const ENGAGEMENT_1040_TEMPLATE = HEADER + `{{clientName}}{{#if spouseName}} and {{spouseName}}{{/if}}
{{#if hasClientAddress}}{{clientAddress}}
{{/if}}
**Re: Engagement to prepare {{taxYear}} individual income tax returns**

Dear {{clientName}}{{#if spouseName}} and {{spouseName}}{{/if}}:

Thank you for choosing {{firmName}}. This letter confirms the terms of our engagement.

### 1. Scope of services

We will prepare your {{taxYear}} U.S. Individual Income Tax Return (Form 1040{{#if formVariant}} or {{formVariant}}{{/if}}) and the following state or local returns: {{stateReturns}}.
{{#if includeEstimates}}
We will also prepare {{taxYearPlusOne}} estimated tax vouchers based on the information available when we prepare your return.
{{/if}}
Our work will be based on information you provide and on applicable law in effect when we prepare the returns. We will not audit, review, compile, or otherwise verify the information you provide. We may rely in good faith on information you or third parties furnish without verification, but we will ask questions if information appears incorrect, incomplete, or inconsistent.

### 2. Services not included unless separately agreed in writing

Unless this letter or a separate written agreement says otherwise, our engagement does **not** include:

- Audits, reviews, compilations, or other attest services.
- {{#if includeFbar}}Preparation of FinCEN Form 114 (FBAR), which you have asked us to include.{{else}}Preparation of FinCEN Form 114, Report of Foreign Bank and Financial Accounts (FBAR).{{/if}}
- {{#if includeBoi}}Beneficial ownership information reporting, which you have asked us to include.{{else}}Beneficial ownership information (BOI) reporting.{{/if}}
- Gift, estate, trust, payroll, or information returns.
- Tax planning, amended returns, or responses to IRS or state notices.
- {{#if includeRepresentation}}Representation before the IRS or a state tax authority, which you have asked us to include under a separate scope.{{else}}Representation before the IRS or any state tax authority, including audits and appeals.{{/if}}
- Bookkeeping or reconstruction of records.

If you want any of these services, please tell us so we can agree on scope and fees in writing.

### 3. Your responsibilities

You are responsible for the accuracy and completeness of your returns. Please:

- Provide complete and accurate information and documents by {{documentDueDate}}, including Forms W-2, 1099, K-1, brokerage statements, records of income, deductions, credits, digital asset transactions, foreign accounts, and estimated tax payments.
- Answer all questions on the returns, including questions about foreign accounts and digital assets.
- Keep records that support the items reported on your returns.
- Review the completed returns carefully before signing, including names, identifying numbers, income, deductions, bank routing and account numbers for direct deposit or withdrawal, and refund or balance-due amounts.
- Pay any tax, penalties, and interest due.

If you give us estimates because records are missing, we may use them if they are reasonable, and we will tell you that records should support the amounts reported.

` + STANDARDS_INDIVIDUAL + `
### 5. Electronic filing and Form 8879

Unless you tell us otherwise, we will file your returns electronically. Before we transmit an electronically filed individual return, you (and your spouse, if filing jointly) must review the return and sign **IRS Form 8879, IRS e-file Signature Authorization**, and any state e-file authorization that applies. We must receive the signed Form 8879 before transmitting. We keep Form 8879 for at least 3 years from the return due date or IRS received date, whichever is later, and do not send it to the IRS unless the IRS asks for it. You will receive a copy of your returns for your records.

We are not responsible for penalties or interest caused by late delivery of your signed authorization or documents.

### 6. Tools, software, and artificial intelligence

We use tax software and may use other tools, including artificial intelligence tools, to help prepare and review your returns. Under AICPA SSTS section 1.4, we remain responsible for our work product and exercise professional judgment when relying on any tool. A tool does not replace our review.

{{#if cloudAiEnabled}}Some AI tools send information to third-party cloud providers using our own provider accounts ("bring your own key"). Federal law (IRC §7216) restricts disclosure of your tax return information. We will not send your tax return information to a cloud AI provider unless you have signed a separate **Consent to Disclose Tax Return Information** that names the provider(s) and purpose. You are not required to sign that consent to engage our tax preparation services, and we can prepare your return using local-only processing. Where practical, we mask Social Security numbers, taxpayer identification numbers, bank account numbers, and dates of birth before any cloud processing.{{else}}For this engagement, we will process your tax return information using software and tools that run locally, without sending your tax return information to a cloud AI provider. If that changes, we will ask for your separate written consent before any disclosure.{{/if}}
` + COST_INDIVIDUAL + `
### 7. Confidentiality and privacy

We protect your information as required by law and professional standards, including IRC §7216, the Gramm-Leach-Bliley Act, and the FTC Safeguards Rule (SSTS 1.3, Data Protection). Our privacy notice is enclosed or available on request. Please send documents through {{portalName}} or another encrypted method we provide, and do not send Social Security numbers or full account numbers by unencrypted email.

Any consent to disclose or use your tax return information for purposes other than preparing and filing your returns will be requested on a separate consent form.

### 8. Records

You should keep your records and copies of your returns. We keep our engagement records for {{retentionYears}} years, after which we may destroy them. Our workpapers are our property. We will provide copies of your returns and documents you gave us on request, subject to outstanding fees where permitted by law and professional rules.

### 9. Fees

Our fee is based on {{feeStructure}}. {{#if retainerAmount}}We ask for a retainer of {{retainerAmount}}, which will be applied to your final bill.{{/if}} {{paymentTerms}} Fees for services outside this scope will be agreed separately.

### 10. Termination

Either of us may end this engagement in writing. You are responsible for fees for work performed through the termination date.

### 11. Acceptance

If these terms are acceptable, please sign and return a copy of this letter. Please keep a copy for your records.
` + SIGN_OFF + `
**Accepted:**

Signature: ______________________________  {{clientName}}  Date: ______________
{{#if spouseName}}
Signature: ______________________________  {{spouseName}}  Date: ______________
{{/if}}
Attachments: Privacy Notice{{#if cloudAiEnabled}}; Consent to Disclose Tax Return Information (Cloud AI), provided separately{{/if}}
`;

/** Template 2: Business / Entity Tax Return Engagement Letter. */
export const ENGAGEMENT_ENTITY_TEMPLATE = HEADER + `{{authorizedSignerName}}, {{authorizedSignerTitle}}
{{entityName}}
{{#if hasClientAddress}}{{clientAddress}}
{{/if}}
**Re: Engagement to prepare {{taxYear}} business tax returns for {{entityName}}**

Dear {{authorizedSignerName}}:

This letter confirms the terms on which {{firmName}} will prepare tax returns for {{entityName}} ({{entityType}}).

### 1. Scope of services

{{#if scheduleC}}We will prepare the Schedule C (and related schedules) reporting the business activity of {{clientName}} as part of the {{taxYear}} Form 1040. The Individual Tax Return Engagement Letter also applies to that return.

{{/if}}{{#if form1120}}We will prepare the {{taxYear}} U.S. Corporation Income Tax Return (Form 1120).

{{/if}}{{#if form1120S}}We will prepare the {{taxYear}} U.S. Income Tax Return for an S Corporation (Form 1120-S), including Schedules K-1 for shareholders.

{{/if}}{{#if form1065}}We will prepare the {{taxYear}} U.S. Return of Partnership Income (Form 1065), including Schedules K-1 for partners.

{{/if}}State or local returns in scope: {{stateReturns}}.

Our work is based on information you provide and applicable law in effect when we prepare the returns. We will not audit, review, compile, or verify the financial information or records you provide.

### 2. Services not included unless separately agreed in writing

- Audits, reviews, compilations, or other attest services.
- {{#if includeBoi}}Beneficial ownership information reporting, which you have asked us to include.{{else}}Beneficial ownership information (BOI) reporting.{{/if}}
- {{#if includeFbar}}FBAR filings, which you have asked us to include.{{else}}FinCEN Form 114 (FBAR) filings for the entity or its owners.{{/if}}
- Payroll tax returns, sales and use tax returns, franchise or annual reports, information returns (Forms 1099, W-2), and property tax renditions.
- Bookkeeping, financial statement preparation, tax planning, amended returns, elections requiring separate filings, and responses to notices.
- {{#if includeRepresentation}}Representation before taxing authorities under a separate scope.{{else}}Representation before the IRS or any state tax authority.{{/if}}
- Owner-level individual returns, unless separately engaged.

### 3. Your responsibilities

{{entityName}} is responsible for the accuracy and completeness of its returns and for maintaining adequate books and records. Please provide, by {{documentDueDate}}, the year-end trial balance, general ledger, financial statements, bank and loan statements, fixed asset and depreciation records, payroll summaries, ownership and capital account information, prior-year returns, and other requested documents. Tell us about changes in ownership, accounting methods, related-party transactions, foreign activity, and digital asset transactions.

The authorized signer should review the returns, including Schedules K-1, before signing.

### 4. Professional standards, reliance, and prior-year errors

We will perform this engagement under the AICPA Statements on Standards for Tax Services and, where applicable, Circular 230. We may rely in good faith on information you provide without verification, but we will inquire if it appears incorrect, incomplete, or inconsistent (SSTS 2.3; Circular 230 §10.34(d)). If we discover an error in a previously filed return or a failure to file, we will inform you and advise on consequences and corrections, and we will not inform a taxing authority without your permission unless required by law (SSTS 1.2; Circular 230 §10.21). We will inform you of penalties reasonably likely to apply and any opportunity to avoid them by disclosure (Circular 230 §10.34(c)). Advice reflects our judgment based on the facts and law as of the advice date (SSTS 3.1.11).

### 5. Electronic filing authorization

Unless you tell us otherwise, we will file electronically. Before transmission, an authorized signer must review the return and sign the applicable e-file authorization, such as **Form 8879-CORP** (corporations), **Form 8879-PE** (partnerships), or **Form 8879** (for an individual reporting Schedule C), and any state authorization. We must receive the signed authorization before transmitting and will retain it as required.

### 6. Tools, software, and artificial intelligence

We use tax software and may use other tools, including artificial intelligence. Under AICPA SSTS section 1.4, we remain responsible for our work product and exercise professional judgment when relying on any tool.

{{#if cloudAiEnabled}}We will not disclose {{entityName}}'s tax return information to a third-party cloud AI provider unless an authorized signer has signed a separate consent to disclose that names the provider(s) and purpose. {{entityName}} is not required to sign that consent to engage our preparation services.{{else}}We will process {{entityName}}'s tax return information locally, without sending it to a cloud AI provider, unless an authorized signer gives separate written consent.{{/if}}
` + COST_OTHER + `
### 7. Confidentiality, privacy, and records

We protect your information as required by IRC §7216, the Gramm-Leach-Bliley Act where applicable, the FTC Safeguards Rule, and professional standards (SSTS 1.3, Data Protection). Please use {{portalName}} or another encrypted method to send records. We keep engagement records for {{retentionYears}} years. Our workpapers are our property.

### 8. Fees

` + FEES_LINE + `

### 9. Acceptance

Please sign and return a copy of this letter if the terms are acceptable.
` + SIGN_OFF + `
**Accepted for {{entityName}}:**

Signature: ______________________________  Name: {{authorizedSignerName}}  Title: {{authorizedSignerTitle}}  Date: ______________
`;

/** Template 3: Bookkeeping / Client Accounting Services (CAS) & Payroll Engagement Letter. */
export const ENGAGEMENT_CAS_PAYROLL_TEMPLATE = HEADER + `{{clientName}}
{{#if hasClientAddress}}{{clientAddress}}
{{/if}}
**Re: {{#if bookkeeping}}Bookkeeping / client accounting services{{/if}}{{#if payroll}}{{#if bookkeeping}} and {{/if}}payroll services{{/if}} for {{periodDescription}}**

Dear {{clientName}}:

This letter confirms the terms of our engagement.

### 1. Scope of services

{{#if bookkeeping}}We will perform the following bookkeeping / client accounting services: {{bookkeepingScope}} (for example, recording transactions from source documents or bank and card feeds you provide, reconciling accounts, and preparing periodic internal financial reports for management).

{{/if}}{{#if payroll}}We will perform the following payroll services: {{payrollScope}} (for example, calculating payroll from hours and pay rates you provide, and preparing payroll registers).

{{/if}}These services are **not** an audit, review, or compilation under AICPA attestation or accounting and review standards, and we will not express an opinion or any assurance on financial information. Reports are intended for management use{{#if thirdPartyUse}} and {{thirdPartyUse}}{{/if}}.

### 2. Services not included unless separately agreed in writing

- Preparation of income tax returns, payroll tax returns, or information returns.
- {{#if includeBoi}}BOI reporting, which you have asked us to include.{{else}}Beneficial ownership information (BOI) reporting.{{/if}}
- Sales tax filings, annual reports, and representation before taxing authorities.
- Detection of fraud, theft, or illegal acts. Our procedures are not designed to detect them, although we will tell you if we notice something that appears improper.
- Paying bills, signing checks, or moving money on your behalf, unless separately authorized in writing with appropriate controls.

### 3. Your responsibilities

You are responsible for your books, records, internal controls, and the accuracy of information you provide, including employee classifications, hours, pay rates, and bank and card activity. You are responsible for approving transactions, reports, and payroll before submission or payment, and for filing and paying your own taxes unless we have separately agreed in writing to do so.

### 4. Professional standards

We will perform this engagement under applicable AICPA professional standards, including the Statements on Standards for Tax Services where tax services are involved. If we become aware of an error in a previously filed return or a failure to file, we will inform you (SSTS 1.2; Circular 230 §10.21 where applicable).

### 5. Tools, software, and artificial intelligence

We may use accounting software, document extraction tools, and artificial intelligence tools to process records. Under AICPA SSTS section 1.4, we remain responsible for our work product and review tool output using professional judgment. Documents you provide are screened by automated checks before processing.
{{#if cloudAiEnabled}}
If we propose to send your information to a third-party cloud AI provider, we will first confirm whether the information is tax return information protected by IRC §7216 and, where consent is required, obtain your separate written consent naming the provider(s) and purpose.
{{/if}}` + COST_OTHER + `
### 6. Confidentiality, privacy, security, and records

We safeguard your information under our written information security plan, the FTC Safeguards Rule where applicable, and professional standards (SSTS 1.3, Data Protection). Please send records through {{portalName}} or another encrypted method. Do not send full bank account numbers or Social Security numbers by unencrypted email. We keep engagement records for {{retentionYears}} years. You should keep your own records as required by law.

### 7. Fees

` + FEES_LINE + `

### 8. Termination

Either of us may end this engagement in writing. You are responsible for fees for work performed through the termination date.

### 9. Acceptance

Please sign and return a copy of this letter if the terms are acceptable.
` + SIGN_OFF + `
**Accepted:**

Signature: ______________________________  Name: {{clientName}}  Title (if entity): ______________  Date: ______________
`;

// IRC section 7216 consent templates and the GLBA simplified privacy notice template.
// Mandatory Rev. Proc. 2013-14 section 5.04 statements are inserted only through locked
// {{>BLOCK}} tokens resolved from verbatim.ts, never written into these template bodies (FM-C1).

/** Template version stamped on every generated consent. */
export const CONSENT_TEMPLATE_VERSION = '2026-12-25.1';

/** Template version stamped on every generated privacy notice. */
export const GLBA_TEMPLATE_VERSION = '2026-12-25.1';

const CONSENT_HEAD = `**{{consentTitle}}**
{{#if cloudAi}}**Use of Third-Party Cloud AI Services (Bring-Your-Own-Key)**
{{/if}}
Preparer: {{firmName}}
Taxpayer: {{taxpayerName}}{{#if spouseName}} and {{spouseName}}{{/if}}
Tax year(s): {{taxYears}}
Consent ID: {{consentId}}

{{>MANDATORY_P1}}

{{>MANDATORY_P2}}

`;

const CONSENT_SIGN = `
{{#if electronic}}Electronic signature: type your full name, or type the PIN assigned to you, to sign. Your name or PIN is not filled in for you. Enter the date yourself.{{/if}}{{#unless electronic}}Signature of {{signerLabel}}: ______________________________  Date: ______________

{{#if spouseName}}Signature of spouse: ______________________________  Date: ______________{{/if}}{{/unless}}
{{#if electronic}}
Signature of {{signerLabel}} (typed): ______________________________  Date (entered by signer): ______________
{{#if spouseName}}
Signature of spouse (typed): ______________________________  Date (entered by signer): ______________
{{/if}}{{/if}}
{{#if nonIndividualSigner}}
Title: {{authorizedSignerTitle}}
{{/if}}
You may print or save a copy of this consent for your records at the time you sign it.

{{>TIGTA}}
`;

/** Consent to Disclose template (Rev. Proc. 2013-14 section 5.04(1)(a) or (b)). */
export const CONSENT_DISCLOSE_TEMPLATE = CONSENT_HEAD + `**Recipient(s):** {{recipientList}}

**Tax return information to be disclosed:** {{informationDescription}}

**Purpose of disclosure:** {{purposeDescription}}
{{#if selections}}
{{selectionLines}}
{{/if}}{{#unless selections}}
[ ] I, {{taxpayerName}}, authorize {{firmName}} to disclose the tax return information described above to {{recipientList}} for the purpose described above.
{{/unless}}{{#if offerUnmaskedSsn}}
[ ] (Optional) I authorize {{firmName}} to include unmasked Social Security numbers or taxpayer identification numbers in the information described above.
{{/if}}{{#if entireReturn}}
This consent authorizes disclosure of your entire tax return. You may request a more limited disclosure of tax return information as you may direct.
{{/if}}{{#if offshoreStatement}}
{{>OFFSHORE}}
{{/if}}
{{durationSentence}}
` + CONSENT_SIGN;

/** Consent to Use template (Rev. Proc. 2013-14 section 5.04(1)(c)). */
export const CONSENT_USE_TEMPLATE = CONSENT_HEAD + `**Tax return information to be used:** {{informationDescription}}

**Particular use authorized:** {{purposeDescription}}
{{#if selections}}
{{selectionLines}}
{{/if}}{{#unless selections}}
[ ] I, {{taxpayerName}}, authorize {{firmName}} to use the tax return information described above for the particular use described above.
{{/unless}}
{{durationSentence}}
` + CONSENT_SIGN;

/** GLBA simplified annual/initial privacy notice (16 C.F.R. section 313.6(c)(5)). */
export const GLBA_NOTICE_TEMPLATE = `**{{firmName}}**
**Client Privacy Notice**
{{noticeYear}} {{noticeKind}} Notice

**Why we are sending this notice**

Federal law requires us to tell you how we collect, share, and protect your personal information.

**What we collect**

We collect nonpublic personal information about you from:

- You, on applications, organizers, questionnaires, and other forms, and in conversations, email, and portal uploads. This may include your name, address, Social Security number or taxpayer identification number, date of birth, income, assets, deductions, and bank account information.
- Your transactions with us, such as the tax returns we prepare and the services we provide.
- Third parties, such as employers, financial institutions, partnerships, S corporations, trusts, and prior preparers, when they provide information for your tax matters.

**What we share**

We do not disclose nonpublic personal information about our clients or former clients to affiliates or nonaffiliated third parties, except as permitted by law.

We may disclose information to other nonaffiliated companies for our everyday business purposes, such as to process transactions, maintain accounts, respond to court orders and legal investigations, or as otherwise permitted by law. We may also disclose information to the IRS and state tax authorities when we prepare and file your returns as you authorize, and to service providers that help us operate our practice and are required to protect your information.

Federal law (Internal Revenue Code §7216) separately restricts how tax return preparers may disclose or use tax return information. If we ever want to disclose or use your tax return information for purposes other than preparing and filing your return, and the law does not otherwise permit it, we will ask for your signed written consent first. You are not required to give that consent to use our tax preparation services.
{{#if cloudAiUsed}}
If you sign a separate consent allowing us to disclose tax return information to a named third-party cloud artificial intelligence provider, we will disclose only what that consent allows, for the purpose and time it states.
{{/if}}
**How we protect your information**

Only our personnel and authorized service providers who need your information to provide services to you are authorized to access it. We maintain physical, electronic, and procedural safeguards that comply with federal standards to protect your nonpublic personal information, under our written information security plan.

**Questions**

If you have questions about this notice, contact {{firmName}} at {{firmEmail}}{{#if firmPhone}} or {{firmPhone}}{{/if}}.
`;
