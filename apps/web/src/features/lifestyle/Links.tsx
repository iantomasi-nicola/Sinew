import { Card, Chevron, List, ListItem, QuietRow, Section } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog, type Catalog } from "../../i18n/catalog";

/** The few words the doors to the lifestyle screens need, apart from the screens' own texts so the Body and the Check-in chunks stay small. */
type LinkKey = "ls.door.title" | "ls.door.journal" | "ls.door.journalBody" | "ls.door.wellbeing" | "ls.door.wellbeingBody" | "ls.door.soreness" | "ls.door.sorenessBody" | "ls.door.checkin";
const MESSAGES: Catalog<LinkKey> = {
  it: {
    "ls.door.title": "Diario e benessere",
    "ls.door.journal": "Diario",
    "ls.door.journalBody": "Note libere con etichette, ricerca",
    "ls.door.wellbeing": "Come stai",
    "ls.door.wellbeingBody": "Umore, energia, stress e sonno percepito",
    "ls.door.soreness": "Dolori muscolari",
    "ls.door.sorenessBody": "Per gruppo muscolare, con lo storico",
    "ls.door.checkin": "Come stai e dolori: un tocco",
  },
  en: {
    "ls.door.title": "Journal and wellbeing",
    "ls.door.journal": "Journal",
    "ls.door.journalBody": "Free notes with tags and search",
    "ls.door.wellbeing": "How you feel",
    "ls.door.wellbeingBody": "Mood, energy, stress and perceived sleep",
    "ls.door.soreness": "Muscle soreness",
    "ls.door.sorenessBody": "By muscle group, with history",
    "ls.door.checkin": "How you feel and soreness: one tap",
  },
};

export const WELLBEING_HREF = "/progress/wellbeing";

/** The three screens as a list, for the Body screen. */
export function LifestyleLinks() {
  const t = useCatalog(MESSAGES);
  return (
    <Section title={t("ls.door.title")}>
      <List label={t("ls.door.title")}>
        <ListItem title={<Link to="/progress/journal">{t("ls.door.journal")}</Link>} description={t("ls.door.journalBody")} action={<Chevron />} />
        <ListItem title={<Link to={WELLBEING_HREF}>{t("ls.door.wellbeing")}</Link>} description={t("ls.door.wellbeingBody")} action={<Chevron />} />
        <ListItem title={<Link to="/progress/soreness">{t("ls.door.soreness")}</Link>} description={t("ls.door.sorenessBody")} action={<Chevron />} />
      </List>
    </Section>
  );
}

/** One quiet line in the Check-in: the feelings of the day are one tap away, nothing added to the form. */
export function LifestyleRow() {
  const t = useCatalog(MESSAGES);
  return (
    <Card>
      <QuietRow>
        <Link to={WELLBEING_HREF}>{t("ls.door.checkin")}</Link>
      </QuietRow>
    </Card>
  );
}
