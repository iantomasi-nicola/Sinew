import { useMemo, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { Field, PageHeader } from "@sinew/ui";
import { PALETTE_IDS } from "@sinew/tokens/palettes";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { GO_MESSAGES } from "./go-messages";
import { useLibrary } from "./go-library";
import { matches, rank, readRecents, remember } from "./go-search";
import { useToDecide } from "../features/icu/useSessions";
import { slotAt } from "../features/mealplan/slotAt";
import { HOME_MESSAGES, type HomeKey } from "./home-messages";
import { LOCALES, type MessageKey } from "../i18n/messages";
import { DESTINATIONS, MORE, type Page } from "../shell/destinations";
import { usePalette } from "../theme/PaletteProvider";
import styles from "./Go.module.css";

/** Every screen of the map; the profile and the restore screens, reached from inside another one, are added below. */
const SCREENS: readonly Page[] = [...DESTINATIONS, MORE].flatMap((d): readonly Page[] => (d.pages.length === 0 ? [{ to: d.to, label: d.label }] : d.pages));

/** The nutrition screens, reached from More and from the screen each one belongs to. */
const NUTRITION: readonly (readonly [string, HomeKey])[] = [
  ["/meals/spending", "more.spendingTitle"],
  ["/meals/micros", "more.microsTitle"],
  ["/meals/fueling", "more.fuelingTitle"],
  ["/meals/optimize", "more.optimizeTitle"],
  ["/meals/supplements", "more.evidenceTitle"],
  ["/meals/reminders", "more.remindersTitle"],
];

/** In the order they are shown: what was chosen before, the gestures of the day, the screens, the library, then the settings. */
const GROUPS = ["go.recent", "go.quick", "go.screens", "go.foods", "go.recipes", "go.actions"] as const;
/** Foods and recipes are only looked for once something is typed, and no more than this many of each. */
const LIBRARY_MAX = 6;

interface Command {
  readonly id: string;
  readonly group: (typeof GROUPS)[number];
  readonly label: string;
  /** Where it goes, when it is a place: it is remembered for the next time. Settings (palette, language) have none. */
  readonly to?: string;
  readonly run: () => void;
}

/** Search-and-go screen (Ctrl/Cmd+K). It is a route, so Back and a shared link work like anywhere else. */
export function Go() {
  const { t, setLocale } = useLocale();
  const tg = useCatalog(GO_MESSAGES);
  const th = useCatalog(HOME_MESSAGES);
  const { setPalette } = usePalette();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const library = useLibrary();
  const toDecide = useToDecide();
  const [recents] = useState(() => readRecents(window.localStorage));

  const commands = useMemo<readonly Command[]>(() => {
    const go = (id: string, group: Command["group"], label: string, to: string): Command => ({
      id,
      group,
      label,
      to,
      run: () => {
        remember(window.localStorage, { id, label, to });
        void navigate(to, { replace: true });
      },
    });
    const screen = (to: string, label: string): Command => go(`screen:${to}`, "go.screens", label, to);
    const quick = (id: string, label: string, to: string): Command => go(`quick:${id}`, "go.quick", label, to);
    const screens: Command[] = [
      ...SCREENS.map((s) => screen(s.to, t(s.label))),
      ...NUTRITION.map(([to, label]) => screen(to, th(label))),
      screen("/assistant", th("more.assistantTitle")),
      screen("/energy/profile", tg("go.profile")),
      screen("/settings/gestures", tg("go.gestures")),
      screen("/settings/ai", tg("go.aiKey")),
      screen("/settings/usda", tg("go.usdaKey")),
      screen("/intervals/connect", tg("go.icuKey")),
      screen("/settings/restore", tg("go.restore")),
    ];
    const palettes: Command[] = PALETTE_IDS.map((id) => ({
      id: `palette:${id}`,
      group: "go.actions",
      label: `${tg("go.setPalette")}: ${t(`palette.${id}` satisfies MessageKey)}`,
      run: () => {
        setPalette(id);
        void navigate(-1);
      },
    }));
    const languages: Command[] = LOCALES.map((l) => ({
      id: `locale:${l}`,
      group: "go.actions",
      label: `${tg("go.setLanguage")}: ${t(`settings.language.${l}` satisfies MessageKey)}`,
      run: () => {
        setLocale(l);
        void navigate(-1);
      },
    }));
    // Only while something waits for an answer, with how many.
    const wait = (id: string, label: string, count: number, to: string): Command[] =>
      // Not remembered among the recent choices: the number would be old, and later there is nothing there.
      count === 0 ? [] : [{ id: `quick:${id}`, group: "go.quick", label: label.replace("{count}", String(count)), run: () => void navigate(to, { replace: true }) }];
    const waiting: Command[] = [...wait("icu-conflicts", tg("go.icuConflicts"), toDecide?.conflicts ?? 0, "/intervals/conflicts"), ...wait("icu-gone", tg("go.icuGone"), toDecide?.gone ?? 0, "/intervals/removed")];
    const gestures: Command[] = [
      ...waiting,
      quick("shopping", tg("go.addShopping"), "/shopping?sheet=add"),
      quick("eat", tg("go.eatOther"), `/meals?view=day&sheet=other&slot=${slotAt(new Date().getHours())}`),
      quick("weight", tg("go.weighIn"), "/checkin"),
      quick("log", tg("go.logWorkout"), "/training/log?sheet=add"),
      quick("scan", tg("go.scan"), "/foods/photo"),
      quick("supplements", tg("go.supplementsToday"), "/checkin/supplements"),
    ];
    const items = (group: "go.foods" | "go.recipes", list: typeof library.foods, base: string): Command[] =>
      list.map((item) => go(`${group}:${item.id}`, group, item.brand === null || item.brand === "" ? item.name : `${item.name} · ${item.brand}`, `${base}/${item.id}`));
    const lookedFor: Command[] = [...items("go.foods", library.foods, "/foods"), ...items("go.recipes", library.recipes, "/recipes")];
    // What was chosen before comes first, under its own id so that it does not clash with the same thing listed again below.
    const again: Command[] = recents.map((r) => ({ id: `recent:${r.id}`, group: "go.recent", label: r.label, to: r.to, run: () => go(r.id, "go.recent", r.label, r.to).run() }));
    return [...again, ...gestures, ...screens, ...lookedFor, ...palettes, ...languages];
  }, [t, tg, th, navigate, setPalette, setLocale, library, recents, toDecide]);

  const needle = query.trim();
  const found = commands.filter((c) => (c.group === "go.recent" ? needle === "" : c.group !== "go.foods" && c.group !== "go.recipes" ? matches(c.label, needle) : needle !== "" && matches(c.label, needle)));
  const shown = GROUPS.flatMap((group) => {
    const rows = found.filter((c) => c.group === group);
    // The best matches first inside a group (stable: the order of the map is kept between equals); the library is cut to a few.
    const ordered = [...rows].sort((a, b) => rank(a.label, needle) - rank(b.label, needle));
    return group === "go.foods" || group === "go.recipes" ? ordered.slice(0, LIBRARY_MAX) : ordered;
  });
  const current = shown[Math.min(active, shown.length - 1)];

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (shown.length === 0 ? 0 : (i + 1) % shown.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (shown.length === 0 ? 0 : (i - 1 + shown.length) % shown.length));
    } else if (event.key === "Enter" && current !== undefined) {
      event.preventDefault();
      current.run();
    } else if (event.key === "Escape") {
      event.preventDefault();
      void navigate(-1);
    }
  }

  return (
    <div className={styles["screen"]} onKeyDown={onKeyDown}>
      <PageHeader title={tg("go.title")} />
      <Field
        label={tg("go.placeholder")}
        hint={tg("go.hint")}
        autoFocus
        autoComplete="off"
        enterKeyHint="go"
        role="combobox"
        aria-expanded={toDecide !== null}
        aria-controls="go-list"
        aria-activedescendant={current === undefined ? undefined : `go-${current.id}`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
      />
      {/* The first rows depend on the archive: the list waits for it (an instant) instead of moving under the finger. */}
      {toDecide === null ? null : shown.length === 0 ? (
        <p className={styles["empty"]}>{tg("go.empty")}</p>
      ) : (
        <div id="go-list" role="listbox" aria-label={tg("go.placeholder")} className={styles["list"]}>
          {GROUPS.map((group) => {
            const rows = shown.filter((c) => c.group === group);
            return rows.length === 0 ? null : (
              <div key={group} role="group" aria-labelledby={`go-group-${group}`} className={styles["section"]}>
                <p id={`go-group-${group}`} className={styles["group"]}>
                  {tg(group)}
                </p>
                {rows.map((c) => (
                  <div
                    key={c.id}
                    id={`go-${c.id}`}
                    role="option"
                    aria-selected={c === current}
                    className={c === current ? `${styles["item"]} ${styles["active"]}` : styles["item"]}
                    onMouseEnter={() => setActive(shown.indexOf(c))}
                    onClick={c.run}
                  >
                    {c.label}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
