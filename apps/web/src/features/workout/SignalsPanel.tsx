import { Disclosure, SegmentedControl, Switch } from "@sinew/ui";
import type { Signals } from "./storage";
import type { WorkoutText } from "./useWords";
import styles from "./Live.module.css";

type Level = "low" | "medium" | "high";

const LEVELS: Readonly<Record<Level, number>> = { low: 0.3, medium: 0.6, high: 1 };

/** The nearest of the three levels to a stored volume. */
function levelOf(volume: number): Level {
  let best: Level = "medium";
  let gap = Number.POSITIVE_INFINITY;
  for (const level of ["low", "medium", "high"] as const) {
    const g = Math.abs(LEVELS[level] - volume);
    if (g < gap) {
      gap = g;
      best = level;
    }
  }
  return best;
}

export interface SignalsPanelProps {
  readonly signals: Signals;
  readonly onChange: (next: Signals) => void;
  readonly text: WorkoutText;
  /** Called from the taps, which is when the browser allows sound to start. */
  readonly onTap: () => void;
}

/** Sound, vibration and voice: each on or off, the beep and the voice with their own volume. Closed by default; remembered on the device. */
export function SignalsPanel({ signals, onChange, text, onTap }: SignalsPanelProps) {
  const { t } = text;
  const options = (["low", "medium", "high"] as const).map((level) => ({ value: level, label: t(`sig.${level}`) }));
  const change = (next: Signals): void => {
    onTap();
    onChange(next);
  };
  return (
    <Disclosure title={t("sig.title")}>
      <div className={styles["signals"]}>
        <Switch checked={signals.sound} onChange={(sound) => change({ ...signals, sound })}>
          {t("sig.sound")}
        </Switch>
        {signals.sound && <SegmentedControl label={t("sig.soundVolume")} options={options} value={levelOf(signals.soundVolume)} onChange={(level) => change({ ...signals, soundVolume: LEVELS[level] })} />}
        <Switch checked={signals.vibration} onChange={(vibration) => change({ ...signals, vibration })}>
          {t("sig.vibration")}
        </Switch>
        <Switch checked={signals.voice} onChange={(voice) => change({ ...signals, voice })}>
          {t("sig.voice")}
        </Switch>
        {signals.voice && <SegmentedControl label={t("sig.voiceVolume")} options={options} value={levelOf(signals.voiceVolume)} onChange={(level) => change({ ...signals, voiceVolume: LEVELS[level] })} />}
        <p className={styles["note"]}>{t("sig.note")}</p>
      </div>
    </Disclosure>
  );
}
