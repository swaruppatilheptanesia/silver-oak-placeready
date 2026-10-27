/**
 * Batch J — copy nudges sent BEFORE the unified notification feed into it, so they don't vanish from the
 * student app (the app's bell now reads pr_notifications instead of pr_nudge_recipients).
 *
 * One notification per nudge receipt, keeping the original send time and read state. Idempotent: a receipt
 * that already has a matching notification (same user + data.nudge_id) is skipped. No push is sent.
 *
 * Usage (from placeready/backend/, after `npx prisma migrate dev --name pr_notifications`):
 *   npx tsx scripts/backfill-nudge-notifications.ts           # dry-run: report counts
 *   npx tsx scripts/backfill-nudge-notifications.ts --apply   # write
 */

import { prisma } from '../src/config/database';

const APPLY = process.argv.includes('--apply');

async function main() {
  console.log(`Backfill nudge → notification feed — ${APPLY ? 'APPLY (writing)' : 'DRY-RUN (no writes)'}`);

  const receipts = await prisma.prNudgeRecipient.findMany({
    include: { nudge: { select: { id: true, title: true, message: true, created_at: true } } },
  });
  const students = await prisma.student.findMany({
    where: { id: { in: [...new Set(receipts.map((r) => r.student_id))] } },
    select: { id: true, user_id: true },
  });
  const userOf = new Map(students.map((s) => [s.id, s.user_id]));

  const existing = await prisma.prNotification.findMany({ where: { type: 'nudge' }, select: { user_id: true, data: true } });
  const done = new Set(existing.map((n) => `${n.user_id}:${(n.data as { nudge_id?: string } | null)?.nudge_id ?? ''}`));

  let unmatched = 0;
  const rows = receipts.flatMap((r) => {
    const userId = userOf.get(r.student_id);
    if (!userId) {
      unmatched += 1;
      return [];
    }
    if (done.has(`${userId}:${r.nudge_id}`)) return [];
    return [
      {
        tenant_id: r.tenant_id,
        user_id: userId,
        type: 'nudge',
        title: (r.nudge.title?.trim() || 'Message from your TPO').slice(0, 200),
        body: r.nudge.message,
        data: { route: 'inbox', nudge_id: r.nudge_id },
        read: r.read,
        read_at: r.read_at,
        created_at: r.nudge.created_at,
      },
    ];
  });

  console.log(`Receipts: ${receipts.length} · to create: ${rows.length} · already copied: ${receipts.length - rows.length - unmatched} · no local student: ${unmatched}`);
  if (APPLY && rows.length) {
    const { count } = await prisma.prNotification.createMany({ data: rows });
    console.log(`Created ${count} notifications.`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
