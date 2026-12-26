import { AISLES, type Aisle } from "@sinew/domain";
import { ActionBar, Button, List, ListItem, Sheet } from "@sinew/ui";
import { useCatalog } from "../../i18n/catalog";
import { fill, type Format } from "../pantry/format";
import { moveAisle } from "./aisle-order";
import { SHOPPING_MESSAGES } from "./messages";
import styles from "./Shopping.module.css";

interface Props {
  readonly order: readonly Aisle[];
  readonly format: Format;
  readonly onChange: (order: readonly Aisle[]) => void;
  readonly onClose: () => void;
}

/** «Order the aisles»: the aisles in the order of one's own shop, moved one place at a time (buttons, so it works with a finger, a key or a screen reader). */
export function AisleOrderSheet({ order, format, onChange, onClose }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const usual = order.every((aisle, i) => aisle === AISLES[i]);
  return (
    <Sheet
      title={t("aisles.title")}
      subtitle={t("aisles.lead")}
      closeLabel={t("shop.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t("aisles.title")}
          primary={<Button onClick={onClose}>{t("aisles.done")}</Button>}
          tertiary={
            <Button variant="text" disabled={usual} onClick={() => onChange(AISLES)}>
              {t("aisles.reset")}
            </Button>
          }
        />
      }
    >
      <List label={t("aisles.title")}>
        {order.map((aisle, index) => (
          <ListItem
            key={aisle}
            title={format.aisle(aisle)}
            action={
              <span className={styles["pair"]}>
                <Button variant="tonal" disabled={index === 0} aria-label={fill(t("aisles.up"), { name: format.aisle(aisle) })} onClick={() => onChange(moveAisle(order, aisle, -1))}>
                  {t("aisles.upShort")}
                </Button>
                <Button variant="tonal" disabled={index === order.length - 1} aria-label={fill(t("aisles.down"), { name: format.aisle(aisle) })} onClick={() => onChange(moveAisle(order, aisle, 1))}>
                  {t("aisles.downShort")}
                </Button>
              </span>
            }
          />
        ))}
      </List>
    </Sheet>
  );
}
