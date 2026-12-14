/**
 * Triggers a browser download of an exported SQLite database ArrayBuffer.
 */
export function downloadSqliteArrayBuffer(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], { type: 'application/x-sqlite3' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename || 'nifty500_historical_merged.db';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    // Delay revocation slightly so browser download stream captures the object URL reliably
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }
}

export interface ExportedDatabasePayload {
  buffer: ArrayBuffer;
  filename: string;
  sizeBytes: number;
  maxDate: string;
  version?: string;
}

/**
 * Exports the merged SQLite database via the provided exporter and triggers download.
 */
export async function exportAndDownloadMergedDb(
  exporter: () => Promise<ExportedDatabasePayload>
): Promise<ExportedDatabasePayload> {
  const result = await exporter();
  downloadSqliteArrayBuffer(result.buffer, result.filename);
  return result;
}
