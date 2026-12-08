import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
  CreateSubCategoryInput,
  UpdateSubCategoryInput,
  CreateCompanyInput,
  UpdateCompanyInput,
  CreateVideoInput,
  UpdateVideoInput,
  QueryVideosInput,
} from './pr-video.schema';

function uniqueGuard(err: unknown, message: string, code: string): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    throw new ConflictError(message, code);
  }
  throw err as Error;
}

// ---- Categories ----

export async function listCategories(tenantId: string) {
  const rows = await prisma.prVideoCategory.findMany({
    where: { tenant_id: tenantId },
    include: {
      subcategories: { orderBy: [{ sort_order: 'asc' }, { name: 'asc' }] },
      _count: { select: { videos: true } },
    },
    orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
  });
  return { data: rows };
}

export async function createCategory(tenantId: string, data: CreateCategoryInput) {
  try {
    return await prisma.prVideoCategory.create({
      data: { tenant_id: tenantId, name: data.name, sort_order: data.sort_order ?? 0 },
    });
  } catch (err) {
    uniqueGuard(err, 'A category with this name already exists.', 'PR_VIDEO_CATEGORY_EXISTS');
  }
}

async function requireCategory(id: string, tenantId: string) {
  const cat = await prisma.prVideoCategory.findFirst({ where: { id, tenant_id: tenantId } });
  if (!cat) throw new NotFoundError('Video category', 'PR_VIDEO_CATEGORY_NOT_FOUND');
  return cat;
}

export async function updateCategory(id: string, tenantId: string, data: UpdateCategoryInput) {
  await requireCategory(id, tenantId);
  try {
    return await prisma.prVideoCategory.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.sort_order !== undefined ? { sort_order: data.sort_order } : {}),
      },
    });
  } catch (err) {
    uniqueGuard(err, 'A category with this name already exists.', 'PR_VIDEO_CATEGORY_EXISTS');
  }
}

export async function deleteCategory(id: string, tenantId: string) {
  await requireCategory(id, tenantId);
  await prisma.prVideoCategory.delete({ where: { id } }); // cascades subcategories; videos' FKs set null
  return { success: true };
}

// ---- Sub-categories ----

export async function createSubCategory(tenantId: string, data: CreateSubCategoryInput) {
  await requireCategory(data.category_id, tenantId);
  try {
    return await prisma.prVideoSubCategory.create({
      data: {
        tenant_id: tenantId,
        category_id: data.category_id,
        name: data.name,
        sort_order: data.sort_order ?? 0,
      },
    });
  } catch (err) {
    uniqueGuard(err, 'A sub-category with this name already exists in this category.', 'PR_VIDEO_SUBCATEGORY_EXISTS');
  }
}

async function requireSubCategory(id: string, tenantId: string) {
  const sub = await prisma.prVideoSubCategory.findFirst({ where: { id, tenant_id: tenantId } });
  if (!sub) throw new NotFoundError('Video sub-category', 'PR_VIDEO_SUBCATEGORY_NOT_FOUND');
  return sub;
}

export async function updateSubCategory(id: string, tenantId: string, data: UpdateSubCategoryInput) {
  await requireSubCategory(id, tenantId);
  try {
    return await prisma.prVideoSubCategory.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.sort_order !== undefined ? { sort_order: data.sort_order } : {}),
      },
    });
  } catch (err) {
    uniqueGuard(err, 'A sub-category with this name already exists in this category.', 'PR_VIDEO_SUBCATEGORY_EXISTS');
  }
}

export async function deleteSubCategory(id: string, tenantId: string) {
  await requireSubCategory(id, tenantId);
  await prisma.prVideoSubCategory.delete({ where: { id } });
  return { success: true };
}

// ---- Companies (SR 46) ----

export async function listCompanies(tenantId: string) {
  const rows = await prisma.prVideoCompany.findMany({
    where: { tenant_id: tenantId },
    include: { _count: { select: { videos: true } } },
    orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
  });
  return { data: rows };
}

export async function createCompany(tenantId: string, data: CreateCompanyInput) {
  try {
    return await prisma.prVideoCompany.create({
      data: { tenant_id: tenantId, name: data.name, sort_order: data.sort_order ?? 0 },
    });
  } catch (err) {
    uniqueGuard(err, 'A company with this name already exists.', 'PR_VIDEO_COMPANY_EXISTS');
  }
}

async function requireCompany(id: string, tenantId: string) {
  const company = await prisma.prVideoCompany.findFirst({ where: { id, tenant_id: tenantId } });
  if (!company) throw new NotFoundError('Video company', 'PR_VIDEO_COMPANY_NOT_FOUND');
  return company;
}

export async function updateCompany(id: string, tenantId: string, data: UpdateCompanyInput) {
  await requireCompany(id, tenantId);
  try {
    return await prisma.prVideoCompany.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.sort_order !== undefined ? { sort_order: data.sort_order } : {}),
      },
    });
  } catch (err) {
    uniqueGuard(err, 'A company with this name already exists.', 'PR_VIDEO_COMPANY_EXISTS');
  }
}

export async function deleteCompany(id: string, tenantId: string) {
  await requireCompany(id, tenantId);
  await prisma.prVideoCompany.delete({ where: { id } }); // videos keep playing; their company_id is set null
  return { success: true };
}

// ---- Videos ----

const VIDEO_INCLUDE = {
  category: { select: { id: true, name: true } },
  sub_category: { select: { id: true, name: true } },
  company: { select: { id: true, name: true } },
} as const;

export async function listVideos(tenantId: string, query: QueryVideosInput) {
  const where: Prisma.PrPracticeVideoWhereInput = { tenant_id: tenantId };
  if (query.category_id) where.category_id = query.category_id;
  if (query.sub_category_id) where.sub_category_id = query.sub_category_id;
  if (query.company_id) where.company_id = query.company_id;
  if (query.active === 'true') where.is_active = true;
  if (query.active === 'false') where.is_active = false;
  if (query.search) where.title = { contains: query.search, mode: 'insensitive' };

  const page = query.page ?? 1;
  const limit = query.limit; // undefined → return all rows (web-console behaviour)
  const paginate = typeof limit === 'number';

  const include = VIDEO_INCLUDE;

  const [total, rows] = await Promise.all([
    prisma.prPracticeVideo.count({ where }),
    prisma.prPracticeVideo.findMany({
      where,
      include,
      orderBy: { created_at: 'desc' },
      ...(paginate ? { skip: (page - 1) * limit!, take: limit } : {}),
    }),
  ]);

  const effectiveLimit = paginate ? limit! : Math.max(total, 1);
  const totalPages = Math.max(1, Math.ceil(total / effectiveLimit));
  return {
    data: rows,
    pagination: {
      page: paginate ? page : 1,
      limit: effectiveLimit,
      total,
      total_pages: totalPages,
      has_next: paginate ? page < totalPages : false,
      has_prev: paginate ? page > 1 : false,
    },
  };
}

async function validateVideoRefs(
  tenantId: string,
  categoryId?: string | null,
  subCategoryId?: string | null,
  companyId?: string | null,
) {
  if (companyId) await requireCompany(companyId, tenantId);
  if (categoryId) await requireCategory(categoryId, tenantId);
  if (subCategoryId) {
    const sub = await requireSubCategory(subCategoryId, tenantId);
    if (categoryId && sub.category_id !== categoryId) {
      throw new ConflictError('Sub-category does not belong to the selected category.', 'PR_VIDEO_SUBCATEGORY_MISMATCH');
    }
  }
}

export async function createVideo(tenantId: string, userId: string, data: CreateVideoInput) {
  await validateVideoRefs(tenantId, data.category_id, data.sub_category_id, data.company_id);
  return prisma.prPracticeVideo.create({
    data: {
      tenant_id: tenantId,
      title: data.title,
      url: data.url,
      source: data.source ?? 'youtube',
      duration: data.duration ?? null,
      category_id: data.category_id ?? null,
      sub_category_id: data.sub_category_id ?? null,
      company_id: data.company_id ?? null,
      note: data.note ?? null,
      is_active: data.is_active ?? true,
      created_by: userId,
    },
    include: VIDEO_INCLUDE,
  });
}

async function requireVideo(id: string, tenantId: string) {
  const v = await prisma.prPracticeVideo.findFirst({ where: { id, tenant_id: tenantId } });
  if (!v) throw new NotFoundError('Practice video', 'PR_PRACTICE_VIDEO_NOT_FOUND');
  return v;
}

export async function updateVideo(id: string, tenantId: string, data: UpdateVideoInput) {
  await requireVideo(id, tenantId);
  await validateVideoRefs(tenantId, data.category_id, data.sub_category_id, data.company_id);
  return prisma.prPracticeVideo.update({
    where: { id },
    data: {
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.url !== undefined ? { url: data.url } : {}),
      ...(data.source !== undefined ? { source: data.source } : {}),
      ...(data.duration !== undefined ? { duration: data.duration } : {}),
      ...(data.category_id !== undefined ? { category_id: data.category_id } : {}),
      ...(data.sub_category_id !== undefined ? { sub_category_id: data.sub_category_id } : {}),
      ...(data.company_id !== undefined ? { company_id: data.company_id } : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
      ...(data.is_active !== undefined ? { is_active: data.is_active } : {}),
    },
    include: VIDEO_INCLUDE,
  });
}

export async function deleteVideo(id: string, tenantId: string) {
  await requireVideo(id, tenantId);
  await prisma.prPracticeVideo.delete({ where: { id } });
  return { success: true };
}

/**
 * Record a student's viewing of a practice video (SR 44). One row per (student, video): progress only
 * ever moves forward, `completed` sticks once true (or at ≥ 90%), and a call starting from 0% after an
 * earlier view counts as a re-watch.
 */
export async function recordVideoProgress(tenantId: string, studentId: string, videoId: string, input: { progress_pct: number; completed?: boolean }) {
  await requireVideo(videoId, tenantId);
  const done = input.completed === true || input.progress_pct >= 90;
  const existing = await prisma.prVideoView.findUnique({ where: { student_id_video_id: { student_id: studentId, video_id: videoId } } });
  const now = new Date();
  const row = existing
    ? await prisma.prVideoView.update({
        where: { id: existing.id },
        data: {
          progress_pct: Math.max(existing.progress_pct, input.progress_pct),
          completed: existing.completed || done,
          views: input.progress_pct === 0 ? existing.views + 1 : existing.views,
          last_viewed_at: now,
        },
      })
    : await prisma.prVideoView.create({
        data: { tenant_id: tenantId, student_id: studentId, video_id: videoId, progress_pct: input.progress_pct, completed: done, first_viewed_at: now, last_viewed_at: now },
      });
  return { progress_pct: row.progress_pct, completed: row.completed, views: row.views };
}
