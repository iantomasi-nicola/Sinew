import { normalizeBarcode } from "@sinew/domain";
import { Button, buttonClassName, Field } from "@sinew/ui";
import { useId, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { Icon, type IconName } from "../../../icons/Icon";
import { FOODS_MESSAGES } from "../messages";
import { QUICK_MESSAGES } from "./messages";
import { describeTarget, offProductPath, offSearchPath, QUICK_ADD_PATHS } from "./nav";
import styles from "./QuickAddFood.module.css";

export type QuickAddAction = "scan" | "type" | "photo" | "describe" | "off" | "manual";

const ORDER: readonly QuickAddAction[] = ["scan", "type", "photo", "describe", "off", "manual"];
const ICON: Readonly<Record<QuickAddAction, IconName>> = { scan: "barcode", type: "keyboard", photo: "camera", describe: "sparkle", off: "search", manual: "plus" };

export interface QuickAddFoodProps {
  /** Actions to leave out (a screen that already is one of them). */
  readonly exclude?: readonly QuickAddAction[];
  /** The text already typed in a search box: «Open Food Facts» then opens with it. */
  readonly offQuery?: string;
  /** Hides the small title (a screen that already says what the buttons are for). */
  readonly untitled?: boolean;
}

/**
 * The quick buttons to add a food, one tap each: scan a code, type a code, photo with AI, describe with AI, search Open
 * Food Facts, fill in by hand. Every button leads to a screen of the foods group (an address of its own), except the two
 * that first need a line of text, which open a small field right under the buttons. It depends on nothing but the router,
 * so any screen can show it.
 */
export function QuickAddFood({ exclude = [], offQuery = "", untitled = false }: QuickAddFoodProps) {
  const t = useCatalog(QUICK_MESSAGES);
  const panelId = useId();
  const [open, setOpen] = useState<"type" | "describe" | null>(null);
  const shown = ORDER.filter((action) => !exclude.includes(action));

  const glyph = (action: QuickAddAction) => (
    <span className={styles["glyph"]} aria-hidden="true">
      <Icon name={ICON[action]} />
    </span>
  );
  const linkTo = (action: QuickAddAction): string => (action === "off" ? offSearchPath(offQuery) : action === "scan" ? QUICK_ADD_PATHS.scan : action === "photo" ? QUICK_ADD_PATHS.photo : QUICK_ADD_PATHS.manual);
  const tile = `${buttonClassName("tonal")} ${styles["tile"]}`;

  return (
    <section className={styles["root"]} aria-label={t("quick.title")}>
      {!untitled && <h2 className={styles["title"]}>{t("quick.title")}</h2>}
      <ul className={styles["grid"]}>
        {shown.map((action) => (
          <li key={action}>
            {action === "type" || action === "describe" ? (
              <button type="button" className={tile} aria-expanded={open === action} aria-controls={panelId} onClick={() => setOpen(open === action ? null : action)}>
                {glyph(action)}
                {t(`quick.${action}`)}
              </button>
            ) : (
              <Link to={linkTo(action)} className={tile}>
                {glyph(action)}
                {t(`quick.${action}`)}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <div id={panelId} className={styles["panel"]}>
        {open === "type" && <TypeCode />}
        {open === "describe" && <Describe />}
      </div>
    </section>
  );
}

/** A code typed by hand: same checks as everywhere (digits, length, check digit, leading zeros kept), then Open Food Facts. */
function TypeCode() {
  const t = useCatalog(QUICK_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const normal = normalizeBarcode(text);
        if (!normal.ok) {
          setProblem(tf(`off.bad.${normal.error}`));
          return;
        }
        void navigate(offProductPath(normal.value));
      }}
    >
      <Field
        label={t("quick.typeField")}
        name="quick-barcode"
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
        hint={t("quick.typeHint")}
        action={<Button type="submit">{t("quick.typeGo")}</Button>}
        {...(problem === null ? {} : { error: problem })}
      />
    </form>
  );
}

/** A free line about the food: it opens the editor of a new food with it as name and description, and the AI sheet over it. */
function Describe() {
  const t = useCatalog(QUICK_MESSAGES);
  const navigate = useNavigate();
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() === "") return;
        const target = describeTarget(text);
        void navigate(target.to, { state: target.state });
      }}
    >
      <Field
        label={t("quick.describeField")}
        name="quick-describe"
        autoComplete="off"
        autoFocus
        enterKeyHint="go"
        maxLength={300}
        value={text}
        onChange={(event) => setText(event.target.value)}
        hint={t("quick.describeHint")}
        action={
          <Button type="submit" disabled={text.trim() === ""}>
            {t("quick.describeGo")}
          </Button>
        }
      />
    </form>
  );
}
