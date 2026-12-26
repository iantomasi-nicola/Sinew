import { FILL_CONSECUTIVE_DAYS_MAX, FILL_SHARE_MAX, FILL_SHARE_MIN, fillPreferencesFromData } from "@sinew/data";
import { ActionBar, Button, Callout, Field, Section, Sheet, Switch } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { SupportDetail } from "../../components/SupportDetail";
import { fill } from "../pantry/format";
import { writeFillPreferences } from "./actions";
import type { Controls } from "./controls";
import { fillDays, ownShares } from "./fill";
import styles from "./MealPlan.module.css";

/** A number typed with a comma or a point; empty is «not chosen», anything else that is not a number is refused as a whole. */
function parse(text: string): number | undefined | "bad" {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return "bad";
  return Number(trimmed.replace(",", "."));
}

/**
 * The share of the day the person wants in each meal, for the filling towards the limits. A meal left empty keeps the share of
 * the plan or the default (shown beside it); «Restore defaults» deletes the choice. Saved as a preference that syncs.
 */
export function SharesSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, fillPreferences, place, today } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  // Back to the filling the person came from, on the same proposal.
  const back = controls.href({ sheet: "fill", fillFrom: "limits", seed: place.seed });
  const own = ownShares(fillDays(place.view, place.date), data, today);
  const saved = fillPreferences.status === "ok" ? fillPreferences.preferences.shares : {};
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(own.map((s) => [s.slot, saved[s.slot] === undefined ? "" : String(saved[s.slot])])));
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set(fillPreferences.status === "ok" ? (fillPreferences.preferences.skippedMeals ?? []) : []));
  const [daysText, setDaysText] = useState(fillPreferences.status === "ok" && fillPreferences.preferences.maxConsecutiveDays !== undefined ? String(fillPreferences.preferences.maxConsecutiveDays) : "");
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    // Shares of meals the plan no longer has stay as they were: they have no field to edit.
    const shares: Record<string, number> = Object.fromEntries(Object.entries(saved).filter(([slot]) => !own.some((s) => s.slot === slot)));
    for (const { slot } of own) {
      const value = parse(texts[slot] ?? "");
      if (value === "bad") return setError(fill(t("sh.invalid"), { min: fmt.number(FILL_SHARE_MIN), max: fmt.number(FILL_SHARE_MAX) }));
      if (value !== undefined) shares[slot] = value;
    }
    const keepPantry = fillPreferences.status === "ok" && fillPreferences.preferences.ignorePantry === true;
    // Meals the plan no longer has stay skipped as they were: they have no switch to change.
    const kept = (fillPreferences.status === "ok" ? (fillPreferences.preferences.skippedMeals ?? []) : []).filter((slot) => !own.some((s) => s.slot === slot));
    const skippedMeals = [...kept, ...own.map((s) => s.slot).filter((slot) => skipped.has(slot))];
    const days = daysText.trim() === "" ? undefined : Number(daysText.trim());
    const checked = fillPreferencesFromData({ shares, ...(keepPantry ? { ignorePantry: true } : {}), skippedMeals, ...(days === undefined ? {} : { maxConsecutiveDays: days }) });
    if (!checked.ok) return setError(checked.error.startsWith("maxConsecutiveDays") ? fill(t("sh.daysInvalid"), { max: fmt.number(FILL_CONSECUTIVE_DAYS_MAX) }) : fill(t("sh.invalid"), { min: fmt.number(FILL_SHARE_MIN), max: fmt.number(FILL_SHARE_MAX) }));
    const written = await writeFillPreferences(controls.ctx, checked.value);
    if (!written.ok) return setError(fill(t("mp.failed"), { reason: written.error }));
    controls.say(t("sh.saved"));
    void navigate(back, { replace: true });
  };

  const restore = async (): Promise<void> => {
    const reset = await controls.resetShares();
    if (reset === false) return;
    // A modal sheet covers the snackbar, so with an «Annulla» to offer the sheets leave; otherwise it goes back to the filling.
    void navigate(reset === "undoable" ? controls.closeHref : back, { replace: true });
  };

  return (
    <Sheet
      title={t("sh.title")}
      subtitle={t("sh.lead")}
      closeLabel={t("mp.close")}
      onClose={() => void navigate(back, { replace: true })}
      actions={
        <ActionBar
          label={t("sh.title")}
          primary={<Button onClick={() => void save()}>{t("sh.save")}</Button>}
          tertiary={
            <Button variant="text" onClick={() => void restore()}>
              {t("sh.reset")}
            </Button>
          }
        />
      }
    >
      {fillPreferences.status === "invalid" && (
        <Callout>
          <span role="alert">{t("sh.unreadable")}</span>
          <SupportDetail detail={fillPreferences.reason} />
        </Callout>
      )}
      <div className={styles["pair"]}>
          {own.map((share) => (
            <Field
              key={share.slot}
              label={fill(t("sh.field"), { meal: format.slot(share.slot) })}
              hint={fill(t("sh.default"), { share: fmt.number(Math.round(share.share)) })}
              inputMode="decimal"
              autoComplete="off"
              value={texts[share.slot] ?? ""}
              onChange={(event) => setTexts({ ...texts, [share.slot]: event.target.value })}
            />
          ))}
      </div>
      <Section title={t("sh.mealsRow")}>
        <div className={styles["stack"]}>
          {own.map((share) => (
            <Switch key={share.slot} checked={!skipped.has(share.slot)} onChange={(fillIt) => setSkipped((now) => new Set([...now].filter((s) => s !== share.slot).concat(fillIt ? [] : [share.slot])))}>
              {fill(t("sh.fillMeal"), { meal: format.slot(share.slot) })}
            </Switch>
          ))}
          <Field label={t("sh.days")} hint={t("sh.daysHint")} inputMode="numeric" autoComplete="off" value={daysText} onChange={(event) => setDaysText(event.target.value)} />
        </div>
      </Section>
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
