import { Button, buttonClassName, ErrorState, PageHeader, SegmentedControl, Skeleton, Snackbar } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { fill } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { useToday } from "../pantry/useKitchen";
import { useTrainingFormat } from "./format";
import { GoalsTab } from "./GoalsTab";
import { RecordsTab } from "./RecordsTab";
import { TrainingTabs } from "./TrainingTabs";
import { useRecords } from "./useTraining";
import { ZonesTab } from "./ZonesTab";
import shared from "./Training.module.css";

/** `/training/records` — personal records, the running domains and the goals: three tabs of one page, each a real URL (`?tab=`). */
export function Records() {
  return <WithRuntime>{(runtime) => <RecordsScreen runtime={runtime} />}</WithRuntime>;
}

type Tab = "records" | "zones" | "goals";
const TABS: readonly Tab[] = ["records", "zones", "goals"];

export interface Notice {
  readonly text: string;
  readonly undo?: () => void;
}

function RecordsScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useTrainingFormat();
  const { t, fmt } = format;
  const today = useToday(runtime);
  const state = useRecords(runtime);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<Notice | null>(null);
  const requested = params.get("tab");
  const tab: Tab = TABS.find((x) => x === requested) ?? "records";

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const problems: Problem[] = state.unreadable.map((row) => ({ kind: "unreadable", row }));

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("rec.lead")}
        action={
          tab === "zones" ? undefined : (
            <Link className={buttonClassName("filled")} to={tab === "goals" ? "/training/records?tab=goals&sheet=add" : "/training/records?sheet=add"}>
              {tab === "goals" ? t("g.add") : t("rec.add")}
            </Link>
          )
        }
      />
      <TrainingTabs current="records" format={format} />
      <div className={shared["segment"]}>
      <SegmentedControl
        label={t("rec.tabs")}
        value={tab}
        options={[
          { value: "records", label: t("rec.tab.records") },
          { value: "zones", label: t("rec.tab.zones") },
          { value: "goals", label: t("rec.tab.goals") },
        ]}
        onChange={(value) => void navigate(`/training/records${value === "records" ? "" : `?tab=${value}`}`, { replace: true })}
      />
      </div>
      {tab === "records" && <RecordsTab runtime={runtime} records={state.records} today={today} format={format} params={params} say={setNotice} />}
      {tab === "zones" && <ZonesTab records={state.records} format={format} />}
      {tab === "goals" && <GoalsTab runtime={runtime} goals={state.goals} today={today} format={format} params={params} say={setNotice} />}
      <Problems problems={problems} foods={new Map()} />
      {notice !== null && (
        <Snackbar
          action={
            notice.undo === undefined ? undefined : (
              <Button
                variant="text"
                onClick={() => {
                  notice.undo?.();
                  setNotice(null);
                }}
              >
                {t("undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
