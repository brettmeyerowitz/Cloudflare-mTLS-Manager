import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildMobileConfig, mobileConfigFilename } from '../src/lib/mobileconfig';

const ISSUER = 'Managed CA 25f9520ebd142700b3af909b0c018044';
const seqUuid = () => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
};

test('includes a payload per selected browser', () => {
  const xml = buildMobileConfig({
    issuerCN: ISSUER,
    hostnames: ['ha.funkypeople.net'],
    browsers: ['edge', 'chrome'],
    uuid: seqUuid(),
  });
  assert.match(xml, /<string>com\.microsoft\.Edge<\/string>/);
  assert.match(xml, /<string>com\.google\.Chrome<\/string>/);
  assert.doesNotMatch(xml, /com\.brave\.Browser/);
});

test('emits an AutoSelect rule per hostname filtering by issuer CN', () => {
  const xml = buildMobileConfig({
    issuerCN: ISSUER,
    hostnames: ['ha.funkypeople.net', 'other.example.net'],
    browsers: ['edge'],
    uuid: seqUuid(),
  });
  assert.match(xml, /https:\/\/ha\.funkypeople\.net/);
  assert.match(xml, /https:\/\/other\.example\.net/);
  // issuer CN carried into the embedded JSON filter
  assert.ok(xml.includes(`&quot;CN&quot;:&quot;${ISSUER}&quot;`), 'issuer CN present in filter');
  assert.match(xml, /<key>PayloadScope<\/key>\s*<string>User<\/string>/);
});

test('deduplicates hostnames and browsers', () => {
  const xml = buildMobileConfig({
    issuerCN: ISSUER,
    hostnames: ['ha.funkypeople.net', 'ha.funkypeople.net'],
    browsers: ['edge', 'edge'],
    uuid: seqUuid(),
  });
  assert.equal((xml.match(/com\.microsoft\.Edge/g) || []).length, 1);
  assert.equal((xml.match(/https:\/\/ha\.funkypeople\.net/g) || []).length, 1);
});

test('throws on empty issuer / hostnames / browsers', () => {
  assert.throws(() => buildMobileConfig({ issuerCN: '', hostnames: ['h'], browsers: ['edge'] }));
  assert.throws(() => buildMobileConfig({ issuerCN: ISSUER, hostnames: [], browsers: ['edge'] }));
  assert.throws(() => buildMobileConfig({ issuerCN: ISSUER, hostnames: ['h'], browsers: [] }));
});

test('filename is slugified', () => {
  assert.equal(mobileConfigFilename('Brett Meyerowitz (macOS)'), 'brett_meyerowitz__macos_-browser-autoselect.mobileconfig');
});

test('output is a valid plist (plutil -lint)', { skip: process.platform !== 'darwin' }, () => {
  const xml = buildMobileConfig({
    issuerCN: ISSUER,
    hostnames: ['ha.funkypeople.net'],
    browsers: ['edge', 'chrome'],
    uuid: seqUuid(),
  });
  const dir = mkdtempSync(join(tmpdir(), 'mc-'));
  const f = join(dir, 'p.mobileconfig');
  writeFileSync(f, xml);
  // throws if plutil reports the file is not a valid plist
  const out = execFileSync('plutil', ['-lint', f], { encoding: 'utf8' });
  assert.match(out, /OK/);
});
