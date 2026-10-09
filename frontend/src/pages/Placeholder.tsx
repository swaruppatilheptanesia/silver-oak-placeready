import { PageContainer, PageHeader, EmptyState } from "@/components/pr/kit";

export default function Placeholder({ title }: { title: string }) {
  return (
    <PageContainer>
      <PageHeader title={title} />
      <EmptyState title="This screen is being built" hint="Coming up in the exact-design frontend build." />
    </PageContainer>
  );
}
