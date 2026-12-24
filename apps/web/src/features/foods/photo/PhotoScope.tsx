import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { AppRuntime } from "../../../data/types";
import { photoServiceOf } from "./browser";
import { NO_PHOTO_STATUS, type PhotoPlace, type PhotoService, type PhotoStatus } from "./service";

/*
  The photo service of the open screens. A test (or a build with another storage) puts its own service in the context;
  otherwise it is the one of the runtime, which also works while no screen with photos is open (`autosync`).
*/

const PhotoServiceContext = createContext<PhotoService | null>(null);

/** Wraps the screens that show or change photos; opening one sends what is waiting and looks for what is missing. */
export function PhotoScope({ runtime, children }: { readonly runtime: AppRuntime; readonly children: ReactNode }) {
  const outer = useContext(PhotoServiceContext);
  const service = useMemo(() => outer ?? photoServiceOf(runtime), [outer, runtime]);
  useEffect(() => void service.sync(), [service]);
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

const NEVER = (): (() => void) => () => undefined;

export function usePhotoStatus(): PhotoStatus {
  const service = usePhotoService();
  return useSyncExternalStore(service?.subscribe ?? NEVER, () => service?.status() ?? NO_PHOTO_STATUS);
}

/** Where one photo is, kept up to date while the screen is open. */
export function usePhotoPlace(path: string): PhotoPlace {
  const service = usePhotoService();
  return useSyncExternalStore(service?.subscribe ?? NEVER, () => (service?.status().signedIn === true ? service.place(path) : "unknown"));
}
