import type { Locale } from "../../i18n/messages";
import type { Catalog } from "../../i18n/catalog";
import { INSIGHTS_MESSAGES } from "../insights/messages";
import { LIFESTYLE_MESSAGES } from "../lifestyle/messages";
import { RECAP_MESSAGES } from "../lifestyle/recap-messages";
import { PROGRESS_MESSAGES } from "../progress/messages";
import { REPORT_MESSAGES } from "../report/messages";

/** The screens the assistant can explain. */
export const GUIDED_SCREENS = ["insights", "recap", "wellbeing", "energy", "progress", "report"] as const;
export type GuidedScreen = (typeof GUIDED_SCREENS)[number];

const from =
  <K extends string>(catalog: Catalog<K>, ...keys: readonly K[]) =>
  (locale: Locale): readonly string[] =>
    keys.map((key) => catalog[locale][key]);

/** What the app says about each screen, taken from the texts that screen shows: a second description would drift from the first. */
const GUIDES: Readonly<Record<GuidedScreen, (locale: Locale) => readonly string[]>> = {
  insights: from(INSIGHTS_MESSAGES, "in.lead", "in.how.mean", "in.how.compare", "in.how.food", "in.how.bodyFat", "in.how.sleep", "in.how.hrv", "in.how.feelings", "in.how.training"),
  recap: from(RECAP_MESSAGES, "rc.lead", "rc.note", "rc.heatLead"),
  wellbeing: from(LIFESTYLE_MESSAGES, "wb.lead", "wb.measuredNote", "wb.trendEmpty"),
  energy: from(PROGRESS_MESSAGES, "energy.lead", "energy.howLead", "energy.observedBody", "energy.observedSigmaNote", "energy.factorialCompendiumNote"),
  progress: from(PROGRESS_MESSAGES, "progress.lead", "progress.howMean", "progress.nutritionEmptyBody", "progress.balanceNote"),
  report: from(REPORT_MESSAGES, "report.lead", "report.nutrition.offPlanNote", "report.habits.lead"),
};

export const guideOf = (screen: GuidedScreen, locale: Locale): readonly string[] => GUIDES[screen](locale);
