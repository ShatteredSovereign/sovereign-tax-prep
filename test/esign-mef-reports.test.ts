import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeForm1040,
  computeForm1120S,
  createEsignPacket,
  dollars,
  generateAccountantCopy,
  generateClientCopy,
  generateMef1040Xml,
  generateMefBusinessXml,
  getStatePlugin,
  renderPrintableReturnHtml,
  runRemoteKbaAttempt,
  signInPersonWithPhotoId,
  transmitMefReturn,
  verifyEsignPacket,
  type Form1040Input,
  type KbaAdapter,
  type MefSoftwareConfig,
} from '../src/index.ts';

const MEF_CFG: MefSoftwareConfig = {
  softwareId: '12345678',
  softwareVersion: '0.1.0',
  etin: '54321',
  efin: '720001',
  mode: 'ATS',
};

const DIY_INPUT: Form1040Input = {
  taxYear: 2025,
  filingStatus: 'single',
  filingMode: 'diy',
  selfSelectPin: { method: 'self-select-pin', taxpayerPin: '12345', taxpayerDob: '1990-04-15', priorYearAgiCents: dollars(88_000) },
  taxpayer: { firstName: 'Tyler', lastName: 'Tolbert', ssn: '123-45-6789', dob: '1990-04-15', streetAddress: '100 Main St', city: 'Lake Charles', state: 'LA', zip: '70601' },
  w2s: [{ employerName: 'Firm', employerEin: '72-1234567', wagesCents: dollars(95_000), federalWithheldCents: dollars(14_500), socialSecurityWagesCents: dollars(95_000), medicareWagesCents: dollars(95_000) }],
};

describe('IRS Pub 1345 Form 8879 E-Sign, Phase 1 IRS MeF XML, and Client/Accountant Copies', () => {
  it('signs Form 8879 in person with photo ID, verifies seal, and detects tampering', () => {
    const packet = createEsignPacket({
      formType: '8879',
      taxYear: 2025,
      taxpayerName: 'Tyler Tolbert',
      preparerEfin: '720001',
      preparerName: 'Camus Castille, CPA',
      agiOrTotalIncomeCents: dollars(95_000),
      totalTaxCents: dollars(12_800),
      refundOrOwedCents: dollars(1_700),
      returnDocumentHash: 'a'.repeat(64),
    });
    assert.equal(verifyEsignPacket(packet), true);
    const signed = signInPersonWithPhotoId(packet, {
      photoId: { idType: 'drivers-license', issuingAuthority: 'Louisiana OMV', idLastFour: '4321', verifiedByPreparer: 'Camus Castille, CPA' },
      signatureText: '/s/ Tyler Tolbert',
    });
    assert.equal(signed.status, 'signed');
    assert.equal(signed.auditTrail.length, 2);
    assert.equal(verifyEsignPacket(signed), true);
    assert.equal(verifyEsignPacket({ ...signed, taxpayerName: 'Tampered' }), false);
    assert.throws(() => signInPersonWithPhotoId({ ...packet, taxpayerName: 'Tampered' }, {
      photoId: { idType: 'passport', issuingAuthority: 'US', idLastFour: '9999', verifiedByPreparer: 'CPA' },
      signatureText: '/s/ X',
    }), /tampered/);
  });

  it('enforces IRS Pub 1345 3-attempt KBA cap with automatic handwritten fallback and supports KBA pass', async () => {
    const failKba: KbaAdapter = {
      providerName: 'MockBureauKBA',
      verifyAnswers: () => Promise.resolve({ passed: false, providerName: 'MockBureauKBA', referenceId: 'ref-fail' }),
    };
    const passKba: KbaAdapter = {
      providerName: 'MockBureauKBA',
      verifyAnswers: () => Promise.resolve({ passed: true, providerName: 'MockBureauKBA', referenceId: 'ref-ok' }),
    };
    let pkt = createEsignPacket({
      formType: '8879-S',
      taxYear: 2025,
      taxpayerName: 'Tyler Tolbert',
      preparerEfin: '720001',
      preparerName: 'CPA',
      agiOrTotalIncomeCents: dollars(300_000),
      totalTaxCents: 0,
      refundOrOwedCents: 0,
      returnDocumentHash: 'b'.repeat(64),
    });

    const okSigned = await runRemoteKbaAttempt(pkt, passKba, { challengeId: 'c1', answers: ['A'] }, { signatureText: '/s/ Tyler', ipAddress: '198.51.100.1' });
    assert.equal(okSigned.status, 'signed');
    assert.equal(okSigned.verificationMethod, 'remote-kba');

    pkt = await runRemoteKbaAttempt(pkt, failKba, { challengeId: 'c1', answers: ['X'] }, { signatureText: '/s/ Tyler', ipAddress: '198.51.100.1' });
    assert.equal(pkt.status, 'kba-pending');
    pkt = await runRemoteKbaAttempt(pkt, failKba, { challengeId: 'c2', answers: ['X'] }, { signatureText: '/s/ Tyler', ipAddress: '198.51.100.1' });
    assert.equal(pkt.status, 'kba-pending');
    pkt = await runRemoteKbaAttempt(pkt, failKba, { challengeId: 'c3', answers: ['X'] }, { signatureText: '/s/ Tyler', ipAddress: '198.51.100.1' });
    assert.equal(pkt.status, 'handwritten-required');
    assert.equal(pkt.verificationMethod, 'handwritten-fallback');
    assert.equal(verifyEsignPacket(pkt), true);

    await assert.rejects(
      () => runRemoteKbaAttempt(pkt, passKba, { challengeId: 'c4', answers: ['A'] }, { signatureText: '/s/ Tyler', ipAddress: '198.51.100.1' }),
      /3-attempt KBA limit/,
    );
  });

  it('generates and validates Phase 1 IRS MeF XML for DIY, CPA, and Business returns', () => {
    const fed = computeForm1040(DIY_INPUT);
    const diyMef = generateMef1040Xml(DIY_INPUT, fed, MEF_CFG);
    assert.equal(diyMef.valid, true);
    assert.ok(diyMef.xml.includes('<SelfSelectPINGrp>'));
    assert.ok(diyMef.xml.includes('<SoftwareId>12345678</SoftwareId>'));
    assert.ok(diyMef.xml.includes('<IRS1040 documentId="IRS1040">'));

    const cpaInput: Form1040Input = {
      ...DIY_INPUT,
      filingMode: 'cpa',
      paidPreparer: {
        method: 'practitioner-pin',
        ptin: 'P12345678',
        efin: '720001',
        firmName: 'Childress & Castille, CPAs',
        firmEin: '72-1234567',
        preparerName: 'Camus Castille',
        firmPhone: '337-555-0100',
        firmAddress: 'Lake Charles, LA',
        practitionerPin: '54321',
      },
    };
    const cpaMef = generateMef1040Xml(cpaInput, computeForm1040(cpaInput), MEF_CFG);
    assert.equal(cpaMef.valid, true);
    assert.ok(cpaMef.xml.includes('<PractitionerPINGrp>'));
    assert.ok(cpaMef.xml.includes('<PTIN>P12345678</PTIN>'));

    // Invalid config & SSN should fail business rule validation
    const badMef = generateMef1040Xml(
      { ...DIY_INPUT, taxpayer: { ...DIY_INPUT.taxpayer, ssn: '000-00-0000' }, selfSelectPin: undefined },
      fed,
      { ...MEF_CFG, softwareId: 'bad', efin: '12', etin: '1' },
    );
    assert.equal(badMef.valid, false);
    assert.ok(badMef.issues.length >= 4);

    // Business MeF XML
    const sCorp = computeForm1120S({ taxYear: 2025, entityName: 'Infinite Systems LLC', ein: '88-1234567', grossReceiptsCents: dollars(200_000) });
    const busMef = generateMefBusinessXml(sCorp, MEF_CFG);
    assert.equal(busMef.valid, true);
    assert.ok(busMef.xml.includes('<IRS1120S documentId="IRS1120S">'));
  });

  it('transmits valid MeF envelopes via pluggable MefTransmitterAdapter and rejects invalid envelopes', async () => {
    const fed = computeForm1040(DIY_INPUT);
    const validEnv = generateMef1040Xml(DIY_INPUT, fed, MEF_CFG);
    const receipt = await transmitMefReturn(validEnv, {
      transmitterName: 'CPA-Firm-EFIN-Gateway',
      transmit: (env) => Promise.resolve({
        submissionId: `SUB-${env.sha256.slice(0, 8)}`,
        transmitterName: 'CPA-Firm-EFIN-Gateway',
        acceptedByGatewayAt: new Date().toISOString(),
        status: 'transmitted',
        message: 'Queued for IRS MeF A2A',
      }),
    });
    assert.equal(receipt.status, 'transmitted');
    assert.equal(receipt.transmitterName, 'CPA-Firm-EFIN-Gateway');
    await assert.rejects(
      () => transmitMefReturn({ ...validEnv, valid: false }, { transmitterName: 'G', transmit: () => Promise.reject(new Error('nope')) }),
      /validation errors/,
    );
  });

  it('generates Client Copy, Accountant/Preparer Copy, and Print-Ready HTML for 1040 + LA IT-540', () => {
    const fed = computeForm1040(DIY_INPUT);
    const la = getStatePlugin('LA').computeIndividual({ taxYear: 2025, filingStatus: 'single', federal: fed, stateWithheldCents: dollars(2_800) });
    const client = generateClientCopy(fed, la);
    const acct = generateAccountantCopy(fed, la);
    const html = renderPrintableReturnHtml({ taxpayerName: 'Tyler Tolbert', federal: fed, state: la, copyLabel: 'CLIENT COPY' });

    assert.equal(client.copyType, 'client-copy');
    assert.ok(client.summary.stateSummary?.includes('IT-540'));
    assert.equal(acct.copyType, 'accountant-preparer-copy');
    assert.ok(acct.calculationTrace.length >= 16);
    assert.ok(html.includes('CLIENT COPY'));
    assert.ok(html.includes('IT-540'));
    assert.ok(html.includes('@media print'));
  });
});
