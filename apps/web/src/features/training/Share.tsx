import { type RecapSection } from "@sinew/domain";
import { Button, buttonClassName, Chip, EmptyState, ErrorState, PageHeader, Section, Skeleton, Snackbar } from "@sinew/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { useTrainingFormat } from "./format";
import { recapFor } from "./recap";
import styles from "./Share.module.css";
import { canShareFile, canvasToFile, downloadFile, drawStory, readTheme, shareFile, STORY_HEIGHT, STORY_WIDTH, type ShareOutcome } from "./storyCanvas";
import { STORY_DEFAULT, STORY_SECTIONS, storyContent, type StoryLabels } from "./storyModel";
import { useLog } from "./useTraining";

/**
 * `/training/log/session/:id/share` and `/training/log/activity/:id/share` — the workout as a picture for a story. The picture is drawn on
 * a canvas in this browser and leaves it only if the person shares or saves it: no server sees it. The sections to show are in the address
 * (`?show=`), so a reload keeps the same picture.
 */
export function Share({ kind, id }: { readonly kind: "session" | "activity"; readonly id: string }) {
  return <WithRuntime>{(runtime) => <Page runtime={runtime} kind={kind} id={id} />}</WithRuntime>;
}

const parseShow = (text: string | null): readonly RecapSection[] => {
  if (text === null) return STORY_DEFAULT;
  const wanted = new Set(text.split(","));
  return STORY_SECTIONS.filter((s) => wanted.has(s));
};

function Page({ runtime, kind, id }: { readonly runtime: AppRuntime; readonly kind: "session" | "activity"; readonly id: string }) {
  const format = useTrainingFormat();
  const { t, fmt } = format;
  const { locale } = useLocale();
  const state = useLog(runtime);
  const [params, setParams] = useSearchParams();
  const include = useMemo(() => parseShow(params.get("show")), [params]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawn, setDrawn] = useState(false);
  const here = `/training/log/${kind}/${id}`;

  const subject = useMemo(() => (state.status === "ready" ? recapFor(state, kind, id, include, locale) : null), [state, kind, id, include, locale]);
  const labels: StoryLabels = useMemo(
    () => ({ duration: t("log.time"), sets: t("story.sets"), volume: t("log.volume"), distance: t("log.distance"), pace: t("log.pace"), heartRate: t("story.heartRate"), elevation: t("log.elevation"), records: t("log.records"), kg: "kg", km: "km", pacePerKm: "/km", bpm: "bpm", meters: "m" }),
    [t],
  );
  const content = useMemo(() => (subject === null || !subject.recap.ok ? null : storyContent(subject.recap.value, labels, subject.day === undefined ? null : format.dateTime(subject.day, subject.activity?.startMinute))), [subject, labels, format]);
  const title = content?.title ?? (subject?.session !== undefined ? t("log.session") : format.sport(subject?.activity?.sport ?? ""));

  // Drawn in an effect after every change of content, on the same canvas: the picture is replaced in place, so the preview does not jump.
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d") ?? null;
    if (el === null || ctx === null || content === null) return;
    drawStory(ctx, content, readTheme(), "Sinew");
    setDrawn(true);
  }, [content]);

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const back = (
    <Link className={buttonClassName("text")} to={here}>
      {t("story.back")}
    </Link>
  );
  if (subject === null) {
    return (
      <>
        <PageHeader title={t("log.missing")} back={<Link className={buttonClassName("text")} to="/training/log">{t("log.back")}</Link>} />
        <EmptyState title={t("log.missing")}>{t("log.missingBody")}</EmptyState>
      </>
    );
  }
  const toggle = (section: RecapSection, on: boolean): void => {
    const next = new URLSearchParams(params);
    const set = new Set(include);
    if (on) set.add(section);
    else set.delete(section);
    next.set("show", STORY_SECTIONS.filter((s) => set.has(s)).join(","));
    setParams(next, { replace: true });
  };
  const run = async (mode: "share" | "download"): Promise<void> => {
    const el = canvas.current;
    if (el === null) return;
    const file = await canvasToFile(el, "sinew-story.png");
    if (file === null) return setNotice(t("story.failed"));
    const outcome: ShareOutcome = mode === "share" && canShareFile(file) ? await shareFile(file, title) : downloadFile(file);
    setNotice(outcome === "cancelled" ? null : t(outcome === "failed" ? "story.failed" : outcome === "shared" ? "story.shared" : "story.downloaded"));
  };
  const label = (s: RecapSection): string => t(`story.section.${s}`);

  return (
    <>
      <PageHeader title={t("story.title")} subtitle={t("story.lead")} back={back} />
      <div className={styles["layout"]}>
        <figure className={styles["preview"]}>
          <canvas ref={canvas} className={styles["canvas"]} width={STORY_WIDTH} height={STORY_HEIGHT} role="img" aria-label={t("story.preview")} data-drawn={drawn || undefined} />
        </figure>
        <div className={styles["controls"]}>
          <Section title={t("story.show")} description={t("story.showLead")}>
            <div className={styles["chips"]}>
              {STORY_SECTIONS.map((s) => (
                <Chip key={s} selected={include.includes(s)} onToggle={(on) => toggle(s, on)}>
                  {label(s)}
                </Chip>
              ))}
            </div>
          </Section>
          {content !== null && content.figures.length === 0 && content.records.length === 0 && <p className={styles["note"]}>{t("story.nothing")}</p>}
          <div className={styles["actions"]}>
            <Button variant="filled" onClick={() => void run("share")}>
              {t("story.share")}
            </Button>
            <Button variant="tonal" onClick={() => void run("download")}>
              {t("story.download")}
            </Button>
          </div>
          <p className={styles["note"]}>{t("story.privacy")}</p>
        </div>
      </div>
      {notice !== null && <Snackbar>{notice}</Snackbar>}
    </>
  );
}
