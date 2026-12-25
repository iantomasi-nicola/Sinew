import { Button, Callout, Field, List, ListItem, PageHeader } from "@sinew/ui";
import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import type { PlaceHit } from "./client";
import { askPosition, forgetPlace, readPlace, savePlace } from "./place";
import { WEATHER_MESSAGES, type WeatherKey } from "./messages";
import { useWeatherClient } from "./WeatherClientContext";
import styles from "./Weather.module.css";

/** `/weather/place` — choose the place by name or from the device position (only on tap); the place stays on this device. */
export function WeatherPlace() {
  const t = useCatalog(WEATHER_MESSAGES);
  const { locale } = useLocale();
  const client = useWeatherClient();
  const navigate = useNavigate();
  const [place, setPlace] = useState(() => readPlace());
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<readonly PlaceHit[] | null>(null);
  const [busy, setBusy] = useState<"search" | "device" | null>(null);
  const [message, setMessage] = useState<{ readonly text: string; readonly problem: boolean } | null>(null);
  const stop = useRef<AbortController | null>(null);

  const keep = (name: string, latitude: number, longitude: number, from: "device" | "search"): void => {
    if (savePlace({ name, latitude, longitude, from })) {
      setPlace(readPlace());
      setHits(null);
      setMessage({ text: t("pl.saved"), problem: false });
    } else setMessage({ text: t("pl.saveFailed"), problem: true });
  };

  const search = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    stop.current?.abort();
    const controller = new AbortController();
    stop.current = controller;
    setBusy("search");
    setMessage(null);
    const answer = await client.search(query, locale, controller.signal);
    if (controller.signal.aborted) return;
    setBusy(null);
    if (!answer.ok) setMessage({ text: t(`wx.error.${answer.error.kind}` as WeatherKey), problem: true });
    else setHits(answer.value);
  };

  const useDevice = async (): Promise<void> => {
    setBusy("device");
    setMessage(null);
    const got = await askPosition();
    setBusy(null);
    if (!got.ok) setMessage({ text: t(`pl.error.${got.error}` as WeatherKey), problem: true });
    else keep(t("pl.deviceName"), got.latitude, got.longitude, "device");
  };

  return (
    <>
      <PageHeader back={<BackLink to="/weather">{t("pl.back")}</BackLink>} title={t("pl.title")} subtitle={t("pl.lead")} />
      <div className={styles["stack"]}>
        <p className={styles["note"]}>{place === null ? t("pl.none") : `${t("pl.current")}: ${place.name} (${place.from === "device" ? t("pl.currentDevice") : t("pl.currentSearch")})`}</p>
        <form className={styles["search"]} onSubmit={(e) => void search(e)}>
          <Field label={t("pl.search")} hint={t("pl.searchHint")} value={query} onChange={(e) => setQuery(e.target.value)} maxLength={80} autoComplete="off" enterKeyHint="search" />
          <div className={styles["row"]}>
            <Button type="submit" busy={busy === "search"} disabled={query.trim().length < 2}>
              {busy === "search" ? t("pl.searching") : t("pl.searchAction")}
            </Button>
          </div>
        </form>
        {hits !== null && (hits.length === 0 ? <p className={styles["note"]}>{t("pl.noResults")}</p> : (
          <List label={t("pl.search")}>
            {hits.map((h) => (
              <ListItem key={`${h.latitude},${h.longitude},${h.name}`} title={<button type="button" className={styles["pick"]} onClick={() => keep(h.name, h.latitude, h.longitude, "search")} aria-label={t("pl.pick").replace("{name}", h.name)}>{h.name}</button>} description={h.region ?? undefined} />
            ))}
          </List>
        ))}
        <div className={styles["results"]}>
          <div className={styles["row"]}>
            <Button variant="tonal" busy={busy === "device"} onClick={() => void useDevice()}>
              {busy === "device" ? t("pl.locating") : t("pl.useDevice")}
            </Button>
          </div>
          <p className={styles["note"]}>{t("pl.useDeviceHint")}</p>
        </div>
        {message !== null && (message.problem ? <p className={styles["problem"]} role="alert">{message.text}</p> : <Callout>{message.text}</Callout>)}
        <div className={styles["row"]}>
          {place !== null && (
            <>
              <Button onClick={() => void navigate("/weather")}>{t("pl.done")}</Button>
              <Button variant="text" onClick={() => { forgetPlace(); setPlace(null); setMessage({ text: t("pl.forgotten"), problem: false }); }}>{t("pl.forget")}</Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
