import { useState, useEffect, useCallback } from 'react';

export const PRIMARY_LIBRARY_SERVER_URL = (window as any).__LIBRARY_SERVER_URL__
  || (import.meta as any).env?.VITE_LIBRARY_SERVER_URL
  || 'https://mission-control-wz0l.onrender.com';

export const BACKUP_LIBRARY_SERVER_URL = (window as any).__BACKUP_LIBRARY_SERVER_URL__
  || (import.meta as any).env?.VITE_BACKUP_LIBRARY_SERVER_URL
  || 'https://mission-control-server-okj7.onrender.com';

export const AZURE_LIBRARY_SERVER_URL = (window as any).__AZURE_LIBRARY_SERVER_URL__
  || (import.meta as any).env?.VITE_AZURE_SERVER_URL
  || 'https://mission-control-service-g7hfgye5hcamc9f2.centralindia-01.azurewebsites.net';

// Candidate endpoints ordered by priority: Primary Render -> Secondary Render -> Azure High Availability
export const CANDIDATE_LIBRARY_SERVER_URLS = [
  PRIMARY_LIBRARY_SERVER_URL,
  BACKUP_LIBRARY_SERVER_URL,
  AZURE_LIBRARY_SERVER_URL,
].filter(Boolean);

let _activeServerUrl = CANDIDATE_LIBRARY_SERVER_URLS[0] || '';

export function getActiveLibraryServerUrl(): string {
  return _activeServerUrl;
}

export function setActiveLibraryServerUrl(url: string) {
  if (url) _activeServerUrl = url;
}

// Backward-compatible export — dynamically evaluates active or first available server
export const LIBRARY_SERVER_URL = _activeServerUrl;

/**
 * Universal multi-tier HTTP client with automatic failover across Render and Azure.
 * Queries primary endpoint first; if down (network error, timeout, 429, or 5xx),
 * instantly transparently retries on the backup server and remembers the working host.
 */
export async function fetchWithFailover(path: string, options: RequestInit = {}): Promise<Response> {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  
  // Prioritize current known active server, followed by the rest
  const endpoints = [
    _activeServerUrl,
    ...CANDIDATE_LIBRARY_SERVER_URLS.filter(u => u !== _activeServerUrl),
  ].filter(Boolean);

  let lastError: any = null;

  for (const baseUrl of endpoints) {
    if (options.signal?.aborted) {
      throw lastError || new DOMException('Aborted', 'AbortError');
    }

    const cleanBase = baseUrl.replace(/\/+$/, '');
    const fullUrl = `${cleanBase}${cleanPath}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(new DOMException('Request timeout', 'TimeoutError')), 8000);
    const onExternalAbort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(fullUrl, {
        ...options,
        signal: controller.signal,
      });

      // If server responds with OK or standard 4xx client errors (excluding 429 rate limits)
      if (res.status < 500 && res.status !== 429) {
        _activeServerUrl = cleanBase;
        return res;
      }

      // If server returns 429 (Too Many Requests) or 5xx (502, 503, 504), failover to Azure or next backup
      console.warn(`[Failover] Endpoint ${cleanBase} returned ${res.status}. Trying next backup server...`);
      lastError = new Error(`Server returned status ${res.status}`);
    } catch (err: any) {
      if (options.signal?.aborted) {
        throw err;
      }
      console.info(`[Failover] Server ${cleanBase} unreachable (${err?.message || err}). Trying next candidate server...`);
      lastError = err;
    } finally {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastError || new Error('All library server endpoints are unreachable.');
}

export interface DistributedStats {
  total_master_games: number;
  total_installed_games: number;
  total_nodes: number;
  online_nodes: number;
  total_storage_bytes: number;
  used_storage_bytes: number;
  nodes: Array<{ node_id: string; name: string; status: string; storage_total: number; storage_used: number; game_count?: number }>;
}

export function useDistributedStats(userId?: string | null): { stats: DistributedStats | null; serverOnline: boolean; activeUrl: string; refreshStats: () => Promise<void> } {
  const [stats, setStats] = useState<DistributedStats | null>(null);
  const [serverOnline, setServerOnline] = useState(false);
  const [activeUrl, setActiveUrl] = useState<string>(_activeServerUrl);

  const fetchStats = useCallback(async () => {
    try {
      const path = userId
        ? `/api/library/stats?clerk_id=${encodeURIComponent(userId)}`
        : `/api/library/stats`;
      const res = await fetchWithFailover(path);
      if (res.ok) {
        let data = await res.json();
        // If endpoint returned empty stats (0 games and 0 nodes), check other candidates to see if one has populated data
        if (data && data.total_master_games === 0 && (!data.nodes || data.nodes.length === 0)) {
          for (const cand of CANDIDATE_LIBRARY_SERVER_URLS) {
            const cleanCand = cand.replace(/\/+$/, '');
            if (cleanCand !== _activeServerUrl) {
              try {
                const altController = new AbortController();
                const altTimeout = setTimeout(() => altController.abort(), 6000);
                const altRes = await fetch(`${cleanCand}${path}`, { signal: altController.signal });
                clearTimeout(altTimeout);
                if (altRes.ok) {
                  const altData = await altRes.json();
                  if (altData && (altData.total_master_games > 0 || (altData.nodes && altData.nodes.length > 0))) {
                    data = altData;
                    _activeServerUrl = cleanCand;
                    break;
                  }
                }
              } catch (_) {}
            }
          }
        }
        if (data) {
          // If total_storage_bytes is 0 (or undefined) but nodes contain storage_total, compute the sum
          if ((!data.total_storage_bytes || data.total_storage_bytes === 0) && Array.isArray(data.nodes) && data.nodes.length > 0) {
            data.total_storage_bytes = data.nodes.reduce((acc: number, n: any) => acc + (Number(n.storage_total) || 0), 0);
          }
          if ((!data.used_storage_bytes || data.used_storage_bytes === 0) && Array.isArray(data.nodes) && data.nodes.length > 0) {
            data.used_storage_bytes = data.nodes.reduce((acc: number, n: any) => acc + (Number(n.storage_used) || 0), 0);
          }
        }
        setStats(data);
        setServerOnline(true);
        setActiveUrl(_activeServerUrl);
        return;
      }
    } catch {
      // Both primary and backup unreachable
    }
    setServerOnline(false);
  }, [userId]);

  useEffect(() => {
    fetchStats();
    const t = setInterval(fetchStats, 30000);
    return () => clearInterval(t);
  }, [fetchStats]);

  return { stats, serverOnline, activeUrl, refreshStats: fetchStats };
}

