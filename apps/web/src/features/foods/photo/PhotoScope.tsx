import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { AppRuntime } from "../../../data/types";
import { createBrowserPhotoLocal, type PhotoLocal } from "./local";
import { createPhotoService, type PhotoService, type PhotoStatus } from "./service";

/*
  The photo service of the open screens. A test (or a build with another storage) puts its own service in the context;
  otherwise the browser one is made once per runtime: the device's database, the account's storage, the real clock.
*/

const PhotoServiceContext = createContext<PhotoService | null>(null);

let sharedLocal: PhotoLocal | null = null;

/** The device's photo database, opened once and shared by the photo service and the full backup. */
export function sharedPhotoLocal(): PhotoLocal {
  sharedLocal ??= createBrowserPhotoLocal();
  return sharedLocal;
}

const services = new WeakMap<AppRuntime, PhotoService>();

/** The signed address opens a private picture: neither the address nor the picture may stay in the browser's HTTP cache (the photo database keeps the picture). */
export async function downloadPhoto(url: string): Promise<Blob | null> {
  const response = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
  return response.ok ? response.blob() : null;
}

/** The device's photo service for a runtime (one per runtime): the screens' scope and the «free space» action share it. */
export function browserService(runtime: AppRuntime): PhotoService {
  let service = services.get(runtime);
  if (service === undefined) {
    service = createPhotoService({ local: sharedPhotoLocal(), session: () => runtime.sync.storageSession(), now: () => Date.now(), download: downloadPhoto, objectUrl: (blob) => URL.createObjectURL(blob) });
    services.set(runtime, service);
  }
  return service;
}

/** Wraps the screens that show or change photos; it also sends whatever is waiting for the cloud when the screen opens, when the connection returns and when the account changes. */
export function PhotoScope({ runtime, children }: { readonly runtime: AppRuntime; readonly children: ReactNode }) {
  const outer = useContext(PhotoServiceContext);
  const service = useMemo(() => outer ?? browserService(runtime), [outer, runtime]);
  useEffect(() => {
    const send = (): void => void service.flush();
    send();
    window.addEventListener("online", send);
    const stop = runtime.sync.subscribe(send);
    return () => {
      window.removeEventListener("online", send);
      stop();
    };
  }, [service, runtime]);
  return <PhotoServiceContext value={service}>{children}</PhotoServiceContext>;
}

/** Tests hand the screens a service of their own. */
export function PhotoServiceProvider({ service, children }: { readonly service: PhotoService; readonly children: ReactNode }) {
  return <PhotoServiceContext value={service}>{children}</PhotoServiceContext>;
}

/** The service of the surrounding scope, or `null` outside one (the picture then shows its placeholder). */
export function usePhotoService(): PhotoService | null {
  return useContext(PhotoServiceContext);
}

const EMPTY: PhotoStatus = { pending: 0, signedIn: false, rejected: [] };
const NEVER = (): (() => void) => () => undefined;

export function usePhotoStatus(): PhotoStatus {
  const service = usePhotoService();
  return useSyncExternalStore(service?.subscribe ?? NEVER, () => service?.status() ?? EMPTY);
}
