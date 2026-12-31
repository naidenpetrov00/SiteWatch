const extensions: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png'
};

export function invoiceDocumentFileName(
  disposition: string | null, contentType: string, invoiceId: string
): string {
  let fileName: string | undefined;

  const parameters = /;\s*(filename\*?)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/gi;
  for (const [, name, quotedValue, token] of (disposition ?? '').matchAll(parameters)) {
    const value = quotedValue === undefined ? token.trim() : quotedValue.replace(/\\(.)/g, '$1');
    if (name.toLowerCase() === 'filename') {
      fileName = value;
      continue;
    }

    const encoded = /^utf-8'[^']*'(.+)$/i.exec(value)?.[1];
    if (encoded) {
      try {
        return decodeURIComponent(encoded);
      } catch {
        // Fall back to the plain filename when the extended parameter is malformed.
      }
    }
  }

  return fileName || `invoice-${invoiceId}.${extensions[contentType] ?? 'bin'}`;
}
