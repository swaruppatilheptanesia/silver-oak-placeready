/**
 * PlaceReady demo data — practice-video categories, sub-categories & videos.
 *
 * Enriches the Practice-videos library so the mobile Category + Sub-category dropdown filters and
 * the pager are demoable. Creates 3 categories, each with 3 sub-categories, and 18 videos spread
 * across them. Idempotent: a re-run deletes ONLY the three categories it owns (by name) + their
 * videos, then recreates them. It never touches the main demo-seed's "[PRDEMO] Placement Prep"
 * category/videos or anything attached to drives.
 *
 * Run:  cd placeready/backend && npx tsx prisma/demo-videos-seed.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// A small pool of real YouTube watch URLs (reused across entries — fine for a demo library).
const URLS = [
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://www.youtube.com/watch?v=RBSGKlAvoiM',
  'https://www.youtube.com/watch?v=hikpuBReMG4',
  'https://www.youtube.com/watch?v=kxPpCOSBH3c',
  'https://www.youtube.com/watch?v=8hly31xKli0',
  'https://www.youtube.com/watch?v=zOjov-2OZ0E',
];
let urlCursor = 0;
const nextUrl = () => URLS[urlCursor++ % URLS.length];

type V = { title: string; duration: string; note?: string };
type Sub = { name: string; videos: V[] };
type Cat = { name: string; sort: number; subs: Sub[] };

const CATEGORIES: Cat[] = [
  {
    name: 'Aptitude & Reasoning',
    sort: 1,
    subs: [
      {
        name: 'Quantitative Aptitude',
        videos: [
          { title: 'Percentages & Ratios — Speed Tricks', duration: '14:20', note: 'Shortcut methods for the most common aptitude questions.' },
          { title: 'Time, Speed & Distance Masterclass', duration: '18:05', note: 'Covers trains, boats & streams, relative speed.' },
        ],
      },
      {
        name: 'Logical Reasoning',
        videos: [
          { title: 'Blood Relations & Seating Arrangement', duration: '21:40' },
          { title: 'Syllogisms Made Easy', duration: '12:55', note: 'Venn-diagram approach.' },
        ],
      },
      {
        name: 'Verbal Ability',
        videos: [
          { title: 'Reading Comprehension Strategy', duration: '16:10' },
          { title: 'Sentence Correction — Grammar Rules', duration: '19:30' },
        ],
      },
    ],
  },
  {
    name: 'Technical & Coding',
    sort: 2,
    subs: [
      {
        name: 'Data Structures & Algorithms',
        videos: [
          { title: 'Arrays & Strings — Interview Patterns', duration: '24:10', note: 'Two-pointer & sliding window.' },
          { title: 'Trees & Graphs — Traversals', duration: '27:45' },
        ],
      },
      {
        name: 'Databases & SQL',
        videos: [
          { title: 'SQL Joins Explained', duration: '15:00' },
          { title: 'Writing Efficient Queries & Indexes', duration: '20:25' },
        ],
      },
      {
        name: 'System Design Basics',
        videos: [
          { title: 'Scalability 101', duration: '22:00', note: 'Load balancing, caching, sharding.' },
          { title: 'Designing a URL Shortener', duration: '25:35' },
        ],
      },
    ],
  },
  {
    name: 'Interview & Communication',
    sort: 3,
    subs: [
      {
        name: 'HR Interview',
        videos: [
          { title: 'Tell Me About Yourself — Perfect Answer', duration: '08:45', note: 'Structure + examples.' },
          { title: 'Handling "Your Weakness" Questions', duration: '09:30' },
        ],
      },
      {
        name: 'Group Discussion',
        videos: [
          { title: "Group Discussion Do's and Don'ts", duration: '10:05' },
          { title: 'How to Enter & Lead a GD', duration: '11:20' },
        ],
      },
      {
        name: 'Resume & Soft Skills',
        videos: [
          { title: 'Building a One-Page Tech Resume', duration: '13:15' },
          { title: 'Body Language & Confidence in Interviews', duration: '12:40' },
        ],
      },
    ],
  },
];

async function main() {
  console.log('PlaceReady demo seed — practice-video categories/subcategories/videos...\n');

  const tenant = await prisma.tenant.findFirst({ where: { slug: 'silver-oak-university' } });
  if (!tenant) throw new Error('PlaceReady tenant "silver-oak-university" not found.');
  const tenantId = tenant.id;

  const tpo = await prisma.user.findFirst({ where: { tenant_id: tenantId, role: 'tpo_admin' }, select: { id: true } });
  const createdBy = tpo?.id ?? null;

  const ownedNames = CATEGORIES.map((c) => c.name);

  // --- Idempotent cleanup: only the 3 categories this script owns (+ their videos) ---
  const existing = await prisma.prVideoCategory.findMany({
    where: { tenant_id: tenantId, name: { in: ownedNames } },
    select: { id: true },
  });
  if (existing.length) {
    const catIds = existing.map((c) => c.id);
    const del = await prisma.prPracticeVideo.deleteMany({ where: { tenant_id: tenantId, category_id: { in: catIds } } });
    await prisma.prVideoCategory.deleteMany({ where: { id: { in: catIds } } }); // cascades subcategories
    console.log(`Removed ${existing.length} previously-seeded categories + ${del.count} of their videos.`);
  }

  let catCount = 0;
  let subCount = 0;
  let vidCount = 0;

  for (const c of CATEGORIES) {
    const category = await prisma.prVideoCategory.create({
      data: { tenant_id: tenantId, name: c.name, sort_order: c.sort },
    });
    catCount += 1;

    let subSort = 0;
    for (const s of c.subs) {
      const sub = await prisma.prVideoSubCategory.create({
        data: { tenant_id: tenantId, category_id: category.id, name: s.name, sort_order: subSort++ },
      });
      subCount += 1;

      for (const v of s.videos) {
        await prisma.prPracticeVideo.create({
          data: {
            tenant_id: tenantId,
            title: v.title,
            url: nextUrl(),
            source: 'youtube',
            duration: v.duration,
            category_id: category.id,
            sub_category_id: sub.id,
            note: v.note ?? null,
            is_active: true,
            created_by: createdBy,
          },
        });
        vidCount += 1;
      }
    }
    console.log(`✓ ${c.name} — ${c.subs.length} sub-categories, ${c.subs.reduce((n, s) => n + s.videos.length, 0)} videos`);
  }

  console.log(`\n✅ Done: ${catCount} categories, ${subCount} sub-categories, ${vidCount} videos.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
