import { Button, buttonClassName, Disclosure, ErrorState, PageHeader, Skeleton, Snackbar } from "@sinew/ui";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { fill } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { useToday } from "../pantry/useKitchen";
import { useTrainingFormat } from "./format";
import { GoalsTab } from "./GoalsTab";
import { RecordSuggestions } from "./RecordSuggestions";
import { RecordsTab } from "./RecordsTab";
import { useLog, useRecords } from "./useTraining";
import { ZonesTab } from "./ZonesTab";

/** `/training/records` — personal records and goals as sections of one page, and the running domains in a closed section (`?tab=zones` opens it). */
export function Records() {
  return <WithRuntime>{(runtime) => <RecordsScreen runtime={runtime} />}</WithRuntime>;
}

export interface Notice {
  readonly text: string;
  readonly undo?: () => void;
}

function RecordsScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useTrainingFormat();
  const { t, fmt } = format;
  const today = useToday(runtime);
  const state = useRecords(runtime);
  const log = useLog(runtime);
  const [params] = useSearchParams();
  const [notice, setNotice] = useState<Notice | null>(null);

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const problems: Problem[] = state.unreadable.map((row) => ({ kind: "unreadable", row }));

  return (
    <>
      <PageHeader
        title={t("rec.page")}
        subtitle={t("rec.lead")}
        action={
          <Link className={buttonClassName("filled")} to="/training/records?sheet=add">
            {t("rec.add")}
          </Link>
        }
      />
      {log.status === "ready" && <RecordSuggestions runtime={runtime} sessions={log.sessions} records={state.records} dismissed={log.dismissed} format={format} say={setNotice} />}
      <RecordsTab runtime={runtime} records={state.records} today={today} format={format} params={params} say={setNotice} />
      <GoalsTab runtime={runtime} goals={state.goals} records={state.records} today={today} format={format} params={params} say={setNotice} />
      <Disclosure title={t("rec.tab.zones")} open={params.get("tab") === "zones"}>
        <ZonesTab records={state.records} format={format} />
      </Disclosure>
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
