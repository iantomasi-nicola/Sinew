import { putRecord } from "@sinew/data";
import { Button, Card, Chip, ErrorState, Field, Skeleton } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import page from "../../routes/Page.module.css";
import { fill, todayIso } from "../checkin/format";
import { PROGRESS_MESSAGES } from "./messages";
import { HEIGHT_MAX_CM, HEIGHT_MIN_CM, OFFSET_LIMIT_KCAL, PROFILE_COLLECTION, PROFILE_ID, profileToData, readProfile, SEXES } from "./profile";
import { validateProfile, type ProfileFieldError, type ProfileValues } from "./profile-form";
import styles from "./Progress.module.css";

/** The few personal values the energy formulas need, and the person's own energy goal. */
export function Profile() {
  const t = useCatalog(PROGRESS_MESSAGES);
  return (
    <>
      <h1 className={page["title"]}>{t("profile.title")}</h1>
      <WithRuntime>{(runtime) => <ProfileData runtime={runtime} />}</WithRuntime>
    </>
  );
}

function ProfileData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const state = useCollection(runtime, PROFILE_COLLECTION);
  if (state.status === "failed") return <ErrorState title={t("progress.failed")}>{t("progress.failedBody")}</ErrorState>;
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
        className={page["stack"]}
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !busy) {
            event.preventDefault();
            void submit();
          }
        }}
      >
        <p className={page["lead"]}>{t("profile.lead")}</p>
        <div className={page["stack"]} role="group" aria-labelledby="profile-sex">
          <span id="profile-sex" className={styles["small"]}>
            {t("profile.sex")}
          </span>
          <div className={styles["choices"]}>
            {SEXES.map((sex) => (
              <Chip key={sex} selected={values.sex === sex} onToggle={() => edit({ sex })}>
                {t(`profile.sex.${sex}`)}
              </Chip>
            ))}
          </div>
          {errors.sex !== undefined && (
            <p className={styles["small"]} role="alert">
              {message(errors.sex)}
            </p>
          )}
        </div>
        <Field
          label={t("profile.birthDate")}
          name="birthDate"
          type="date"
          max={today}
          value={values.birthDate}
          onChange={(event) => edit({ birthDate: event.target.value })}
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
        <Field
          label={t("profile.offset")}
          name="offset"
          inputMode="numeric"
          autoComplete="off"
          value={values.offset}
          onChange={(event) => edit({ offset: event.target.value })}
          {...(errors.offset === undefined ? { hint: t("profile.offsetHint") } : { error: message(errors.offset) ?? "" })}
        />
        <div className={styles["row"]}>
          <Button busy={busy} onClick={() => void submit()}>
            {t("profile.save")}
          </Button>
          <Link to="/energy" className={styles["link"]}>
            {t("profile.back")}
          </Link>
        </div>
        {failed && (
          <p className={styles["small"]} role="alert">
            {t("profile.failed")}
          </p>
        )}
      </form>
    </Card>
  );
}
