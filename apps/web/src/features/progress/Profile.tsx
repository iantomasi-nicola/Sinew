import { putRecord } from "@sinew/data";
import { DateField, ActionBar, Button, Card, ErrorState, Field, PageHeader, SegmentedControl, Skeleton } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useState } from "react";
import { useNavigate } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useT } from "../../i18n/LocaleProvider";
import { fill, todayIso } from "../checkin/format";
import { PROGRESS_MESSAGES } from "./messages";
import { HEIGHT_MAX_CM, HEIGHT_MIN_CM, OFFSET_LIMIT_KCAL, PROFILE_COLLECTION, PROFILE_ID, profileToData, readProfile, SEXES } from "./profile";
import { validateProfile, type ProfileFieldError, type ProfileValues } from "./profile-form";
import styles from "./Progress.module.css";

/** The few personal values the energy formulas need, and the person's own energy goal. */
export function Profile() {
  const t = useCatalog(PROGRESS_MESSAGES);
  const shell = useT();
  return (
    <>
      <PageHeader back={<BackLink to="/energy">{shell("nav.energy")}</BackLink>} title={t("profile.title")} subtitle={t("profile.lead")} />
      <div className={styles["narrow"]}>
        <WithRuntime>{(runtime) => <ProfileData runtime={runtime} />}</WithRuntime>
      </div>
    </>
  );
}

function ProfileData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const state = useCollection(runtime, PROFILE_COLLECTION);
  if (state.status === "failed") return <ErrorState retry title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  const read = readProfile(state.records);
  const saved: ProfileValues =
    read.status === "ok"
      ? {
          sex: read.profile.sex,
          birthDate: read.profile.birthDate,
          height: String(read.profile.heightCm),
          offset: read.profile.energyOffsetKcal === undefined ? "" : String(read.profile.energyOffsetKcal),
        }
      : { sex: null, birthDate: "", height: "", offset: "" };
  return <ProfileForm runtime={runtime} initial={saved} />;
}

function ProfileForm({ runtime, initial }: { readonly runtime: AppRuntime; readonly initial: ProfileValues }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const navigate = useNavigate();
  const [today] = useState(() => todayIso(runtime.data.ctx.now()));
  const dateFormat = useDateFieldFormat();
  const [values, setValues] = useState<ProfileValues>(initial);
  const [errors, setErrors] = useState<Partial<Record<"sex" | "birthDate" | "height" | "offset", ProfileFieldError>>>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const edit = (patch: Partial<ProfileValues>): void => {
    setValues({ ...values, ...patch });
    setErrors({});
    setFailed(false);
  };
  const message = (key: ProfileFieldError | undefined): string | undefined =>
    key === undefined ? undefined : fill(t(`profile.${key}`), { min: HEIGHT_MIN_CM, max: HEIGHT_MAX_CM, limit: OFFSET_LIMIT_KCAL });

  async function submit(): Promise<void> {
    const checked = validateProfile(values, today);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setBusy(true);
    const written = await putRecord(runtime.data.ctx, { collection: PROFILE_COLLECTION, id: PROFILE_ID }, profileToData(checked.profile));
    setBusy(false);
    if (!written.ok) {
      setFailed(true);
      return;
    }
    void navigate("/energy");
  }

  return (
    <Card>
      <form
        className={styles["form"]}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !busy) {
            event.preventDefault();
            void submit();
          }
        }}
      >
        <div className={styles["field"]}>
          <span className={styles["label"]}>
            {t("profile.sex")}
          </span>
          <SegmentedControl label={t("profile.sex")} value={values.sex} options={SEXES.map((sex) => ({ value: sex, label: t(`profile.sex.${sex}`) }))} onChange={(sex) => edit({ sex })} />
          {errors.sex !== undefined && (
            <p className={styles["error"]} role="alert">
              {message(errors.sex)}
            </p>
          )}
        </div>
        <div className={styles["birthRow"]}>
          <DateField
            label={t("profile.birthDate")}
            name="birthDate"
            format={dateFormat}
            today={today}
            max={today}
            value={values.birthDate}
            onChange={(birthDate) => edit({ birthDate })}
            {...(errors.birthDate === undefined ? {} : { error: message(errors.birthDate) ?? "" })}
          />
          <Field
            label={t("profile.height")}
            name="height"
            inputMode="decimal"
            autoComplete="off"
            value={values.height}
            onChange={(event) => edit({ height: event.target.value })}
            {...(errors.height === undefined ? {} : { error: message(errors.height) ?? "" })}
          />
        </div>
        <Field
          label={t("profile.offset")}
          name="offset"
          inputMode="numeric"
          autoComplete="off"
          value={values.offset}
          onChange={(event) => edit({ offset: event.target.value })}
          {...(errors.offset === undefined ? { hint: t("profile.offsetHint") } : { error: message(errors.offset) ?? "" })}
        />
        {failed && (
          <p className={styles["error"]} role="alert">
            {t("profile.failed")}
          </p>
        )}
        <ActionBar
          sticky
          primary={
            <Button busy={busy} onClick={() => void submit()}>
              {t("profile.save")}
            </Button>
          }
          tertiary={
            <Button variant="text" onClick={() => void navigate("/energy")}>
              {t("profile.back")}
            </Button>
          }
        />
      </form>
    </Card>
  );
}
