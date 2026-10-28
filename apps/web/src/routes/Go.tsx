import { useMemo, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { Field } from "@sinew/ui";
import { PALETTE_IDS } from "@sinew/tokens/palettes";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { GO_MESSAGES } from "./go-messages";
import { LOCALES, type MessageKey } from "../i18n/messages";
import { NAV_ITEMS } from "../shell/AppShell";
import { usePalette } from "../theme/PaletteProvider";
import styles from "./Go.module.css";
import page from "./Page.module.css";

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
  const { setPalette } = usePalette();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const commands = useMemo<readonly Command[]>(() => {
    const screens: Command[] = NAV_ITEMS.filter((item) => item.to !== "/go").map((item) => ({
      id: `screen:${item.to}`,
      group: "go.screens",
      label: t(item.label),
      run: () => void navigate(item.to, { replace: true }),
    }));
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
  }, [t, navigate, setPalette, setLocale]);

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
    <div onKeyDown={onKeyDown}>
      <h1 className={page["title"]}>{tg("go.title")}</h1>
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
        <p className={page["lead"]}>{tg("go.empty")}</p>
      ) : (
        <ul id="go-list" role="listbox" className={styles["list"]}>
          {shown.map((c, i) => (
            <li key={c.id}>
              {(i === 0 || shown[i - 1]?.group !== c.group) && (
                <p className={styles["group"]} role="presentation">
                  {tg(c.group)}
                </p>
              )}
              <div
                id={`go-${c.id}`}
                role="option"
                aria-selected={c === current}
                className={c === current ? `${styles["item"]} ${styles["active"]}` : styles["item"]}
                onMouseEnter={() => setActive(i)}
                onClick={c.run}
              >
                {c.label}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
