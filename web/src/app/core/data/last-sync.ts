import type { AppSupabaseClient } from './supabase.client';

/** The last import from one Zerodha account or CAMS investor. */
export interface LastSync {
  /** ISO timestamp of the import. */
  at: string;
  portfolioId: string;
  /** Rows imported and deleted; missing for imports made before they were kept. */
  holdings?: number;
  deleted?: number;
}

/** Last imports by account or investor id. */
export type LastSyncs = Readonly<Record<string, LastSync>>;

/** `settings` key for Stocks › Sync from Kite, written by the app after an import. */
export const STOCK_SYNC_KEY = 'stock_sync';
/** `settings` key for Mutual funds › Sync from CAMS, written by import_cams_sync. */
export const MF_SYNC_KEY = 'mf_sync';

export async function readLastSyncs(supabase: AppSupabaseClient, key: string): Promise<LastSyncs> {
  const { data } = await supabase.from('settings').select('value').eq('key', key).maybeSingle();
  return parseLastSyncs(data?.value);
}

/** When the portfolio was last imported into; null for All (null), or when it never was. */
export function lastSyncedAt(syncs: LastSyncs, portfolioId: string | null): string | null {
  if (portfolioId === null) return null;
  const times = Object.values(syncs)
    .filter((sync) => sync.portfolioId === portfolioId)
    .map((sync) => sync.at)
    .sort((a, b) => b.localeCompare(a));
  return times[0] ?? null;
}

/** Valid entries of the stored value; anything malformed is dropped. */
export function parseLastSyncs(value: unknown): Record<string, LastSync> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const result: Record<string, LastSync> = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { at, portfolioId, holdings, deleted } = entry as Record<string, unknown>;
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) continue;
    if (typeof portfolioId !== 'string') continue;
    result[id] = {
      at,
      portfolioId,
      ...(typeof holdings === 'number' ? { holdings } : {}),
      ...(typeof deleted === 'number' ? { deleted } : {}),
    };
  }
  return result;
}
