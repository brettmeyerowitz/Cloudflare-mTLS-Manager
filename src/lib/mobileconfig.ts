// Builds an Apple configuration profile (.mobileconfig) that makes Chromium-based
// browsers automatically present an mTLS client certificate for given hostnames,
// filtered by the certificate's issuer CN. This removes the "Chromium caches a
// no-certificate decision and silently sends nothing" failure mode: a plain
// `defaults write` only lands at macOS "Recommended" level and never fires, so the
// policy has to be delivered as a Mandatory configuration profile.
//
// Safari does not need this — it prompts for the certificate reliably.

export type BrowserId = 'edge' | 'chrome' | 'brave';

const PAYLOAD_DOMAINS: Record<BrowserId, string> = {
  edge: 'com.microsoft.Edge',
  chrome: 'com.google.Chrome',
  brave: 'com.brave.Browser',
};

const BROWSER_LABELS: Record<BrowserId, string> = {
  edge: 'Microsoft Edge',
  chrome: 'Google Chrome',
  brave: 'Brave',
};

const IDENTIFIER_BASE = 'io.github.mtls-manager.autoselect';

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function defaultUuid(): string {
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Fallback: RFC-4122-ish v4 from Math.random (only used where crypto is absent).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface BuildMobileConfigOptions {
  /** The client certificate's issuer CN, e.g. "Managed CA 25f9520…". */
  issuerCN: string;
  /** Hostnames the profile should auto-present the cert for. */
  hostnames: string[];
  /** Which Chromium browsers to target. */
  browsers: BrowserId[];
  /** Injectable UUID generator (deterministic in tests). */
  uuid?: () => string;
}

/**
 * Returns the full `.mobileconfig` XML. Pure — no DOM, no network.
 * Throws if issuerCN, hostnames, or browsers are empty.
 */
export function buildMobileConfig(opts: BuildMobileConfigOptions): string {
  const issuerCN = (opts.issuerCN || '').trim();
  if (!issuerCN) throw new Error('issuerCN is required');

  const hosts = Array.from(
    new Set((opts.hostnames || []).map(h => (h || '').trim()).filter(Boolean)),
  );
  if (hosts.length === 0) throw new Error('at least one hostname is required');

  const browsers = Array.from(new Set(opts.browsers || []));
  if (browsers.length === 0) throw new Error('at least one browser is required');

  const uuid = opts.uuid ?? defaultUuid;
  const issuerJson = JSON.stringify(issuerCN); // safely quotes/escapes for the embedded JSON

  const payloads = browsers
    .map(b => {
      const entries = hosts
        .map(h => {
          const rule = `{"pattern":"https://${h}","filter":{"ISSUER":{"CN":${issuerJson}}}}`;
          return `        <string>${xmlEscape(rule)}</string>`;
        })
        .join('\n');
      return `    <dict>
      <key>PayloadType</key>
      <string>${PAYLOAD_DOMAINS[b]}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>${IDENTIFIER_BASE}.${b}</string>
      <key>PayloadUUID</key>
      <string>${uuid()}</string>
      <key>PayloadDisplayName</key>
      <string>${xmlEscape(BROWSER_LABELS[b])} - mTLS client certificate auto-select</string>
      <key>PayloadEnabled</key>
      <true/>
      <key>AutoSelectCertificateForUrls</key>
      <array>
${entries}
      </array>
    </dict>`;
    })
    .join('\n');

  const hostList = hosts.join(', ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
${payloads}
  </array>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadIdentifier</key>
  <string>${IDENTIFIER_BASE}.profile</string>
  <key>PayloadUUID</key>
  <string>${uuid()}</string>
  <key>PayloadDisplayName</key>
  <string>mTLS client certificate auto-select (${xmlEscape(hostList)})</string>
  <key>PayloadDescription</key>
  <string>Makes the selected browsers automatically present the mTLS client certificate for: ${xmlEscape(hostList)}.</string>
  <key>PayloadScope</key>
  <string>User</string>
</dict>
</plist>
`;
}

/** Slugified download filename for a cert's profile. */
export function mobileConfigFilename(commonName: string): string {
  const slug = (commonName || 'client').replace(/[^a-z0-9]/gi, '_').toLowerCase();
  return `${slug}-browser-autoselect.mobileconfig`;
}

/** Browser-only: trigger a download of the profile XML. */
export function downloadMobileConfig(xml: string, filename: string): void {
  const blob = new Blob([xml], { type: 'application/x-apple-aspen-config' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
