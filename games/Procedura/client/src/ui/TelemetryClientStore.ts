import {
  MATCH_TELEMETRY_STORAGE_KEY,
  MatchTelemetryReport,
} from '../../../shared/telemetry';

const MAX_STORED_REPORTS = 20;

export function loadStoredTelemetryReports(): MatchTelemetryReport[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(MATCH_TELEMETRY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MatchTelemetryReport =>
        Boolean(item && typeof item === 'object' && item.schemaVersion === 1 && item.matchId)
    );
  } catch {
    return [];
  }
}

export function saveTelemetryReportToLocalStorage(
  report: MatchTelemetryReport
): MatchTelemetryReport[] {
  const existing = loadStoredTelemetryReports().filter((r) => r.matchId !== report.matchId);
  const updated = [report, ...existing].slice(0, MAX_STORED_REPORTS);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(MATCH_TELEMETRY_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // If quota exceeded, trim to 8 most recent reports
      try {
        window.localStorage.setItem(
          MATCH_TELEMETRY_STORAGE_KEY,
          JSON.stringify(updated.slice(0, 8))
        );
      } catch {
        // Ignore storage write error
      }
    }
  }
  return updated;
}

export function getLatestTelemetryReport(): MatchTelemetryReport | null {
  const all = loadStoredTelemetryReports();
  return all.length > 0 ? all[0] : null;
}

export async function copyTelemetryJsonToClipboard(
  payload: MatchTelemetryReport | MatchTelemetryReport[]
): Promise<boolean> {
  const formatted = JSON.stringify(payload, null, 2);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(formatted);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = formatted;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

export function downloadTelemetryJsonFile(
  payload: MatchTelemetryReport | MatchTelemetryReport[],
  filename: string
): void {
  if (typeof document === 'undefined') return;
  try {
    const formatted = JSON.stringify(payload, null, 2);
    const blob = new Blob([formatted], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    // Ignore download error
  }
}
