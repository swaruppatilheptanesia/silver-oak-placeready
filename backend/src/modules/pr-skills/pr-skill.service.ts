/**
 * Skill master (SR 38). Questions are tagged with skill ids (PrQuestion.skill_ids) so reports can break
 * scores down by skill. A skill in use can't be deleted — deactivate it instead (hidden from pickers and
 * import, kept on the questions already tagged).
 */
import { prisma } from '../../config/database';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors';
import type { CreateSkillInput, UpdateSkillInput } from './pr-skill.schema';

async function usageCount(tenantId: string, skillId: string) {
  return prisma.prQuestion.count({ where: { tenant_id: tenantId, skill_ids: { has: skillId } } });
}

async function assertNameFree(tenantId: string, name: string, exceptId?: string) {
  const clash = await prisma.prSkill.findFirst({
    where: { tenant_id: tenantId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ConflictError(`A skill named "${name}" already exists`, 'PR_SKILL_EXISTS');
}

async function requireSkill(id: string, tenantId: string) {
  const s = await prisma.prSkill.findFirst({ where: { id, tenant_id: tenantId } });
  if (!s) throw new NotFoundError('Skill', 'PR_SKILL_NOT_FOUND');
  return s;
}

/** All skills (active + inactive) with how many questions use each. */
export async function listSkills(tenantId: string) {
  const [skills, questions] = await Promise.all([
    prisma.prSkill.findMany({ where: { tenant_id: tenantId }, orderBy: { name: 'asc' } }),
    prisma.prQuestion.findMany({ where: { tenant_id: tenantId, NOT: { skill_ids: { isEmpty: true } } }, select: { skill_ids: true } }),
  ]);
  const usage = new Map<string, number>();
  for (const q of questions) for (const id of q.skill_ids) usage.set(id, (usage.get(id) ?? 0) + 1);
  return {
    data: skills.map((s) => ({ id: s.id, name: s.name, is_active: s.is_active, question_count: usage.get(s.id) ?? 0, created_at: s.created_at })),
  };
}

export async function createSkill(tenantId: string, data: CreateSkillInput) {
  await assertNameFree(tenantId, data.name);
  const s = await prisma.prSkill.create({ data: { tenant_id: tenantId, name: data.name } });
  return { id: s.id, name: s.name, is_active: s.is_active, question_count: 0, created_at: s.created_at };
}

export async function updateSkill(id: string, tenantId: string, data: UpdateSkillInput) {
  await requireSkill(id, tenantId);
  if (data.name !== undefined) await assertNameFree(tenantId, data.name, id);
  const s = await prisma.prSkill.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.is_active !== undefined ? { is_active: data.is_active } : {}),
    },
  });
  return { id: s.id, name: s.name, is_active: s.is_active, question_count: await usageCount(tenantId, id), created_at: s.created_at };
}

export async function deleteSkill(id: string, tenantId: string) {
  await requireSkill(id, tenantId);
  const used = await usageCount(tenantId, id);
  if (used > 0) {
    throw new ConflictError(`This skill is tagged on ${used} question${used === 1 ? '' : 's'} — deactivate it instead`, 'PR_SKILL_IN_USE');
  }
  await prisma.prSkill.delete({ where: { id } });
  return { success: true };
}

/**
 * Validate question skill ids against the tenant's master. Inactive skills are rejected unless listed in
 * `keepIds` (a question may keep a tag it already had after the skill was deactivated).
 * @throws ValidationError when an id is unknown, or inactive and not kept
 */
export async function assertSkillIdsValid(tenantId: string, ids: string[], keepIds: string[] = []) {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return;
  const rows = await prisma.prSkill.findMany({ where: { tenant_id: tenantId, id: { in: unique } }, select: { id: true, is_active: true } });
  const found = new Map(rows.map((r) => [r.id, r.is_active]));
  const keep = new Set(keepIds);
  const bad = unique.filter((id) => !found.has(id) || (found.get(id) === false && !keep.has(id)));
  if (bad.length) {
    throw new ValidationError('Unknown or inactive skill', bad.map((id) => ({ field: 'skill_ids', message: `Skill ${id} is unknown or inactive` })));
  }
}

/** id → name for a set of skill ids (any status). */
export async function skillNameMap(tenantId: string, ids: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return new Map();
  const rows = await prisma.prSkill.findMany({ where: { tenant_id: tenantId, id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
}
