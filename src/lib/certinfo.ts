import forge from 'node-forge';

/** Parse the issuer CN out of a PEM certificate, or null if it can't be read. */
export function issuerCNFromPem(pem: string): string | null {
  try {
    const cert = forge.pki.certificateFromPem(pem);
    const field = cert.issuer.getField('CN');
    return field && (field as any).value ? String((field as any).value) : null;
  } catch {
    return null;
  }
}
