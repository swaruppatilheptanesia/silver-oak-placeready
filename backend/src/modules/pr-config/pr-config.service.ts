import { prisma } from '../../config/database';
import { writeAudit, type AuditActor } from '../../shared/utils/audit';
import { FEATURE_FLAG_KEYS, type FeatureFlagKey, type UpdateConfigInput } from './pr-config.schema';

const FLAGS_KEY = 'feature_flags';

export type FeatureFlags = Record<FeatureFlagKey, boolean>;

// Staged go-live / kill switches — default ON; turning one off degrades its surface gracefully.
export const DEFAULT_FLAGS: FeatureFlags = {
  voice_practice_enabled: true,
  ai_assessments_enabled: true,
  auto_jd_extract_enabled: true,
  notifications_send_enabled: true,
};

// Read-only display constants (shown on the System Config screen).
const RETENTION = {
  audio_recordings: 'Auto-delete · 6 months',
  audit_standard: '3 years',
  audit_privileged: '7 years',
};
const HOSTING = 'All data is stored and processed in the India region. Cross-border AI processing is per-student consent.';

/** Stored flags merged over defaults (so a new flag key is always present). */
export async function getFeatureFlags(tenantId: string): Promise<FeatureFlags> {
  const row = await prisma.prSetting.findUnique({ where: { tenant_id_key: { tenant_id: tenantId, key: FLAGS_KEY } } });
  const stored = (row?.value ?? {}) as Partial<FeatureFlags>;
  const merged = { ...DEFAULT_FLAGS };
  for (const k of FEATURE_FLAG_KEYS) if (typeof stored[k] === 'boolean') merged[k] = stored[k] as boolean;
  return merged;
}

export async function getConfig(tenantId: string) {
  return { feature_flags: await getFeatureFlags(tenantId), retention: RETENTION, hosting: HOSTING };
}

export async function updateConfig(tenantId: string, actor: AuditActor, input: UpdateConfigInput) {
  const current = await getFeatureFlags(tenantId);
  const next: FeatureFlags = { ...current, ...input.feature_flags };
  await prisma.prSetting.upsert({
    where: { tenant_id_key: { tenant_id: tenantId, key: FLAGS_KEY } },
    create: { tenant_id: tenantId, key: FLAGS_KEY, value: next as object, updated_by: actor.id ?? null },
    update: { value: next as object, updated_by: actor.id ?? null },
  });
  // Record only the flags that actually changed.
  const changed: Record<string, { from: boolean; to: boolean }> = {};
  for (const k of FEATURE_FLAG_KEYS) if (current[k] !== next[k]) changed[k] = { from: current[k], to: next[k] };
  if (Object.keys(changed).length) {
    try {
      await writeAudit(tenantId, actor, { action: 'config.update', target_type: 'feature_flags', tier: 'privileged', meta: { changed } });
    } catch {
      /* best-effort */
    }
  }
  return { feature_flags: next, retention: RETENTION, hosting: HOSTING };
}
