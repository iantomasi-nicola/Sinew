import { Chevron, List, ListItem, Section } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog, type Catalog } from "../../i18n/catalog";

/** The few words the doors need, apart from the screens' own texts so the Training chunk stays small. */
type DoorKey = "door.title" | "door.weather" | "door.weatherBody" | "door.gear" | "door.gearBody" | "door.icu" | "door.icuBody";
const MESSAGES: Catalog<DoorKey> = {
  it: {
    "door.title": "Collegato",
    "door.weather": "Meteo",
    "door.weatherBody": "Previsioni ora per ora per gli allenamenti all'aperto",
    "door.gear": "Attrezzatura",
    "door.gearBody": "Scarpe, bici, orologi: chilometri e usura",
    "door.icu": "intervals.icu",
    "door.icuBody": "Attività, dettaglio sessione, invio degli allenamenti",
  },
  en: {
    "door.title": "Connected",
    "door.weather": "Weather",
    "door.weatherBody": "Hour-by-hour forecast for outdoor workouts",
    "door.gear": "Gear",
    "door.gearBody": "Shoes, bikes, watches: kilometres and wear",
    "door.icu": "intervals.icu",
    "door.icuBody": "Activities, session detail, sending workouts",
  },
};

/** Doors to the screens of V1.3 (weather, gear, intervals.icu) for the Training area. */
export function ConnectedDoors() {
  const t = useCatalog(MESSAGES);
  return (
    <Section title={t("door.title")}>
      <List label={t("door.title")}>
        <ListItem title={<Link to="/weather">{t("door.weather")}</Link>} description={t("door.weatherBody")} action={<Chevron />} />
        <ListItem title={<Link to="/gear">{t("door.gear")}</Link>} description={t("door.gearBody")} action={<Chevron />} />
        <ListItem title={<Link to="/intervals">{t("door.icu")}</Link>} description={t("door.icuBody")} action={<Chevron />} />
      </List>
    </Section>
  );
}
