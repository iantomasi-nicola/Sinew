import { ActionBar, Button, Callout, Metric, MetricGrid, ProvenanceBadge, Section, Snackbar, Switch } from "@sinew/ui";
import { useState } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatDay, formatNumber } from "../checkin/format";
import type { ScaleSecrets } from "./credentials";
import { SCALE_MESSAGES, type ScaleKey } from "./messages";
import { dayOf, saveWeighing, startsInProtocol, undoSaved, weighInIdFor, WEIGH_INS } from "./record";
import styles from "./Scale.module.css";
import { useScalePort } from "./ScalePortContext";
import { useScan } from "./useScan";

type Notice = { readonly kind: "saved"; readonly id: string } | { readonly kind: "undone" } | { readonly kind: "failed" };

/** Listening, the reading received and the one-tap save. */
export function WeighSection({ runtime, secrets }: { readonly runtime: AppRuntime; readonly secrets: ScaleSecrets }) {
  const t = useCatalog(SCALE_MESSAGES);
  const { locale } = useLocale();
  const port = useScalePort();
  const scan = useScan(port, secrets);
  const stored = useCollection(runtime, WEIGH_INS);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  /** The person's choice for THIS weighing; a new weighing starts again from the morning window. */
  const [protocolChoice, setProtocolChoice] = useState<{ readonly id: string; readonly on: boolean } | null>(null);
  const hasKey = secrets.key !== null;
  const listening = scan.phase === "listening" || scan.phase === "asking";
  const weighing = scan.weighing;
  const already = weighing !== null && stored.status === "ready" && stored.records.some((r) => r.id === weighInIdFor(weighing));
  const weighingId = weighing === null ? null : weighInIdFor(weighing);
  const inProtocol = weighing === null ? false : protocolChoice !== null && protocolChoice.id === weighingId ? protocolChoice.on : startsInProtocol(weighing);
  const number = (value: number | undefined, digits: number): string | null => (value === undefined ? null : formatNumber(value, locale, digits));

  async function save(): Promise<void> {
    if (weighing === null) return;
    setBusy(true);
    const id = await saveWeighing(runtime.data.ctx, weighing, inProtocol);
    setBusy(false);
    if (id === null) {
      setNotice({ kind: "failed" });
      return;
    }
    setNotice({ kind: "saved", id });
    scan.clear();
  }

  async function undo(id: string): Promise<void> {
    setNotice((await undoSaved(runtime.data.ctx, id)) ? { kind: "undone" } : { kind: "failed" });
  }

  const status = ((): ScaleKey | null => {
    switch (scan.phase) {
      case "asking":
        return "scale.weigh.asking";
      case "listening":
        return weighing === null && scan.failure === null ? "scale.weigh.listening" : null;
      case "unsupported":
        return "scale.weigh.unsupported";
      case "denied":
        return "scale.weigh.denied";
      case "cancelled":
        return "scale.weigh.cancelled";
      case "failed":
        return "scale.weigh.failed";
      default:
        return null;
    }
  })();

  return (
    <Section title={t("scale.weigh.title")} description={t("scale.need.body")}>
      <div className={styles["stack"]}>
        {!port.supported && <Callout>{t("scale.weigh.unsupported")}</Callout>}
        {port.supported && !hasKey && <p className={styles["lead"]}>{t("scale.weigh.needKey")}</p>}
        {port.supported && hasKey && (
          <ActionBar
            primary={
              listening ? (
                <Button variant="tonal" onClick={scan.stop}>
                  {t("scale.weigh.stop")}
                </Button>
              ) : (
                <Button onClick={scan.start}>{t("scale.weigh.start")}</Button>
              )
            }
          />
        )}
        {port.supported && status !== null && (
          <p className={scan.phase === "listening" ? styles["listening"] : styles["status"]} role="status">
            {scan.phase === "listening" && <span className={styles["pulse"]} aria-hidden="true" />}
            {t(status)}
          </p>
        )}
        {scan.phase === "listening" && weighing === null && scan.failure !== null && (
          <p className={styles["problem"]} role="alert">
            {t(`scale.fail.${scan.failure}`)}
          </p>
        )}
        {weighing !== null && (
          <div className={styles["stack"]}>
              <ProvenanceBadge provenance="measured" label={t("scale.got.provenance")} />
              <MetricGrid label={t("scale.got.title")}>
                <Metric label={t("scale.got.weight")} value={number(weighing.weightKg, 1)} unit={t("scale.unit.kg")} size="display" />
                <Metric label={t("scale.got.i50")} value={number(weighing.impedance50kHzOhm, 1)} unit={t("scale.unit.ohm")} />
                <Metric label={t("scale.got.i250")} value={number(weighing.impedance250kHzOhm, 1)} unit={t("scale.unit.ohm")} />
                <Metric label={t("scale.got.heart")} value={number(weighing.heartRate, 0)} unit={t("scale.unit.bpm")} />
              </MetricGrid>
              <p className={styles["note"]}>{weighing.complete ? t("scale.got.complete") : t("scale.got.partial")}</p>
              <div>
                <Switch checked={inProtocol} onChange={(on) => weighingId !== null && setProtocolChoice({ id: weighingId, on })}>
                  {t("scale.got.protocol")}
                </Switch>
                <p className={styles["note"]}>{t("scale.got.protocolHint")}</p>
              </div>
              <p className={styles["note"]}>{fill(t("scale.got.scope"), { day: formatDay(dayOf(weighing), locale) })}</p>
              {already && <p className={styles["note"]}>{t("scale.got.already")}</p>}
              <ActionBar
                label={t("scale.got.title")}
                primary={
                  <Button busy={busy} disabled={already} onClick={() => void save()}>
                    {t("scale.got.save")}
                  </Button>
                }
                tertiary={
                  <Button variant="text" onClick={scan.clear}>
                    {t("scale.got.discard")}
                  </Button>
                }
              />
          </div>
        )}
      </div>
      {notice !== null && (
        <Snackbar
          error={notice.kind === "failed"}
          {...(notice.kind === "saved"
            ? {
                action: (
                  <Button variant="text" onClick={() => void undo(notice.id)}>
                    {t("scale.got.undo")}
                  </Button>
                ),
              }
            : {})}
        >
          {notice.kind === "saved" ? t("scale.got.saved") : notice.kind === "undone" ? t("scale.got.undone") : t("scale.got.saveFailed")}
        </Snackbar>
      )}
    </Section>
  );
}
