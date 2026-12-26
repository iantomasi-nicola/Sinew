import { useMemo, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { Field, PageHeader } from "@sinew/ui";
import { PALETTE_IDS } from "@sinew/tokens/palettes";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { GO_MESSAGES } from "./go-messages";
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

const GROUPS = ["go.screens", "go.actions"] as const;

interface Command {
  readonly id: string;
  readonly group: "go.screens" | "go.actions";
  readonly label: string;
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

  const commands = useMemo<readonly Command[]>(() => {
    const screen = (to: string, label: string): Command => ({ id: `screen:${to}`, group: "go.screens", label, run: () => void navigate(to, { replace: true }) });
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
    return [...screens, ...palettes, ...languages];
  }, [t, tg, th, navigate, setPalette, setLocale]);

  const needle = query.trim().toLowerCase();
  const shown = commands.filter((c) => c.label.toLowerCase().includes(needle));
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
        role="combobox"
        aria-expanded="true"
        aria-controls="go-list"
        aria-activedescendant={current === undefined ? undefined : `go-${current.id}`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
      />
      {shown.length === 0 ? (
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
