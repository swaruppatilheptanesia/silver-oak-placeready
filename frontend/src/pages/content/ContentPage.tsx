import { useState } from "react";
import { PageContainer } from "@/components/pr/kit";
import { cn } from "@/lib/utils";
import QuestionBanksTab from "./QuestionBanksTab";
import TestTypesTab from "./TestTypesTab";
import SkillsTab from "./SkillsTab";

// NOTE: "Question Types" is intentionally hidden per product decision — the tab is not
// rendered, but QuestionTypesTab.tsx is kept for when it's re-surfaced. The Assessment
// Builder now lives behind the "New bank" button inside the Question Banks tab.
type Tab = "banks" | "types" | "skills";

const TABS: { k: Tab; label: string }[] = [
  { k: "banks", label: "Question Banks" },
  { k: "types", label: "Test Type Master" },
  { k: "skills", label: "Skills" },
];

export default function ContentPage() {
  const [tab, setTab] = useState<Tab>("banks");

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Question Banks</h1>
        <p className="mt-[7px] max-w-[640px] text-sm leading-relaxed text-muted-foreground">
          Question banks and the test type master — one place to create and manage questions across every test and
          placement drive. Each question carries its own question type and test type.
        </p>
      </div>

      <div className="mb-5 flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.k}
            onClick={() => setTab(t.k)}
            className={cn(
              "flex h-10 items-center border-b-2 px-4 text-[13.5px] font-semibold transition-colors",
              tab === t.k ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "banks" && <QuestionBanksTab />}
      {tab === "types" && <TestTypesTab />}
      {tab === "skills" && <SkillsTab />}
    </PageContainer>
  );
}
