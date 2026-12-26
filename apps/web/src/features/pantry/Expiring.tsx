import { daysBetween, EXPIRING_SOON_DAYS, type IsoDate, type UseFirst } from "@sinew/domain";
import { Badge, Button, buttonClassName, List, ListItem } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat } from "./format";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";

/** In words, never by colour alone: «Scaduto», «Scade oggi», «Scade domani», «Scade tra 3 giorni». */
function useExpiryLabel(today: IsoDate): (advice: UseFirst) => string {
  const t = useCatalog(PANTRY_MESSAGES);
  return (advice) => {
    const left = daysBetween(today, advice.earliest);
    if (advice.state === "expired" && left < 0) return t("expiry.expired");
    if (left <= 0) return t("expiry.today");
    return left === 1 ? t("expiry.tomorrow") : fill(t("expiry.in"), { n: String(left) });
  };
}

interface Props {
  readonly advice: readonly UseFirst[];
  readonly names: ReadonlyMap<string, string>;
  readonly today: IsoDate;
  /** «Scarta»: waste movement, taken back by «Annulla» on the screen. */
  readonly onDiscard: (advice: UseFirst) => void;
}

/**
 * «Scade presto»: what is expired or about to expire, most urgent first, one row per food. «Usa nel piano» opens the meal plan, which
 * suggests it; «Scarta» throws it away with «Annulla». Nothing is imposed: it is a list of reminders over the stock lots.
 */
export function Expiring({ advice, names, today, onDiscard }: Props) {
  const t = useCatalog(PANTRY_MESSAGES);
  const format = useFormat();
  const label = useExpiryLabel(today);
  if (advice.length === 0) return null;
  return (
    <section className={styles["expiring"]}>
      <h2 className={styles["eyebrow"]}>{t("expiry.title")}</h2>
      <p className={styles["note"]}>{fill(t("expiry.lead"), { days: String(EXPIRING_SOON_DAYS) })}</p>
      <List wide>
        {advice.map((a) => {
          const name = names.get(a.foodId) ?? a.foodId;
          return (
            <ListItem
              key={a.foodId}
              title={<Link to={`/pantry/${a.foodId}`}>{name}</Link>}
              description={
                <span className={styles["flags"]}>
                  <Badge tone="accent">{label(a)}</Badge>
                  <span>{format.quantity(a.quantity)}</span>
                </span>
              }
              action={
                <span className={styles["rowActions"]}>
                  <Link className={buttonClassName("tonal")} to="/meals" aria-label={fill(t("expiry.useLabel"), { name })}>
                    {t("expiry.use")}
                  </Link>
                  <Button variant="text" aria-label={fill(t("expiry.discardLabel"), { name })} onClick={() => onDiscard(a)}>
                    {t("expiry.discard")}
                  </Button>
                </span>
              }
            />
          );
        })}
      </List>
    </section>
  );
}
