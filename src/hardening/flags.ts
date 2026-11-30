export interface FeatureFlags {
  readonly agentEnabled: boolean;
  readonly verifierEnabled: boolean;
  readonly source: 'remote' | 'env' | 'fail-closed';
  readonly healthy: boolean;
  readonly reason?: string;
}

export async function getFeatureFlags(opts?: { fetchFn?: typeof fetch }): Promise<FeatureFlags> {
  const remoteUrl = (process.env.GLOBAL_CONFIG || process.env.EDGE_CONFIG || '').trim();
  const fetchFn = opts?.fetchFn ?? fetch;

  if (remoteUrl) {
    try {
      const u = new URL(remoteUrl);
      const itemsUrl = `${u.origin}${u.pathname.replace(/\/$/, '')}/items${u.search}`;
      const res = await fetchFn(itemsUrl, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) {
        return { agentEnabled: false, verifierEnabled: false, source: 'fail-closed', healthy: false, reason: `http_${res.status}` };
      }
      const data = (await res.json()) as Record<string, unknown>;
      return {
        agentEnabled: data.agentEnabled !== false,
        verifierEnabled: data.verifierEnabled !== false,
        source: 'remote',
        healthy: true,
      };
    } catch {
      return { agentEnabled: false, verifierEnabled: false, source: 'fail-closed', healthy: false, reason: 'flag_store_unreachable' };
    }
  }

  const envAgent = (process.env.AGENT_ENABLED ?? 'true').toLowerCase();
  const envVer = (process.env.VERIFIER_ENABLED ?? 'true').toLowerCase();
  return {
    agentEnabled: envAgent !== 'false' && envAgent !== '0',
    verifierEnabled: envVer !== 'false' && envVer !== '0',
    source: 'env',
    healthy: true,
  };
}
