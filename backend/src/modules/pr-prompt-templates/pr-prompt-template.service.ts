/**
 * AI interview prompt library (SR 14): read-only built-in examples (SR 15) + prompts saved by the tenant's
 * TPO staff. Saved prompts are shared with everyone who can edit test types; only the author or a TPO Head
 * (tpo_admin / super_admin) can edit or delete one.
 */
import { prisma } from '../../config/database';
import { AuthorizationError, NotFoundError } from '../../shared/errors';
import { BUILTIN_PROMPTS } from './builtin-prompts';
import type { CreatePromptInput, UpdatePromptInput } from './pr-prompt-template.schema';

type Actor = { id: string; name: string | null; role: string };

const HEAD_ROLES = new Set(['tpo_admin', 'super_admin']);

function canManage(actor: Actor, createdBy: string | null) {
  return HEAD_ROLES.has(actor.role) || (!!createdBy && createdBy === actor.id);
}

function mapRow(
  r: { id: string; name: string; category: string; body: string; created_by: string | null; created_by_name: string | null; created_at: Date; updated_at: Date },
  actor: Actor,
) {
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    body: r.body,
    is_builtin: false,
    created_by_name: r.created_by_name,
    created_at: r.created_at,
    updated_at: r.updated_at,
    can_manage: canManage(actor, r.created_by),
  };
}

/** Built-ins first, then the tenant's saved prompts (newest first). */
export async function listPrompts(tenantId: string, actor: Actor) {
  const rows = await prisma.prPromptTemplate.findMany({ where: { tenant_id: tenantId }, orderBy: { updated_at: 'desc' } });
  return {
    data: [
      ...BUILTIN_PROMPTS.map((b) => ({
        ...b,
        is_builtin: true,
        created_by_name: null,
        created_at: null,
        updated_at: null,
        can_manage: false,
      })),
      ...rows.map((r) => mapRow(r, actor)),
    ],
  };
}

export async function createPrompt(tenantId: string, actor: Actor, data: CreatePromptInput) {
  const row = await prisma.prPromptTemplate.create({
    data: { tenant_id: tenantId, name: data.name, category: data.category, body: data.body, created_by: actor.id, created_by_name: actor.name },
  });
  return mapRow(row, actor);
}

async function requireManageable(id: string, tenantId: string, actor: Actor) {
  const row = await prisma.prPromptTemplate.findFirst({ where: { id, tenant_id: tenantId } });
  if (!row) throw new NotFoundError('Prompt', 'PR_PROMPT_NOT_FOUND');
  if (!canManage(actor, row.created_by)) {
    throw new AuthorizationError('Only the author or the TPO Head can change this prompt', 'PR_PROMPT_NOT_OWNER');
  }
  return row;
}

export async function updatePrompt(id: string, tenantId: string, actor: Actor, data: UpdatePromptInput) {
  await requireManageable(id, tenantId, actor);
  const row = await prisma.prPromptTemplate.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.category !== undefined ? { category: data.category } : {}),
      ...(data.body !== undefined ? { body: data.body } : {}),
    },
  });
  return mapRow(row, actor);
}

export async function deletePrompt(id: string, tenantId: string, actor: Actor) {
  await requireManageable(id, tenantId, actor);
  await prisma.prPromptTemplate.delete({ where: { id } });
  return { success: true };
}
