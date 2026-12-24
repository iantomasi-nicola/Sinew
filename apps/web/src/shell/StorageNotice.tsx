import { lazy, Suspense, useSyncExternalStore } from "react";
import { useAppData } from "../data/AppData";
import { storageAlert } from "../data/storage-alert";

/** The body (backup, photos, the texts) is fetched only the first time a write is refused: most sessions never need it. */
const Body = lazy(() => import("./StorageNoticeBody").then((m) => ({ default: m.StorageNoticeBody })));

/** Nothing until a write is refused for lack of space. */
export default function StorageNotice() {
  const full = useSyncExternalStore(storageAlert.subscribe, storageAlert.getSnapshot);
  const state = useAppData();
  return full && state.phase === "ready" ? (
    <Suspense fallback={null}>
      <Body runtime={state.runtime} />
    </Suspense>
  ) : null;
}
