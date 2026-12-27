import type { FillPreferences } from "@sinew/data";
import { itemsFromProposal, ok, skipDay, type IsoDate, type MealLogEntry, type PlanItem, type PlanRef, type RecurringMeal, type RecurringProposal, type Result, type TemplateError, type WeekTemplate } from "@sinew/domain";
import { addDays } from "@sinew/domain";
import { Button, buttonClassName, Chip, EmptyState, ErrorState, IconButton, PageHeader, SegmentedControl, Skeleton, Snackbar } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { Icon } from "../../icons/Icon";
import { fill } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { useToday } from "../pantry/useKitchen";
import { clipOf, dayClipOf, dayClipSize, pasteClip, pasteDayClip, type Clip, type DayClip, type MealPlace } from "./clipboard";
import { commit, correctEaten, setFoodMark, deleteRecurring as removeRecurringRecord, deleteTemplate, saveRecurring as saveRecurringRecord, markEaten, otherChoices, resetFillPreferences, saveFillPreferences, withIgnorePantry, writeFillPreferences, saveTemplate, unmarkEaten, type OtherMeal } from "./actions";
import type { Controls } from "./controls";
import { DayView } from "./DayView";
import { useMealFormat } from "./format";
import { MEALPLAN_MESSAGES } from "./messages";
import { LimitsInvite } from "./LimitsInvite";
import { logOthers } from "./others";
import { setSkipped } from "./skip";
import { addItems, buildDay, mondayOf, removeItem, type Action, type Line } from "./mealplan";
import styles from "./MealPlan.module.css";
import { perform as performStep, redoStep, undoStep, type PlanHistory, type Step } from "./planHistory";
import { QuietLink } from "./QuietLink";
import { OpenSheet } from "./Sheet";
import { WeekView } from "./WeekView";
import { focusOf, neighbour, parseMeal, planKeyOf, stopFor, type PlanFocus, type PlanKeyId } from "./planKeys";
import { eatenIds, sweepDay, sweepMeal, whyKept, type Sweep } from "./quick";
import { isTyping, shortcutOf, type ShortcutId } from "./shortcuts";
import { useMealPlan } from "./useMealPlan";
import { useRecurring } from "./useRecurring";
import { useTemplates } from "./useTemplates";
import { parsePlace, toSearch, type Place } from "./url";

/** `/meals` — the meal plan: one day, or the seven days of a week on a desktop. */
export function MealPlan() {
  return <WithRuntime>{(runtime) => <MealPlanScreen runtime={runtime} />}</WithRuntime>;
}

const WIDE = "(min-width: 1024px)";

/** True on a desktop-sized window; read again when the window changes. Without `matchMedia` (a test) it is false. */
function useWide(): boolean {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;
  const [wide, setWide] = useState(query?.matches ?? false);
  useEffect(() => {
    if (query === null) return;
    const update = (): void => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return wide;
}

/** `undoable`: the last plan step can be undone; `takeBack`: the entry that was just logged can be taken back. */
type Notice = { readonly text: string; readonly error?: boolean; readonly undoable?: boolean; readonly takeBack?: readonly MealLogEntry[]; readonly relog?: MealLogEntry; readonly restore?: WeekTemplate; readonly restoreShares?: FillPreferences; readonly recorrect?: { readonly line: Line; readonly ref: PlanRef } };

function MealPlanScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useMealFormat(MEALPLAN_MESSAGES);
  const { t, fmt } = format;
  const today = useToday(runtime);
  const wide = useWide();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const state = useMealPlan(runtime);
  const templates = useTemplates(runtime);
  const recurring = useRecurring(runtime);
  const place = useMemo(() => parsePlace(params, today, wide), [params, today, wide]);
  const [history, setHistory] = useState<PlanHistory | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [dayClip, setDayClip] = useState<DayClip | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The latest plan, readable inside handlers without making them change on every write.
  const live = useRef<readonly PlanItem[]>([]);
  if (state.status === "ready") live.current = state.data.plan;
  const ctx = runtime.data.ctx;
  // Where the focus goes once the plan has changed (after a key removed the entry it was on), so the keyboard never loses its place.
  const refocus = useRef<{ readonly item?: string | undefined; readonly meal?: MealPlace | undefined } | null>(null);
  const planNow = state.status === "ready" ? state.data.plan : null;
  useEffect(() => {
    const target = refocus.current;
    if (target === null) return;
    refocus.current = null;
    stopFor(document, target)?.focus();
  }, [planNow]);

  const say = useCallback((text: string, error = false) => setNotice({ text, ...(error ? { error } : {}) }), []);

  const write = useCallback(
    async (step: Step, text: string, undoable: boolean): Promise<boolean> => {
      const written = await commit(ctx, step.changes);
      if (!written.ok) {
        say(fill(t("mp.failed"), { reason: written.error }), true);
        return false;
      }
      setHistory(step.history);
      setNotice({ text, ...(undoable ? { undoable } : {}) });
      return true;
    },
    [ctx, say, t],
  );

  const perform = useCallback(
    async (action: Action, edit: (items: readonly PlanItem[]) => Result<readonly PlanItem[], TemplateError>, done: string): Promise<boolean> => {
      const step = performStep(history, live.current, action, edit);
      if (!step.ok) {
        say(fill(t("mp.failed"), { reason: step.error }), true);
        return false;
      }
      return write(step.value, done, true);
    },
    [history, say, t, write],
  );

  const copyMeal = useCallback(
    (place: MealPlace): void => {
      const copied = clipOf(live.current, place);
      if (copied === null) {
        say(fill(t("clip.nothing"), { meal: format.meal(place, true) }));
        return;
      }
      setClip(copied);
      say(fill(t("clip.copied"), { meal: format.meal(place, true) }));
    },
    [format, say, t],
  );

  const pasteMeal = useCallback(
    async (place: MealPlace): Promise<void> => {
      if (clip === null) {
        say(t("clip.none"));
        return;
      }
      const ids = clip.refs.map(() => ctx.newId());
      await perform({ kind: "paste", to: place }, (items) => pasteClip(items, clip, place, ids), fill(t("clip.pasted"), { meal: format.meal(place, true) }));
    },
    [clip, ctx, format, perform, say, t],
  );

  const copyDay = useCallback(
    (day: IsoDate): void => {
      const copied = dayClipOf(live.current, day);
      if (copied === null) {
        say(fill(t("clip.dayNothing"), { day: format.dayLabel(day) }));
        return;
      }
      setDayClip(copied);
      say(fill(t("clip.dayCopied"), { day: format.dayLabel(day) }));
    },
    [format, say, t],
  );

  const pasteDay = useCallback(
    async (day: IsoDate): Promise<void> => {
      if (dayClip === null) {
        say(t("clip.dayNone"));
        return;
      }
      const ids = Array.from({ length: dayClipSize(dayClip) }, () => ctx.newId());
      await perform({ kind: "paste-day", to: day }, (items) => pasteDayClip(items, dayClip, day, ids), fill(t("clip.dayPasted"), { day: format.dayLabel(day) }));
    },
    [dayClip, ctx, format, perform, say, t],
  );

  const undo = useCallback(async (): Promise<void> => {
    const step = undoStep(history);
    if (step !== null) await write(step, "", false);
    setNotice(null);
  }, [history, write]);
  const redo = useCallback(async (): Promise<void> => {
    const step = redoStep(history);
    if (step !== null) await write(step, "", false);
    setNotice(null);
  }, [history, write]);

  // Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z, except while typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      void (event.shiftKey ? redo() : undo());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // The shortcut handler reads the latest actions through a ref, so one listener serves every render.
  const shortcut = useRef<(id: ShortcutId) => void>(() => undefined);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const id = shortcutOf(event);
      if (id === null || isTyping(event.target) || document.querySelector("dialog[open]") !== null) return;
      event.preventDefault();
      shortcut.current(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The keys of the plan (arrows, A, C, V, S, Delete) act on what holds the focus; the latest actions are read through a ref.
  const planKey = useRef<(id: PlanKeyId, focus: PlanFocus, from: EventTarget | null) => boolean>(() => false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const id = planKeyOf(event);
      if (id === null || event.defaultPrevented || isTyping(event.target) || document.querySelector("dialog[open]") !== null) return;
      const focus = focusOf(event.target);
      if (focus.item === null && focus.meal === null && focus.day === null) return;
      if (planKey.current(id, focus, event.target)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  const { data } = state;
  const targets = state.targets.status === "ok" ? state.targets.targets : {};
  const href = (change: Partial<Place>): string => `/meals${toSearch({ view: place.view, date: place.date, library: place.library, detail: place.detail, ...change }, today, wide)}`;

  const toggleEaten = async (line: Line): Promise<void> => {
    if (line.eaten) {
      const entries = data.log.filter((e) => e.plannedItemId === line.item.id);
      const removed = await unmarkEaten(ctx, entries, data.recipes, today);
      say(removed.ok ? fill(t("eat.undone"), { name: line.name }) : fill(t("mp.failed"), { reason: removed.error }), !removed.ok);
      return;
    }
    const marked = await markEaten(ctx, line.item, data.recipes);
    say(marked.ok ? fill(t("eat.done"), { name: line.name }) : fill(t("mp.failed"), { reason: marked.error }), !marked.ok);
  };

  const eatAs = async (line: Line, eaten: PlanRef): Promise<boolean> => {
    const marked = await markEaten(ctx, line.item, data.recipes, eaten);
    if (!marked.ok) {
      say(fill(t("mp.failed"), { reason: marked.error }), true);
      return false;
    }
    setNotice({ text: fill(t("eat.done"), { name: line.name }), takeBack: [marked.value] });
    return true;
  };

  const correctEatenLine = async (line: Line, eaten: PlanRef, undoable = true): Promise<boolean> => {
    const entries = data.log.filter((e) => e.plannedItemId === line.item.id);
    const corrected = await correctEaten(ctx, line.item, entries, eaten, data.recipes, today);
    if (!corrected.ok) {
      say(fill(t("mp.failed"), { reason: corrected.error }), true);
      return false;
    }
    // «Annulla» corrects it back to what it was (what was really eaten, else the plan).
    if (undoable) setNotice({ text: fill(t("eatas.corrected"), { name: line.name }), recorrect: { line, ref: line.eatenAs ?? line.ref } });
    else say(fill(t("eatas.corrected"), { name: line.name }));
    return true;
  };

  const logOtherMeals = async (input: { readonly day: IsoDate; readonly slot: string; readonly meals: readonly OtherMeal[] }): Promise<boolean> => {
    const logged = await logOthers(ctx, input, data.recipes);
    if (!logged.ok) {
      say(fill(t("mp.failed"), { reason: logged.error }), true);
      return false;
    }
    setNotice({ text: fill(t("other.done"), { slot: format.slot(input.slot) }), takeBack: logged.value });
    return true;
  };
  const logOtherMeal = (input: { readonly day: IsoDate; readonly slot: string; readonly meal: OtherMeal }): Promise<boolean> => logOtherMeals({ day: input.day, slot: input.slot, meals: [input.meal] });

  /** Takes back things logged off the plan. Called from the row (button or swipe) it can itself be undone (`again`: it is eaten again); as the undo of the logging it cannot. */
  const takeBackEntries = async (entries: readonly MealLogEntry[], again: boolean): Promise<void> => {
    const removed = await unmarkEaten(ctx, entries, data.recipes, today);
    if (!removed.ok) return say(fill(t("mp.failed"), { reason: removed.error }), true);
    const [only] = entries;
    if (again && only !== undefined && entries.length === 1) setNotice({ text: t("other.undone"), relog: only });
    else say(t("other.undone"));
  };
  const takeBack = (entry: MealLogEntry): Promise<void> => takeBackEntries([entry], true);

  /** The undo of a removal: the same thing eaten again, in the same meal. */
  const eatenAgain = async (entry: MealLogEntry): Promise<void> => {
    const meal: OtherMeal = entry.ref !== undefined ? { kind: "ref", ref: entry.ref } : { kind: "free", free: entry.free };
    await logOtherMeal({ day: entry.day, slot: entry.slot, meal });
  };

  const removeTemplate = async (template: WeekTemplate): Promise<void> => {
    const removed = await deleteTemplate(ctx, template.id);
    if (!removed.ok) {
      say(fill(t("mp.failed"), { reason: removed.error }), true);
      return;
    }
    // Back to the plan: the template's own sheet has nothing left to show, and the «Annulla» of the snackbar is out of reach under an open sheet.
    void navigate(href({ sheet: null, slot: null, item: null, pick: null, template: null }), { replace: true });
    setNotice({ text: fill(t("tpl.deleted"), { name: template.name }), restore: template });
  };

  const updateTemplate = async (previous: WeekTemplate, next: WeekTemplate): Promise<boolean> => {
    const saved = await saveTemplate(ctx, next);
    if (!saved.ok) {
      say(fill(t("mp.failed"), { reason: saved.error }), true);
      return false;
    }
    setNotice({ text: fill(t("tpl.updated"), { name: next.name }), restore: previous });
    return true;
  };

  const restoreTemplate = async (template: WeekTemplate): Promise<void> => {
    const saved = await saveTemplate(ctx, template);
    say(saved.ok ? fill(t("tpl.restored"), { name: template.name }) : fill(t("mp.failed"), { reason: saved.error }), !saved.ok);
  };

  /** Back to the plan's and the default shares; with a choice to give up, the snackbar offers «Annulla», which writes it again. Resolves to whether it worked, and whether there is an «Annulla» to reach. */
  const resetShares = async (): Promise<"undoable" | "plain" | false> => {
    const previous = state.status === "ready" && state.fillPreferences.status === "ok" ? state.fillPreferences.preferences : null;
    const removed = await resetFillPreferences(ctx, previous === null ? {} : otherChoices(previous));
    if (!removed.ok) {
      say(fill(t("mp.failed"), { reason: removed.error }), true);
      return false;
    }
    if (previous === null || Object.keys(previous.shares).length === 0) {
      say(t("sh.resetDone"));
      return "plain";
    }
    setNotice({ text: t("sh.resetDone"), restoreShares: previous });
    return "undoable";
  };

  const restoreShares = async (preferences: FillPreferences): Promise<void> => {
    const saved = await saveFillPreferences(ctx, preferences);
    say(saved.ok ? t("sh.restored") : fill(t("mp.failed"), { reason: saved.error }), !saved.ok);
  };

  const saveRule = async (rule: RecurringMeal, done: string): Promise<boolean> => {
    const saved = await saveRecurringRecord(ctx, rule);
    say(saved.ok ? done : fill(t("mp.failed"), { reason: saved.error }), !saved.ok);
    return saved.ok;
  };

  const deleteRule = async (rule: RecurringMeal): Promise<boolean> => {
    const removed = await removeRecurringRecord(ctx, rule.id);
    say(removed.ok ? fill(t("rec.deleted"), { name: rule.name }) : fill(t("mp.failed"), { reason: removed.error }), !removed.ok);
    return removed.ok;
  };

  /** A confirmed proposal is a normal plan edit: one undoable step, the same checks as any addition. */
  const acceptRecurring = async (proposals: readonly RecurringProposal[]): Promise<boolean> => {
    const created: PlanItem[] = [];
    for (const proposal of proposals) {
      const items = itemsFromProposal(proposal, proposal.rule.refs.map(() => ctx.newId()));
      if (!items.ok) {
        say(fill(t("mp.failed"), { reason: items.error }), true);
        return false;
      }
      created.push(...items.value);
    }
    const name = proposals.length === 1 ? (proposals[0]?.rule.name ?? "") : fill(t("rec.several"), { count: String(proposals.length) });
    return perform({ kind: "add", name }, (items) => addItems(items, created), fill(t("add.done"), { name }));
  };

  const skipRecurring = async (proposal: RecurringProposal): Promise<void> => {
    const skipped = skipDay(proposal.rule, proposal.day, today);
    if (!skipped.ok) return say(fill(t("mp.failed"), { reason: skipped.error }), true);
    await saveRule(skipped.value, fill(t("rec.skipped"), { name: proposal.rule.name, day: format.dayLabel(proposal.day) }));
  };

  /** Takes one entry out of the plan with a gesture or a key: one undoable step, no question. What is eaten or locked stays and says so. */
  const removeLine = async (line: Line): Promise<boolean> => {
    const name = format.entryName(line.name, line.ref);
    const why = whyKept(line.item, eatenIds(data.log));
    if (why !== null) {
      say(fill(t(why === "eaten" ? "quick.eaten" : "quick.locked"), { name }));
      return false;
    }
    return perform({ kind: "remove", name }, (items) => removeItem(items, line.item.id), fill(t("item.removed"), { name }));
  };

  /** Skips an entry (or puts it back): one undoable step, no question. An entry already eaten is a fact and stays as it is. */
  const skipLine = async (line: Line, skipped: boolean): Promise<boolean> => {
    const name = format.entryName(line.name, line.ref);
    if (skipped && line.eaten) {
      say(fill(t("skip.eaten"), { name }));
      return false;
    }
    return perform({ kind: "skip", name, skipped }, (items) => setSkipped(items, line.item.id, skipped), fill(t(skipped ? "skip.done" : "skip.undone"), { name }));
  };

  const sweep = async (action: Action, where: string, run: (items: readonly PlanItem[]) => Sweep): Promise<boolean> => {
    const preview = run(live.current);
    if (preview.removed === 0) {
      say(fill(t(preview.kept > 0 ? "clear.onlyKept" : "clear.nothing"), { where }));
      return false;
    }
    const kept = preview.kept > 0 ? ` ${fill(t("clear.kept"), { count: String(preview.kept) })}` : "";
    const done = `${fill(t(preview.removed === 1 ? "clear.doneOne" : "clear.doneOther"), { where, count: String(preview.removed) })}${kept}`;
    return perform(action, (items) => ok(run(items).items), done);
  };
  const clearMealAt = (place: MealPlace): Promise<boolean> => sweep({ kind: "clear-meal", where: place }, format.meal(place, true), (items) => sweepMeal(items, place, eatenIds(data.log)));
  const clearDayAt = (day: IsoDate): Promise<boolean> => sweep({ kind: "clear-day", day }, format.dayLabel(day), (items) => sweepDay(items, day, eatenIds(data.log)));

  const lineById = (id: string): Line | undefined => {
    const item = live.current.find((i) => i.id === id);
    return item === undefined ? undefined : buildDay(item.day, data, targets).slots.flatMap((s) => s.lines).find((l) => l.item.id === id);
  };

  planKey.current = (id, focus, from) => {
    const meal = focus.meal;
    switch (id) {
      case "up":
      case "down": {
        const next = neighbour(document, from, id === "down" ? 1 : -1);
        next?.focus();
        return next !== null;
      }
      case "add":
        if (meal === null) return false;
        void navigate(href({ sheet: "add", date: meal.day, slot: meal.slot, item: null, pick: null }));
        return true;
      case "copy":
        if (meal === null) return false;
        copyMeal(meal);
        return true;
      case "paste":
        if (meal === null) return false;
        void pasteMeal(meal);
        return true;
      case "copyDay":
        if (focus.day === null) return false;
        copyDay(focus.day);
        return true;
      case "pasteDay":
        if (focus.day === null) return false;
        void pasteDay(focus.day);
        return true;
      case "swap":
        if (meal === null) return false;
        void navigate(href({ sheet: "day", date: meal.day, slot: meal.slot, item: null, pick: null }));
        return true;
      case "eat": {
        const line = focus.item === null ? undefined : lineById(focus.item);
        if (line === undefined) {
          say(t("quick.noMeal"));
          return true;
        }
        void toggleEaten(line);
        return true;
      }
      case "skip": {
        const line = focus.item === null ? undefined : lineById(focus.item);
        if (line === undefined) {
          say(t("quick.noMeal"));
          return true;
        }
        void skipLine(line, !line.skipped);
        return true;
      }
      case "remove": {
        const line = focus.item === null ? undefined : lineById(focus.item);
        if (line === undefined) {
          say(t("quick.noMeal"));
          return true;
        }
        const next = neighbour(document, from, 1) ?? neighbour(document, from, -1);
        const place = next === null ? null : parseMeal(next.closest<HTMLElement>("[data-plan-meal]")?.dataset["planMeal"] ?? "");
        refocus.current = { item: next?.dataset["planItem"], meal: place ?? meal ?? undefined };
        void removeLine(line).then((done) => {
          if (!done) refocus.current = null;
        });
        return true;
      }
      case "clear": {
        if (meal === null) {
          say(t("quick.noMeal"));
          return true;
        }
        refocus.current = { meal };
        void clearMealAt(meal).then((done) => {
          if (!done) refocus.current = null;
        });
        return true;
      }
    }
  };

  const mark: Controls["mark"] = async (kind, id, value) => {
    const written = await setFoodMark(ctx, kind, id, value);
    if (!written.ok) say(fill(t("mp.failed"), { reason: written.error }), true);
    return written.ok;
  };

  const setIgnorePantry: Controls["setIgnorePantry"] = async (ignore) => {
    const current = state.fillPreferences.status === "ok" ? state.fillPreferences.preferences : { shares: {} };
    const written = await writeFillPreferences(ctx, withIgnorePantry(current, ignore));
    if (!written.ok) say(fill(t("mp.failed"), { reason: written.error }), true);
    return written.ok;
  };

  const limitsSet = state.targets.status === "ok";
  const controls: Controls = { removeLine, skipLine, clearMeal: clearMealAt, clearDay: clearDayAt, templates, deleteTemplate: removeTemplate, updateTemplate, resetShares, recurring, saveRecurring: saveRule, deleteRecurring: deleteRule, acceptRecurring, skipRecurring, eatAs, correctEaten: correctEatenLine, logOther: logOtherMeal, logOthers: logOtherMeals, takeBack, format, data, targets, limitsSet, fillPreferences: state.fillPreferences, place, today, href, perform, clip, copyMeal, pasteMeal, dayClip, copyDay, pasteDay, toggleEaten, mark, setIgnorePantry, newId: () => ctx.newId(), ctx, closeHref: href({ sheet: null, slot: null, item: null, pick: null }), say };

  const step = (days: number): string => href({ date: addDays(place.date, days), sheet: null, slot: null, item: null });
  const size = place.view === "week" ? 7 : 1;
  const monday = mondayOf(place.date);
  shortcut.current = (id) => {
    switch (id) {
      case "prev":
        return void navigate(step(-size));
      case "next":
        return void navigate(step(size));
      case "today":
        return void navigate(href({ date: today, sheet: null, slot: null, item: null }));
      case "view":
        return void navigate(href({ view: place.view === "week" ? "day" : "week", sheet: null, slot: null, item: null }), { replace: true });
      case "templates":
        return void navigate(href({ sheet: "templates", slot: null, item: null }));
      case "fill":
        return void navigate(href({ sheet: "fill", slot: null, item: null, pick: null }));
      case "library":
        return place.view === "week" ? void navigate(href({ library: !place.library }), { replace: true }) : undefined;
      case "limits":
        return void navigate(href({ sheet: "targets" }));
      case "keys":
        return void navigate(href({ sheet: "keys" }));
    }
  };
  const undoText = history !== null && undoStep(history) !== null ? fill(t("mp.undoLabel"), { action: format.action(history.present.label ?? { kind: "add", name: "" }) }) : t("mp.undo");
  const nextRedo = history?.future[0]?.label;
  const redoText = nextRedo !== undefined ? fill(t("mp.redoLabel"), { action: format.action(nextRedo) }) : t("mp.redo");

  const problems: Problem[] = [...state.unreadable, ...templates.unreadable, ...recurring.unreadable].map((row) => ({ kind: "unreadable", row }));

  return (
    <>
      <PageHeader
        title={t("mp.title")}
        subtitle={t("mp.lead")}
        {...(limitsSet && place.sheet !== "targets"
          ? {
              action: (
                <Link className={buttonClassName("text")} to={href({ sheet: "targets" })}>
                  {t("mp.editLimits")}
                </Link>
              ),
            }
          : {})}
      />
      <div className={styles["toolbar"]} role="toolbar" aria-label={t("mp.view")}>
        <div className={styles["view"]}>
          <SegmentedControl
            label={t("mp.view")}
            layout="fill"
            value={place.view}
            options={[
              { value: "day", label: t("mp.view.day") },
              { value: "week", label: t("mp.view.week") },
            ]}
            onChange={(view) => void navigate(href({ view, sheet: null, slot: null, item: null }), { replace: true })}
          />
        </div>
        {/* One day has its own header in the diary (day arrows, goals), so the week's navigation is only here for the week. */}
        {place.view === "week" && (
        <div className={styles["nav"]}>
          <IconButton label={t("mp.prev")} onClick={() => void navigate(step(-size))}>
            <Icon name="back" />
          </IconButton>
          <span className={styles["range"]} aria-live="polite">
            {place.view === "week" ? fill(t("mp.weekOf"), { from: fmt.day(monday), to: fmt.day(addDays(monday, 6)) }) : `${format.weekday(place.date, "long")} ${fmt.day(place.date)}`}
          </span>
          <IconButton label={t("mp.next")} onClick={() => void navigate(step(size))}>
            <Icon name="forward" />
          </IconButton>
          {/* «Oggi» is only offered when the shown day or week is somewhere else. */}
          {(place.view === "week" ? monday !== mondayOf(today) : place.date !== today) && (
            <Link className={buttonClassName("text")} to={href({ date: today, sheet: null, slot: null, item: null })}>
              {t("mp.today")}
            </Link>
          )}
          <Chip selected={place.library} onToggle={(open) => void navigate(href({ library: open }), { replace: true })}>
            {t("lib.toggle")}
          </Chip>
        </div>
        )}
        <div className={styles["actions"]}>
          <Link className={buttonClassName("tonal")} to={href({ sheet: "fill", slot: null, item: null, pick: null })}>
            {t("fill.open")}
          </Link>
          {/* A glyph up to a tablet (the row would not fit the words), the word from 64 rem; the name is the same. */}
          <Link className={buttonClassName("text")} title={t("tpl.open")} to={href({ sheet: "templates", slot: null, item: null, pick: null })}>
            <span className={styles["toolIcon"]} aria-hidden="true">
              <Icon name="week" />
            </span>
            <span className={styles["toolLabel"]}>{t("tpl.open")}</span>
          </Link>
        </div>
        <div className={styles["history"]}>
          {wide && <QuietLink icon="keyboard" label={t("kb.open")} to={href({ sheet: "keys" })} />}
          {undoStep(history) !== null && (
            <IconButton label={undoText} onClick={() => void undo()}>
              <Icon name="undo" />
            </IconButton>
          )}
          {redoStep(history) !== null && (
            <IconButton label={redoText} onClick={() => void redo()}>
              <Icon name="redo" />
            </IconButton>
          )}
        </div>
      </div>

      <OpenSheet controls={controls} targetsRead={state.targets} />

      {place.view === "week" && !limitsSet && place.sheet !== "targets" && <LimitsInvite controls={controls} />}

      {place.view === "week" ? <WeekView controls={controls} /> : <DayView controls={controls} />}

      {data.plan.length === 0 && place.view === "week" && (
        <EmptyState title={t("mp.emptyDay")}>{t("mp.emptyDayBody")}</EmptyState>
      )}
      <Problems problems={problems} foods={data.foods} />

      {notice !== null && (
        <Snackbar
          {...(notice.error ? { error: true } : {})}
          action={
            notice.recorrect !== undefined ? (
              <Button variant="text" onClick={() => void correctEatenLine((notice.recorrect as { line: Line }).line, (notice.recorrect as { ref: PlanRef }).ref, false)}>
                {t("mp.undo")}
              </Button>
            ) : notice.restoreShares !== undefined ? (
              <Button variant="text" onClick={() => void restoreShares(notice.restoreShares as FillPreferences)}>
                {t("mp.undo")}
              </Button>
            ) : notice.restore !== undefined ? (
              <Button variant="text" onClick={() => void restoreTemplate(notice.restore as WeekTemplate)}>
                {t("mp.undo")}
              </Button>
            ) : notice.takeBack !== undefined ? (
              <Button variant="text" onClick={() => void takeBackEntries(notice.takeBack as readonly MealLogEntry[], false)}>
                {t("mp.undo")}
              </Button>
            ) : notice.relog !== undefined ? (
              <Button variant="text" onClick={() => void eatenAgain(notice.relog as MealLogEntry)}>
                {t("mp.undo")}
              </Button>
            ) : notice.undoable && history !== null ? (
              <Button variant="text" onClick={() => void undo()}>
                {t("mp.undo")}
              </Button>
            ) : undefined
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
