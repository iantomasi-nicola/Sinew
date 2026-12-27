import { ReferenceClientProvider } from "../reference/ReferenceClientContext";
import { fakeReference } from "../reference/test-support";
import type { ReferenceClient } from "../reference/usda";
import { err, ok, type Result } from "@sinew/domain";
import type { AiProviderError } from "@sinew/data";
import { render, screen } from "@testing-library/react";
import { DataProvider } from "../../../data/AppData";
import type { AppRuntime } from "../../../data/types";
import { LocaleProvider } from "../../../i18n/LocaleProvider";
import type { TestRuntime } from "../../../test-support/runtime";
import { PaletteProvider } from "../../../theme/PaletteProvider";
import { AiClientProvider } from "../../ai/AiClientContext";
import type { AiClient, AiCompletion, AiRequest } from "../../ai/client";
import type { AiProviderId, AiService } from "../../ai/services";
import { OffClientProvider } from "../off/OffClientContext";
import { fakeOff, type FakeOff } from "../test-support";
import { createFrameDecoder, type Frame } from "./decode";
import { CaptureEnvProvider, type CameraProblem, type CameraSession, type CaptureEnv, type PhotoProblem } from "./env";
import type { PendingStore } from "./pending";
import type { PreparedImage, PreparedPhoto } from "./photo";
import { memoryRouter } from "../../../test-support/router";

/*
  Everything a capture test needs from the outside, invented: a camera that shows given pictures, photos that are already
  «prepared», a connection that can be switched, an AI that answers from a script. No device, no network, no key.
*/

export interface FakeCamera {
  /** The pictures the camera shows, in turn (the last one stays). */
  frames: Frame[];
  problem: CameraProblem | null;
  torch: boolean;
  opened: number;
  stopped: number;
  torchOn: boolean;
  /** What the camera can zoom to (1 = nothing), and where it is now. */
  zoomMax: number;
  zoom: number;
  /** Stills taken with the shutter: the file is named `shot-N.jpg`. */
  shots: number;
}

export interface FakeEnv extends CaptureEnv {
  readonly camera: FakeCamera;
  readonly state: { online: boolean; vibrations: number[]; pendingBroken: boolean };
  /** Photos by file name, what `preparePhoto` makes of a file with that name. */
  readonly photos: Map<string, PreparedImage | PhotoProblem>;
  readonly kept: Map<string, readonly PreparedPhoto[]>;
  /** Brings the connection back and tells the listeners. */
  goOnline(): void;
}

export function fakeEnv(): FakeEnv {
  const camera: FakeCamera = { frames: [], problem: null, torch: false, opened: 0, stopped: 0, torchOn: false, zoomMax: 1, zoom: 1, shots: 0 };
  const state = { online: true, vibrations: [] as number[], pendingBroken: false };
  const listeners = new Set<() => void>();
  const kept = new Map<string, readonly PreparedPhoto[]>();
  const photos = new Map<string, PreparedImage | PhotoProblem>();
  const pending: PendingStore = {
    load: async (key) => kept.get(key) ?? [],
    save: async (key, list) => {
      if (state.pendingBroken) return false;
      kept.set(key, list);
      return true;
    },
    clear: async (key) => void kept.delete(key),
  };
  return {
    camera,
    state,
    photos,
    kept,
    pending,
    async openCamera(): Promise<Result<CameraSession, CameraProblem>> {
      if (camera.problem !== null) return err(camera.problem);
      camera.opened++;
      let shown = 0;
      return ok({
        attach: () => undefined,
        grab: () => camera.frames[Math.min(shown++, camera.frames.length - 1)] ?? null,
        snapshot: async () => new File(["x"], `shot-${++camera.shots}.jpg`, { type: "image/jpeg" }),
        torch: camera.torch,
        setTorch: async (on) => {
          camera.torchOn = on;
          return on;
        },
        zoomMax: camera.zoomMax,
        setZoom: async (factor) => {
          camera.zoom = Math.min(factor, camera.zoomMax);
          return camera.zoom;
        },
        stop: () => void camera.stopped++,
      });
    },
    // The real JavaScript decoder, on the synthetic pictures.
    decoder: () => createFrameDecoder({}),
    async preparePhoto(file) {
      const made = photos.get((file as File).name);
      if (made === undefined || typeof made === "string") return err(made ?? "unreadable");
      return ok(made);
    },
    vibrate: (ms) => void state.vibrations.push(ms),
    isOnline: () => state.online,
    onOnline(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    goOnline() {
      state.online = true;
      for (const listener of [...listeners]) listener();
    },
  };
}

export const photo = (id: string, scan: PreparedImage["scan"] = null): PreparedPhoto => ({ id, base64: `QUJD${id}`, thumb: "data:image/jpeg;base64,AAAA", scan, kind: "label" });

export interface FakeAi extends AiClient {
  /** What each call to the AI was given. */
  readonly requests: AiRequest[];
  /** Answers in turn: a text, or a failure (the last one stays). */
  script: (string | AiProviderError)[];
  keys: Set<AiProviderId>;
  checks: (AiProviderError | "ok")[];
  /** Stops the answer until released (to test the wait and the stop). */
  hold: boolean;
  release: () => void;
}

export function fakeAi(options: { readonly key?: boolean } = {}): FakeAi {
  let wake: (() => void) | null = null;
  const ai: FakeAi = {
    requests: [],
    script: [],
    keys: new Set(options.key === false ? [] : (["gemini"] as const)),
    checks: [],
    hold: false,
    release: () => wake?.(),
    async services() {
      return [...ai.keys].map((provider): AiService => ({ provider, model: "gemini-test" }));
    },
    async complete(_service, request): Promise<Result<AiCompletion, AiProviderError>> {
      ai.requests.push(request);
      if (ai.hold) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          request.signal?.addEventListener("abort", () => resolve());
        });
        if (request.signal?.aborted === true) return err({ kind: "aborted", message: "Stopped" });
      }
      const step = ai.script[Math.min(ai.requests.length - 1, ai.script.length - 1)];
      if (step === undefined) return err({ kind: "no-service", message: "nothing scripted" });
      return typeof step === "string" ? ok({ text: step, model: "gemini-test-001" }) : err(step);
    },
    async check() {
      const next = ai.checks.shift() ?? "ok";
      return next === "ok" ? ok(undefined) : err(next);
    },
  };
  return ai;
}

export interface OpenCapture {
  readonly off?: FakeOff;
  readonly env?: FakeEnv;
  readonly ai?: FakeAi;
  readonly reference?: ReferenceClient;
  readonly state?: unknown;
}

/** Renders the real route table at an address (with router state if the test needs it) over the test runtime and the fakes. */
export async function openCapture(path: string, test: TestRuntime, options: OpenCapture = {}) {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const url = new URL(path, "http://localhost");
  const { router, routed } = memoryRouter({ pathname: url.pathname, search: url.search, hash: url.hash, state: options.state ?? null });
  const env = options.env ?? fakeEnv();
  const ai = options.ai ?? fakeAi();
  const off = options.off ?? fakeOff();
  const view = render(
    <PaletteProvider>
      <LocaleProvider initial="it">
        <DataProvider boot={boot}>
          <OffClientProvider client={off}>
            <AiClientProvider client={ai}>
              <CaptureEnvProvider env={env}>
                <ReferenceClientProvider client={options.reference ?? fakeReference()}>
                  {routed}
                </ReferenceClientProvider>
              </CaptureEnvProvider>
            </AiClientProvider>
          </OffClientProvider>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return { router, env, ai, off, ...view };
}
