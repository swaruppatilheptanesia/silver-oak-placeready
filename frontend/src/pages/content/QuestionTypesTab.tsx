import { useQuery } from "@tanstack/react-query";
import { questionBankService, type QuestionTypeDef } from "@/services/placereadyService";
import { Badge } from "@/components/ui/badge";

const EVAL_LABEL: Record<QuestionTypeDef["evaluation"], string> = {
  auto: "Auto-scored",
  ai: "AI-evaluated",
  manual: "Manual review",
};
const EVAL_VARIANT: Record<QuestionTypeDef["evaluation"], "default" | "secondary" | "outline"> = {
  auto: "default",
  ai: "secondary",
  manual: "outline",
};

export default function QuestionTypesTab() {
  const { data: types = [], isLoading } = useQuery({
    queryKey: ["pr", "question-types"],
    queryFn: () => questionBankService.questionTypes(),
  });

  const byCategory = types.reduce<Record<string, QuestionTypeDef[]>>((acc, t) => {
    (acc[t.category] ??= []).push(t);
    return acc;
  }, {});

  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;

  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground">
        The fixed catalogue of question formats. Each format is auto-scored, AI-evaluated, or sent for manual
        review. This library is read-only — pick from it when authoring questions.
      </p>
      <div className="space-y-6">
        {Object.entries(byCategory).map(([category, items]) => (
          <div key={category}>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{category}</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((t) => (
                <div key={t.key} className="rounded-xl border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{t.name}</span>
                    <Badge variant={EVAL_VARIANT[t.evaluation]}>{EVAL_LABEL[t.evaluation]}</Badge>
                  </div>
                  <div className="mt-1 font-mono text-xs text-muted-foreground">{t.key}</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
