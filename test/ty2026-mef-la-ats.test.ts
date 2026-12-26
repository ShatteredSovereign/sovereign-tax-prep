import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ATS_SOFTWARE_CONFIG,
  ATS_TEST_DEVICE_ID,
  ATS_TEST_OFFICE_IP,
  ATS_TEST_SIG_DATE,
  ATS_TEST_TIMESTAMP,
  XML_DECLARATION,
  allocateSubmissionId,
  buildAtsFilingSecurity,
  buildIrsAtsForm1040Scenarios,
  buildIrsAtsForm4868Scenario,
  buildIrsSubmissionManifestXml,
  buildLouisianaAtsScenarios,
  buildMefSubmissionZip,
  buildStateSubmissionManifestXml,
  computeCrc32,
  computeForm1040,
  computeJulianDay,
  deriveNameControl,
  dollars,
  escapeXmlText,
  formatSubmissionId,
  generateLouisianaIt540BMef,
  generateLouisianaIt540Mef,
  generateTy2026Form1040Mef,
  generateTy2026Form4868Mef,
  inspectMefSubmissionZip,
  isAtsTestSsn,
  isLeapYear,
  isPublicRoutableIp,
  isValidAbaRoutingNumber,
  isValidPub1345DeviceId,
  isValidSystemTimestamp,
  parseMefAcknowledgementXml,
  parseSubmissionId,
  resolveOfficeIp,
  resolveTy2026ReturnVersion,
  runCli,
  runTy2026AtsHarness,
  serializeXmlDocument,
  validateTy2026MefXmlString,
  xmlEl,
  xmlGroup,
} from '../src/index.ts';

function makeIo() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (s: string) => { out.push(s); },
      stderr: (s: string) => { err.push(s); },
    },
  };
}

describe('TY 2026 Schema Version & XML Writer', () => {
  it('resolves 2026v5.0, 2026v5.1, 2026v4.0, and LA draft versions and fails closed on invalid versions', () => {
    assert.equal(resolveTy2026ReturnVersion('1040'), '2026v5.0');
    assert.equal(resolveTy2026ReturnVersion('1040', '2026v5.1'), '2026v5.1');
    assert.equal(resolveTy2026ReturnVersion('4868'), '2026v4.0');
    assert.equal(resolveTy2026ReturnVersion('IT-540'), 'LA2026v1.0-draft');
    assert.equal(resolveTy2026ReturnVersion('IT-540B', 'LA2026v2.0'), 'LA2026v2.0');
    assert.throws(() => resolveTy2026ReturnVersion('1040', '2025v5.0'), /Unsupported Form 1040/);
    assert.throws(() => resolveTy2026ReturnVersion('4868', '2026v5.0'), /Unsupported Form 4868/);
    assert.throws(() => resolveTy2026ReturnVersion('IT-540', 'bad version!'), /Invalid Louisiana/);
  });

  it('serializes deterministic UTF-8 XML starting at byte 0, omits empty optional nodes, and blocks hidden chars', () => {
    const xml = serializeXmlDocument({
      tag: 'Root',
      attrs: { a: '1', skipped: undefined },
      children: [
        xmlEl('Name', 'A & B <Corp> "Test" \'ok\''),
        xmlEl('Empty', '   '),
        xmlGroup('EmptyGroup', [xmlEl('Sub', undefined)]),
        xmlGroup('ExplicitEmpty', [], undefined, true),
      ],
    });
    assert.ok(xml.startsWith(XML_DECLARATION));
    assert.ok(xml.includes('&amp;'));
    assert.ok(!xml.includes('<Empty>'));
    assert.ok(!xml.includes('<EmptyGroup>'));
    assert.ok(xml.includes('<ExplicitEmpty/>'));
    assert.equal(escapeXmlText('a<b>&"\''), 'a&lt;b&gt;&amp;&quot;&apos;');
    assert.throws(() => serializeXmlDocument({ tag: '1Invalid' }), /Invalid XML element/);
    assert.throws(() => serializeXmlDocument({ tag: 'Good', attrs: { 'bad attr': '1' } }), /Invalid XML attribute/);
    assert.throws(() => serializeXmlDocument({ tag: 'Good', text: 'bad\u200Bchar' }), /disallowed control/);
    assert.throws(() => serializeXmlDocument({ tag: 'Good', attrs: { a: 'bad\u200B' } }), /disallowed control/);
  });
});

describe('Pub 1345 FilingSecurityInformation & Office IP Policy', () => {
  it('accepts public IPv4/IPv6 and rejects all private/reserved IPv4 & IPv6 ranges', () => {
    assert.equal(isPublicRoutableIp('198.51.101.42'), true);
    assert.equal(isPublicRoutableIp('8.8.8.8'), true);
    assert.equal(isPublicRoutableIp('2606:4700:4700::1111'), true);
    assert.equal(isPublicRoutableIp('::ffff:8.8.8.8'), true);

    const privateIps = [
      '', ' 8.8.8.8 ', 'not-an-ip', '10.0.0.1', '172.16.0.1', '172.31.255.254',
      '192.168.1.1', '127.0.0.1', '169.254.1.1', '100.64.0.1', '0.0.0.1',
      '192.0.2.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1',
      '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1',
      '2001:db8::1', '::ffff:192.168.1.1', 'fe80::1%eth0',
    ];
    for (const ip of privateIps) {
      assert.equal(isPublicRoutableIp(ip), false, `Expected private/invalid IP to be rejected: ${ip}`);
    }
  });

  it('validates 40/64-char uppercase DeviceId and SystemTs with explicit offset', () => {
    assert.equal(isValidPub1345DeviceId(ATS_TEST_DEVICE_ID), true);
    assert.equal(isValidPub1345DeviceId('A'.repeat(40)), true);
    assert.equal(isValidPub1345DeviceId('a'.repeat(64)), false);
    assert.equal(isValidPub1345DeviceId('A'.repeat(39)), false);
    assert.equal(isValidSystemTimestamp('2027-02-20T10:15:00-06:00'), true);
    assert.equal(isValidSystemTimestamp('2027-02-20T16:15:00Z'), true);
    assert.equal(isValidSystemTimestamp('2027-02-20T10:15:00'), false);
  });

  it('defaults to manual office IP with zero network calls and supports strictly opt-in detect', async () => {
    let called = false;
    const manual = await resolveOfficeIp({
      manualOfficeIp: '198.51.101.42',
      detectPublicIp: () => { called = true; return Promise.resolve('8.8.8.8'); },
    });
    assert.equal(manual.source, 'manual-office-ip');
    assert.equal(manual.networkCalled, false);
    assert.equal(called, false);

    const detected = await resolveOfficeIp({
      mode: 'opt-in-detect',
      detectPublicIp: () => { called = true; return Promise.resolve('2606:4700:4700::1111'); },
    });
    assert.equal(detected.source, 'opt-in-detected-public-ip');
    assert.equal(detected.ipVersion, 6);
    assert.equal(detected.networkCalled, true);
    assert.equal(called, true);

    await assert.rejects(() => resolveOfficeIp({ manualOfficeIp: '192.168.1.5' }), /public\/routable/);
    await assert.rejects(() => resolveOfficeIp({ mode: 'opt-in-detect' }), /detectPublicIp callback/);
    await assert.rejects(
      () => resolveOfficeIp({ mode: 'opt-in-detect', detectPublicIp: () => Promise.resolve('10.0.0.5') }),
      /public\/routable/,
    );
  });
});

describe('SubmissionId & Persisted Daily Sequence', () => {
  it('formats, parses, handles leap-year Julian day boundaries, and allocates unique persisted IDs', () => {
    assert.equal(isLeapYear(2028), true);
    assert.equal(isLeapYear(2027), false);
    assert.deepEqual(computeJulianDay('2027-12-31'), { year: 2027, julianDay: 365 });
    assert.deepEqual(computeJulianDay('2028-02-29'), { year: 2028, julianDay: 60 });
    assert.deepEqual(computeJulianDay('2028-12-31'), { year: 2028, julianDay: 366 });
    assert.deepEqual(computeJulianDay(new Date(Date.UTC(2027, 0, 1))), { year: 2027, julianDay: 1 });
    assert.throws(() => computeJulianDay('2027-02-29'), /Non-existent/);
    assert.throws(() => computeJulianDay('not-a-date'), /Invalid calendar date/);

    const id = formatSubmissionId({ efin: '123456', processingYear: 2027, julianDay: 51, sequenceNumber: 1 });
    assert.equal(id.length, 20);
    assert.deepEqual(parseSubmissionId(id), {
      submissionId: id,
      efin: '123456',
      processingYear: 2027,
      julianDay: 51,
      sequence: '0000001',
    });
    assert.equal(parseSubmissionId('12345620273660000001'), null); // 2027 is not leap year
    assert.equal(parseSubmissionId('bad'), null);

    const dir = mkdtempSync(join(tmpdir(), 'stax-subid-'));
    try {
      const a = allocateSubmissionId({ stateDir: dir, efin: '123456', filingDate: '2027-02-20' });
      const b = allocateSubmissionId({ stateDir: dir, efin: '123456', filingDate: '2027-02-20' });
      assert.notEqual(a, b);
      assert.ok(a.endsWith('0000001'));
      assert.ok(b.endsWith('0000002'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Manifests, ZIP Packaging, & Hardened Acknowledgement Parser', () => {
  it('builds valid ZIP archives with directory paths, byte-0 XML declaration, CRC32, and rejects unsafe attachment names', () => {
    const subId = formatSubmissionId({ efin: '123456', processingYear: 2027, julianDay: 51, sequenceNumber: 9 });
    const manifestXml = buildIrsSubmissionManifestXml({
      submissionId: subId,
      efin: '123456',
      taxYear: 2026,
      federalSubmissionTypeCd: '1040',
      taxPeriodBeginDt: '2026-01-01',
      taxPeriodEndDt: '2026-12-31',
      primarySsn: '400-00-1032',
    });
    const submissionXml = `${XML_DECLARATION}\n<Return xmlns="http://www.irs.gov/efile" returnVersion="2026v5.0"><ReturnData documentCnt="1"><IRS1040 documentId="IRS1040"/></ReturnData></Return>\n`;
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n%ATS');

    const pkg = buildMefSubmissionZip({
      submissionId: subId,
      manifestXml,
      submissionXml,
      attachments: [{ fileName: 'Section1062Covenant.pdf', bytes: pdfBytes }],
      linkedIrsSubmissionXml: submissionXml,
    });
    assert.equal(pkg.fileName, `${subId}.zip`);
    assert.deepEqual(pkg.entries, [
      'manifest/manifest.xml',
      'xml/submission.xml',
      'attachment/Section1062Covenant.pdf',
      'irs/xml/submission.xml',
    ]);
    const inspected = inspectMefSubmissionZip(pkg.bytes);
    assert.equal(inspected.valid, true);
    assert.equal(inspected.entries.length, 4);
    assert.ok(inspected.entries.every((e) => e.crcValid));
    assert.equal(computeCrc32(pdfBytes), inspected.entries[2]?.crc32);

    // Tamper 1 byte -> CRC failure
    const tampered = new Uint8Array(pkg.bytes);
    tampered[60] = (tampered[60] ?? 0) ^ 0xff;
    assert.equal(inspectMefSubmissionZip(tampered).valid, false);

    // Reject path traversal & missing XML declaration
    assert.throws(() => buildMefSubmissionZip({
      submissionId: subId,
      manifestXml,
      submissionXml,
      attachments: [{ fileName: '../evil.pdf', bytes: pdfBytes }],
    }), /Unsafe attachment/);
    assert.throws(() => buildMefSubmissionZip({
      submissionId: subId,
      manifestXml: '<IRSSubmissionManifest/>',
      submissionXml,
    }), /byte 0/);
  });

  it('parses Accepted, Rejected, Exception, ReservedIPAddressCd=R, state acks, and blocks XXE/oversized XML', () => {
    const ackXml = `${XML_DECLARATION}
<AcknowledgementList xmlns="http://www.irs.gov/efile">
  <Cnt>2</Cnt>
  <Acknowledgement>
    <SubmissionId>12345620270510000001</SubmissionId>
    <EFIN>123456</EFIN>
    <TaxYr>2026</TaxYr>
    <ExtndGovernmentCd>IRS</ExtndGovernmentCd>
    <SubmissionTyp>1040</SubmissionTyp>
    <AcceptanceStatusTxt>Rejected</AcceptanceStatusTxt>
    <StatusDt>2027-02-20</StatusDt>
    <ReservedIPAddressCd>R</ReservedIPAddressCd>
    <ExpectedRefundAmt>1500</ExpectedRefundAmt>
    <ValidationErrorList errorCnt="1">
      <ValidationErrorGrp errorId="1">
        <DocumentId>IRS1040</DocumentId>
        <XpathContentTxt>/Return/ReturnHeader/Filer/PrimarySSN</XpathContentTxt>
        <RuleNum>R0000-129-01</RuleNum>
        <ErrorMessageTxt>Invalid ATS SSN &amp; test rule</ErrorMessageTxt>
        <SeverityCd>Reject</SeverityCd>
      </ValidationErrorGrp>
    </ValidationErrorList>
  </Acknowledgement>
  <Acknowledgement>
    <SubmissionId>12345620270510000101</SubmissionId>
    <EFIN>123456</EFIN>
    <TaxYr>2026</TaxYr>
    <ExtndGovernmentCd>LAST</ExtndGovernmentCd>
    <SubmissionTyp>LAIT540</SubmissionTyp>
    <IRSSubmissionId>12345620270510000001</IRSSubmissionId>
    <AcceptanceStatusTxt>Exception</AcceptanceStatusTxt>
    <BalanceDueAmt>250</BalanceDueAmt>
  </Acknowledgement>
</AcknowledgementList>`;

    const parsed = parseMefAcknowledgementXml(ackXml, {
      expectedRefundCents: dollars(1_200),
      expectedBalanceDueCents: dollars(250),
    });
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0]?.acceptanceStatus, 'Rejected');
    assert.equal(parsed[0]?.privateIpWarning, true);
    assert.equal(parsed[0]?.errors[0]?.ruleNum, 'R0000-129-01');
    assert.equal(parsed[0]?.errors[0]?.errorMessageTxt, 'Invalid ATS SSN & test rule');
    assert.equal(parsed[0]?.amountTieOutWarnings.length, 1);
    assert.equal(parsed[1]?.governmentCd, 'LAST');
    assert.equal(parsed[1]?.irsSubmissionId, '12345620270510000001');
    assert.equal(parsed[1]?.doNotResubmitOrPaperFile, true);
    assert.equal(parsed[1]?.amountTieOutWarnings.length, 0);

    // XXE & oversized rejections
    const xxe = `${XML_DECLARATION}<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><AcknowledgementList></AcknowledgementList>`;
    assert.throws(() => parseMefAcknowledgementXml(xxe), /XXE defense/);
    assert.throws(() => parseMefAcknowledgementXml(ackXml, { maxBytes: 50 }), /exceeds limit/);
    assert.throws(() => parseMefAcknowledgementXml(ackXml, { maxBytes: Number.NaN }), /positive finite/);
  });
});

describe('TY 2026 IRS MeF (2026v5.0 & 2026v5.1) + Louisiana IT-540 / IT-540B ATS Harness', () => {
  it('passes all 10 IRS (Scenarios 1–7) and Louisiana (IT-540 + IT-540B) ATS scenarios on both 2026v5.0 and 2026v5.1', () => {
    const r50 = runTy2026AtsHarness({ suite: 'all', schemaVersion: '2026v5.0' });
    assert.equal(r50.allPassed, true, JSON.stringify(r50.results.filter((r) => !r.passed), null, 2));
    assert.equal(r50.total, 10);
    assert.equal(r50.passed, 10);
    assert.ok(r50.results.every((r) => r.deterministic && r.zipValid));

    const r51 = runTy2026AtsHarness({ suite: 'irs', schemaVersion: '2026v5.1' });
    assert.equal(r51.allPassed, true);
    assert.equal(r51.total, 7);
    assert.equal(r51.results[0]?.schemaVersion, '2026v5.1');
    assert.equal(r51.results[6]?.schemaVersion, '2026v4.0');
  });

  it('enforces ATS SSN rule, private IP rejection, EFIN match, ABA routing checksum, and LA production draft gate', () => {
    assert.equal(isAtsTestSsn('400-00-1032'), true);
    assert.equal(isAtsTestSsn('400-12-1032'), false);
    assert.equal(isValidAbaRoutingNumber('012345672'), true);
    assert.equal(isValidAbaRoutingNumber('012345679'), false);
    assert.equal(deriveNameControl('Broussard'), 'BROU');

    const s1 = buildIrsAtsForm1040Scenarios('2026v5.0')[0]!.input;
    const badRes = generateTy2026Form1040Mef({
      ...s1,
      submissionId: '99999920260510000001', // EFIN mismatch + tax year instead of processing year
      filingSecurity: buildAtsFilingSecurity('192.168.1.10'), // private IP
      returnInput: {
        ...s1.returnInput,
        taxpayer: { ...s1.returnInput.taxpayer, ssn: '400-99-1032' }, // non-ATS SSN
      },
    });
    assert.equal(badRes.valid, false);
    const codes = new Set(badRes.issues.map((i) => i.ruleCode));
    assert.ok(codes.has('MEF-MAN-EFIN-001'));
    assert.ok(codes.has('MEF-MAN-YEAR-001'));
    assert.ok(codes.has('MEF-SEC-IP-001'));
    assert.ok(codes.has('R0000-129-01'));

    // Form 4868 bad ABA routing
    const s7 = buildIrsAtsForm4868Scenario().input;
    const bad4868 = generateTy2026Form4868Mef({
      ...s7,
      payment: { ...s7.payment!, routingTransitNum: '012345679' },
    });
    assert.equal(bad4868.valid, false);
    assert.ok(bad4868.issues.some((i) => i.ruleCode === 'MEF-BANK-RTN-001'));

    // Louisiana production gate blocks draft ReturnState unless allowDraftStateSchema: true
    const laSc = buildLouisianaAtsScenarios().it540[0]!.input;
    const prodBlocked = generateLouisianaIt540Mef({
      ...laSc,
      software: { ...ATS_SOFTWARE_CONFIG, mode: 'PRODUCTION' },
    });
    assert.equal(prodBlocked.valid, false);
    assert.ok(prodBlocked.issues.some((i) => i.ruleCode === 'LA-SCHEMA-NOT-LOADED'));

    // Louisiana StateSubmissionManifest omits SpouseSSN when unlinked single
    const singleManifest = buildStateSubmissionManifestXml({
      submissionId: laSc.submissionId,
      efin: ATS_SOFTWARE_CONFIG.efin,
      taxYear: 2026,
      governmentCd: 'LAST',
      stateSubmissionTyp: 'LAIT540',
      submissionCategoryCd: 'IND',
      primarySsn: '400-00-2001',
      primaryNameControlTxt: 'BROU',
      stateSchemaVersionNum: 'LA2026v1.0-draft',
    });
    assert.ok(!singleManifest.includes('<SpouseSSN>'));
    assert.ok(!singleManifest.includes('<IRSSubmissionId>'));

    // IT-540B verifies exact Act 11 prorated ratio & XML
    const laB = buildLouisianaAtsScenarios().it540b[0]!.input;
    const laBRes = generateLouisianaIt540BMef(laB);
    assert.equal(laBRes.valid, true);
    assert.ok(laBRes.submissionXml.includes('<LouisianaApportionmentRatio>0.4000</LouisianaApportionmentRatio>'));
    assert.ok(laBRes.submissionXml.includes('<ResidencyStatusCd>NONRESIDENT</ResidencyStatusCd>'));

    // documentCnt mismatch caught by validateTy2026MefXmlString
    const brokenXml = `${XML_DECLARATION}\n<Return><ReturnData documentCnt="5"><IRS1040 documentId="IRS1040"/></ReturnData></Return>`;
    const check = validateTy2026MefXmlString(brokenXml);
    assert.equal(check.valid, false);
    assert.ok(check.issues.some((i) => i.ruleCode === 'MEF-DOC-CNT-002'));
  });
});

describe('stax efile CLI (generate | validate | ats)', () => {
  it('runs stax efile --help, ats, generate, validate (xml/zip/ack), and fails closed on bad inputs & symlinks', async () => {
    const helpIo = makeIo();
    assert.equal(await runCli(['efile', '--help'], helpIo.io), 0);
    assert.ok(helpIo.out.join('\n').includes('stax efile generate'));

    const atsIo = makeIo();
    assert.equal(await runCli(['efile', 'ats', '--suite', 'all', '--schema-version', '2026v5.1', '--json'], atsIo.io), 0);
    const atsParsed = JSON.parse(atsIo.out.join('\n')) as { allPassed: boolean; total: number };
    assert.equal(atsParsed.allPassed, true);
    assert.equal(atsParsed.total, 10);

    const dir = mkdtempSync(join(tmpdir(), 'stax-efile-cli-'));
    try {
      const s1 = buildIrsAtsForm1040Scenarios('2026v5.0')[0]!.input;
      const specPath = join(dir, 's1.json');
      const outDir = join(dir, 'out');
      writeFileSync(specPath, JSON.stringify(s1), 'utf8');

      // Generate with manual office IP override
      const genIo = makeIo();
      const genCode = await runCli(
        ['efile', 'generate', '--input', specPath, '--form', '1040', '--schema-version', '2026v5.1', '--office-ip', ATS_TEST_OFFICE_IP, '--out', outDir, '--json'],
        genIo.io,
      );
      assert.equal(genCode, 0, genIo.err.join('\n'));
      const genJson = JSON.parse(genIo.out.join('\n')) as { valid: boolean; files: { xmlPath: string; zipPath: string } };
      assert.equal(genJson.valid, true);

      // Validate generated XML and ZIP
      const valXmlIo = makeIo();
      assert.equal(await runCli(['efile', 'validate', '--input', genJson.files.xmlPath, '--json'], valXmlIo.io), 0);
      const valZipIo = makeIo();
      assert.equal(await runCli(['efile', 'validate', '--input', genJson.files.zipPath, '--json'], valZipIo.io), 0);

      // Validate acknowledgement XML
      const ackPath = join(dir, 'ack.xml');
      writeFileSync(
        ackPath,
        `${XML_DECLARATION}<AcknowledgementList><Acknowledgement><SubmissionId>${s1.submissionId}</SubmissionId><EFIN>123456</EFIN><TaxYr>2026</TaxYr><AcceptanceStatusTxt>Accepted</AcceptanceStatusTxt></Acknowledgement></AcknowledgementList>`,
        'utf8',
      );
      const valAckIo = makeIo();
      assert.equal(await runCli(['efile', 'validate', '--input', ackPath, '--type', 'ack', '--json'], valAckIo.io), 0);

      // Fail closed on --detect-office-ip without callback, unknown subcommand, private IP, and symlink input
      const detectIo = makeIo();
      assert.equal(await runCli(['efile', 'generate', '--input', specPath, '--detect-office-ip'], detectIo.io), 1);
      const badIpIo = makeIo();
      assert.equal(await runCli(['efile', 'generate', '--input', specPath, '--office-ip', '192.168.0.1'], badIpIo.io), 1);
      const unknownIo = makeIo();
      assert.equal(await runCli(['efile', 'bogus'], unknownIo.io), 1);

      const symPath = join(dir, 'sym.json');
      symlinkSync(specPath, symPath);
      const symIo = makeIo();
      assert.equal(await runCli(['efile', 'generate', '--input', symPath], symIo.io), 1);

      // Verify computeForm1040 still matches zero-drift baseline
      const c = computeForm1040(s1.returnInput);
      assert.equal(c.wagesCents, dollars(72_000));
      assert.equal(ATS_TEST_SIG_DATE, '2027-02-20');
      assert.equal(ATS_TEST_TIMESTAMP, '2027-02-20T10:15:00-06:00');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Adversarial & Hostile-Input Branch Coverage (FM-004)', () => {
  it('covers negative validation branches in filing-security, manifest, submission-id, package-zip, and acknowledgement', () => {
    // SubmissionId negative cases & corrupt ledger
    assert.throws(() => formatSubmissionId({ efin: '12345', processingYear: 2027, julianDay: 1, sequenceNumber: 1 }), /6 digits/);
    assert.throws(() => formatSubmissionId({ efin: '123456', processingYear: 2020, julianDay: 1, sequenceNumber: 1 }), /Processing year/);
    assert.throws(() => formatSubmissionId({ efin: '123456', processingYear: 2027, julianDay: 366, sequenceNumber: 1 }), /Julian day/);
    assert.throws(() => formatSubmissionId({ efin: '123456', processingYear: 2027, julianDay: 1, sequenceNumber: 0 }), /Sequence number/);
    assert.throws(() => computeJulianDay(new Date('invalid')), /Invalid Date/);

    const dir = mkdtempSync(join(tmpdir(), 'stax-adv-'));
    try {
      writeFileSync(join(dir, 'submission-id-seq.json'), JSON.stringify({ nope: true }), 'utf8');
      assert.throws(() => allocateSubmissionId({ stateDir: dir, efin: '123456', filingDate: '2027-02-20' }), /Corrupt SubmissionId/);
      writeFileSync(join(dir, 'submission-id-seq.json'), JSON.stringify({ counters: null }), 'utf8');
      assert.throws(() => allocateSubmissionId({ stateDir: dir, efin: '123456', filingDate: '2027-02-20' }), /Corrupt counters/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    // ZIP negative cases
    const subId = formatSubmissionId({ efin: '123456', processingYear: 2027, julianDay: 51, sequenceNumber: 11 });
    const manifestXml = `${XML_DECLARATION}\n<IRSSubmissionManifest/>\n`;
    const submissionXml = `${XML_DECLARATION}\n<Return/>\n`;
    const pdf = new Uint8Array([1, 2, 3]);
    assert.throws(() => buildMefSubmissionZip({ submissionId: 'bad', manifestXml, submissionXml }), /Invalid SubmissionId/);
    assert.throws(() => buildMefSubmissionZip({
      submissionId: subId,
      manifestXml,
      submissionXml,
      attachments: [{ fileName: 'dup.pdf', bytes: pdf }, { fileName: 'dup.pdf', bytes: pdf }],
    }), /Duplicate attachment/);
    assert.throws(() => buildMefSubmissionZip({
      submissionId: subId,
      manifestXml,
      submissionXml,
      attachments: Array.from({ length: 51 }, (_, i) => ({ fileName: `f${i}.pdf`, bytes: pdf })),
    }), /exceeds cap/);
    assert.equal(inspectMefSubmissionZip(new Uint8Array(10)).valid, false);
    assert.equal(inspectMefSubmissionZip(new Uint8Array(30)).valid, false);

    // Acknowledgement negative cases
    assert.throws(() => parseMefAcknowledgementXml('<NotAckList/>'), /missing root/);
    assert.throws(() => parseMefAcknowledgementXml('<AcknowledgementList></AcknowledgementList>'), /zero <Acknowledgement>/);
    assert.throws(() => parseMefAcknowledgementXml('<AcknowledgementList><Acknowledgement><SubmissionId>1</SubmissionId></AcknowledgementList>'), /unclosed/);
    assert.throws(() => parseMefAcknowledgementXml('<AcknowledgementList><Acknowledgement><SubmissionId>1</SubmissionId><EFIN>123456</EFIN><TaxYr>bad</TaxYr><AcceptanceStatusTxt>Accepted</AcceptanceStatusTxt></Acknowledgement></AcknowledgementList>'), /Invalid TaxYr/);
    assert.throws(() => parseMefAcknowledgementXml('<AcknowledgementList><Acknowledgement><SubmissionId>1</SubmissionId><EFIN>123456</EFIN><TaxYr>2026</TaxYr><AcceptanceStatusTxt>Unknown</AcceptanceStatusTxt></Acknowledgement></AcknowledgementList>'), /AcceptanceStatusTxt/);
    assert.throws(() => parseMefAcknowledgementXml('<AcknowledgementList><Acknowledgement><SubmissionId>1</SubmissionId><EFIN>123456</EFIN><TaxYr>2026</TaxYr><AcceptanceStatusTxt>Accepted</AcceptanceStatusTxt><BalanceDueAmt>NaN</BalanceDueAmt></Acknowledgement></AcknowledgementList>'), /Invalid dollar/);
    const tieOut = parseMefAcknowledgementXml(
      '<AcknowledgementList><Acknowledgement><SubmissionId>1</SubmissionId><EFIN>123456</EFIN><TaxYr>2026</TaxYr><AcceptanceStatusTxt>Accepted</AcceptanceStatusTxt><BalanceDueAmt>500</BalanceDueAmt></Acknowledgement></AcknowledgementList>',
      { expectedBalanceDueCents: dollars(400) },
    );
    assert.equal(tieOut[0]?.amountTieOutWarnings.length, 1);
  });

  it('covers negative validation branches in TY 2026 Form 1040, Form 4868, Louisiana IT-540/IT-540B, and DIY Self-Select PIN', () => {
    const s1 = buildIrsAtsForm1040Scenarios('2026v5.0')[0]!.input;

    // DIY Self-Select PIN valid with IPv6 office IP
    const diyValid = generateTy2026Form1040Mef({
      ...s1,
      filingSecurity: {
        atSubmissionCreation: {
          ipAddress: '2606:4700:4700::1111',
          deviceId: ATS_TEST_DEVICE_ID,
          deviceTypeCd: '1',
          systemTs: ATS_TEST_TIMESTAMP,
        },
        vendorControlNum: 'INF2026',
      },
      returnInput: {
        ...s1.returnInput,
        filingMode: 'diy',
        paidPreparer: undefined,
        selfSelectPin: {
          method: 'self-select-pin',
          taxpayerPin: '54321',
          taxpayerDob: '1980-05-14',
          priorYearPin: '12345',
          identityProtectionPin: '654321',
        },
      },
      supplemental: { form1062: { mode: 'pdf-attachment', pdfFileName: 'Form1062.pdf' } },
      attachments: [{ fileName: 'Form1062.pdf', bytes: new TextEncoder().encode('%PDF-1.4') }],
    });
    assert.equal(diyValid.valid, true);
    assert.ok(diyValid.submissionXml.includes('<IPv6AddressTxt>2606:4700:4700::1111</IPv6AddressTxt>'));
    assert.ok(diyValid.submissionXml.includes('<SelfSelectPINGrp>'));
    assert.equal(diyValid.binaryAttachmentCount, 1);

    // Invalid software config, filing security, timestamps, preparer EFIN mismatch, IP PINs, Form 1062
    const badAll = generateTy2026Form1040Mef({
      ...s1,
      submissionId: 'bad-id',
      returnTimestamp: '2027-02-20T10:15:00',
      signatureDate: '02/20/2027',
      software: { softwareId: '123', softwareVersion: '1', etin: '12', efin: '12', mode: 'ATS' },
      filingSecurity: {
        atSubmissionCreation: { ipAddress: '10.0.0.1', deviceId: 'bad', deviceTypeCd: '9' as '0', systemTs: 'bad-ts' },
        vendorControlNum: 'BAD-VCN-TOO-LONG-999999',
      },
      returnInput: {
        ...s1.returnInput,
        taxpayer: { ...s1.returnInput.taxpayer, firstName: '<script>', ssn: '000-00-0000' },
        paidPreparer: { ...s1.returnInput.paidPreparer!, ptin: 'BAD', efin: '999999' },
      },
      supplemental: {
        primaryIpPin: '12',
        spouseIpPin: '34',
        form1062: { mode: 'pdf-attachment' },
      },
    });
    assert.equal(badAll.valid, false);
    assert.ok(badAll.issues.length >= 10);

    // DIY missing PIN & CPA EFIN mismatch
    const badDiy = generateTy2026Form1040Mef({
      ...s1,
      returnInput: { ...s1.returnInput, filingMode: 'diy', paidPreparer: undefined },
    });
    assert.equal(badDiy.valid, false);
    assert.ok(badDiy.issues.some((i) => i.ruleCode === 'MEF-SIG-DIY-001'));

    const badCpaEfin = generateTy2026Form1040Mef({
      ...s1,
      returnInput: { ...s1.returnInput, paidPreparer: { ...s1.returnInput.paidPreparer!, efin: '654321' } },
    });
    assert.equal(badCpaEfin.valid, false);
    assert.ok(badCpaEfin.issues.some((i) => i.ruleCode === 'MEF-SIG-EFIN-001'));

    // Form 4868 negative branches
    const s7 = buildIrsAtsForm4868Scenario().input;
    const bad4868 = generateTy2026Form4868Mef({
      ...s7,
      returnTimestamp: 'invalid-ts',
      payment: { ...s7.payment!, bankAccountNum: '!', requestedPaymentDt: 'bad', taxpayerDaytimePhoneNum: '123' },
    });
    assert.equal(bad4868.valid, false);

    // XML string validator negative branches
    assert.equal(validateTy2026MefXmlString('<!DOCTYPE x><Return/>').valid, false);

    // Louisiana IT-540B negative branches + LA-only ATS harness filter
    const laB = buildLouisianaAtsScenarios().it540b[1]!.input;
    const badLaB = generateLouisianaIt540BMef({
      ...laB,
      returnTimestamp: 'no-offset',
      stateSubmissionTyp: '!!bad!!',
      linkedIrsSubmissionId: 'bad-link',
      primaryTaxpayer: { ...laB.primaryTaxpayer, firstName: '<bad>', ssn: '400-99-2003' },
      spouse: { ...laB.spouse!, ssn: '000-00-0000' },
    });
    assert.equal(badLaB.valid, false);
    const laOnly = runTy2026AtsHarness({ suite: 'la', scenarioId: 'la-it540-resident' });
    assert.equal(laOnly.total, 1);
    assert.equal(laOnly.allPassed, true);
  });

  it('covers stax efile CLI text modes, 4868/IT-540/IT-540B generation, and error paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stax-cli-cov-'));
    try {
      const s7Path = join(dir, 's7.json');
      const laPath = join(dir, 'la.json');
      const laBPath = join(dir, 'lab.json');
      const badJsonPath = join(dir, 'arr.json');
      writeFileSync(s7Path, JSON.stringify(buildIrsAtsForm4868Scenario().input), 'utf8');
      writeFileSync(laPath, JSON.stringify(buildLouisianaAtsScenarios().it540[0]!.input), 'utf8');
      writeFileSync(laBPath, JSON.stringify(buildLouisianaAtsScenarios().it540b[0]!.input), 'utf8');
      writeFileSync(badJsonPath, '[]', 'utf8');

      // Text-mode ATS & generate for 4868, IT-540, IT-540B
      assert.equal(await runCli(['efile', 'ats', '--suite', 'la'], makeIo().io), 0);
      assert.equal(await runCli(['efile', 'generate', '--input', s7Path, '--form', '4868'], makeIo().io), 0);
      assert.equal(await runCli(['efile', 'generate', '--input', laPath, '--form', 'IT-540'], makeIo().io), 0);
      assert.equal(await runCli(['efile', 'generate', '--input', laBPath, '--form', 'IT-540B'], makeIo().io), 0);

      // Fail-closed CLI error paths
      assert.equal(await runCli(['efile', 'generate'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'validate'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'generate', '--input', badJsonPath], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'generate', '--input', join(dir, 'missing.json')], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'generate', '--input', s7Path, '--form', '9999'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'generate', '--input', s7Path, '--schema-version', '2025v1.0'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'validate', '--input', s7Path, '--type', 'bogus'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'validate', '--input', join(dir, 'missing.xml')], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'validate', '--input', join(dir, 'missing.zip'), '--type', 'zip'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'validate', '--input', join(dir, 'missing-ack.xml'), '--type', 'ack'], makeIo().io), 1);
      assert.equal(await runCli(['efile', 'ats', '--suite', 'bogus'], makeIo().io), 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
