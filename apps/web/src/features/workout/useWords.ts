import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { WORKOUT_MESSAGES, type WorkoutKey } from "./messages";
import type { SpeechWords } from "./model";
import type { Words } from "./phaseText";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";

export interface WorkoutText {
  readonly t: (key: WorkoutKey) => string;
  readonly locale: "it" | "en";
  readonly words: Words;
  readonly speech: SpeechWords;
  /** BCP 47 tag for the voice. */
  readonly language: string;
  /** Italian writes 72,5; English 72.5. */
  readonly decimalComma: boolean;
  readonly time: (ms: number) => string;
}

/** Everything a Workout Live screen needs to speak the person's language: texts, numbers, the voice's words and the clock time. */
export function useWorkoutText(): WorkoutText {
  const t = useCatalog(WORKOUT_MESSAGES);
  const { locale } = useLocale();
  return useMemo<WorkoutText>(() => {
    const numbers = numberFormat(locale, { maximumFractionDigits: 2 });
    const clock = dateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
    return {
      t,
      locale,
      words: { t, number: (value) => numbers.format(value) },
      speech: {
        go: t("say.go"),
        rest: t("say.rest"),
        restEnd: t("say.restEnd"),
        halfway: t("say.halfway"),
        lastSet: t("say.lastSet"),
        finished: t("say.finished"),
        countdown: [t("say.3"), t("say.2"), t("say.1")],
      },
      language: locale === "it" ? "it-IT" : "en-US",
      decimalComma: locale === "it",
      time: (ms) => clock.format(new Date(ms)),
    };
  }, [t, locale]);
}
