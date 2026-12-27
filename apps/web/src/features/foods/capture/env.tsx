import type { Result } from "@sinew/domain";
import { createContext, useContext, type ReactNode } from "react";
import type { Frame, FrameDecoder } from "./decode";
import { createBrowserEnv } from "./browser";
import type { PendingStore } from "./pending";
import type { PreparedImage } from "./photo";

/*
  What the capture screens need from the device, behind one small port. The browser's implementation is in `browser.ts`;
  tests hand the screens their own (synthetic pictures, scripted problems), and the end-to-end tests run the real one
  against the fake camera of the browser. Nothing here saves a picture.
*/

export type CameraProblem = "insecure" | "unsupported" | "denied" | "no-camera" | "busy" | "failed";
export type PhotoProblem = "unreadable";

/** A camera that is open: the screen shows it in a video element and asks for the current picture. */
export interface CameraSession {
  attach(video: HTMLVideoElement): void;
  /** The current picture (at most about 800 px wide), or `null` while the camera has not delivered one yet. */
  grab(): Frame | null;
  /** A still picture at the camera's full size (a photo of the product), or `null` while the camera has not delivered one yet. */
  snapshot(): Promise<Blob | null>;
  /** The camera has a torch. */
  readonly torch: boolean;
  /** Switches the torch; says whether it is on now. */
  setTorch(on: boolean): Promise<boolean>;
  /** The most the camera can zoom in (1 = it cannot), when the browser exposes it. */
  readonly zoomMax: number;
  /** Zooms to `factor` (1 = none); says the factor now in force. */
  setZoom(factor: number): Promise<number>;
  stop(): void;
}

export interface CaptureEnv {
  openCamera(): Promise<Result<CameraSession, CameraProblem>>;
  decoder(): Promise<FrameDecoder>;
  /** Reduces and compresses a picture from the camera or the gallery, and reads a code in it if there is one. */
  preparePhoto(file: Blob): Promise<Result<PreparedImage, PhotoProblem>>;
  /** Photos waiting for a connection. */
  readonly pending: PendingStore;
  vibrate(milliseconds: number): void;
  isOnline(): boolean;
  /** Calls `listener` when the connection comes back; returns the way to stop listening. */
  onOnline(listener: () => void): () => void;
}

const CaptureEnvContext = createContext<CaptureEnv | null>(null);

/** Tests (and any future build with another camera) hand the screens their own device. */
export function CaptureEnvProvider({ env, children }: { readonly env: CaptureEnv; readonly children: ReactNode }) {
  return <CaptureEnvContext value={env}>{children}</CaptureEnvContext>;
}

let session: CaptureEnv | null = null;

export function useCaptureEnv(): CaptureEnv {
  const injected = useContext(CaptureEnvContext);
  session ??= createBrowserEnv();
  return injected ?? session;
}
