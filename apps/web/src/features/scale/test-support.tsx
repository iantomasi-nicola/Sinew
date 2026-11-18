import { bytesFromHex } from "@sinew/domain";
import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DataProvider } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { routes } from "../../routes";
import type { TestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";
import { err, ok } from "@sinew/domain";
import type { Advertisement, ScalePort, ScanFailure } from "./ble";
import { SCALE_KEY_SECRET, SCALE_MAC_SECRET } from "./credentials";
import { ScalePortProvider } from "./ScalePortContext";

/*
  Test helpers ONLY. Every secret and packet below is SYNTHETIC, invented for the tests (the same ones the domain decoder tests
  use, built with Node's own AES-CCM): none is a real bind key, MAC or measurement of anyone.
*/

export const SYNTHETIC_KEY = "00112233445566778899aabbccddeeff";
export const SYNTHETIC_MAC = "a4c138112233";
/** 70.3 kg, 512.3 ohm at 50 kHz (the frame also carries a heart-rate field, which the app ignores). */
export const FRAME_WEIGHT = bytesFromHex("48580e4b07905f5b59c4a5419d0182934901000044454112") ?? new Uint8Array();
/** 401.1 ohm at 250 kHz. */
export const FRAME_250 = bytesFromHex("48580e4b0876c4c97e42d3777bccb6299200000029cb269a") ?? new Uint8Array();
/** 2026-11-10 07:30 in the machine's own time zone. */
export const MORNING = new Date(2026, 10, 10, 7, 30, 0).getTime();

export interface FakePort extends ScalePort {
  /** Plays one packet to the listener the screen registered. */
  emit(data: Uint8Array, atMs: number): void;
  readonly starts: () => number;
  readonly stopped: () => boolean;
}

/** A Bluetooth port that plays what the test tells it: supported or not, a failure to start, or packets. Never touches a radio. */
export function createFakePort(options: { readonly supported?: boolean; readonly failure?: ScanFailure } = {}): FakePort {
  let listener: ((ad: Advertisement) => void) | null = null;
  let starts = 0;
  let stopped = false;
  return {
    supported: options.supported ?? true,
    async start(onAdvertisement) {
      starts += 1;
      stopped = false;
      if (options.failure !== undefined) return err(options.failure);
      listener = onAdvertisement;
      return ok({
        stop: () => {
          stopped = true;
          listener = null;
        },
      });
    },
    emit: (data, atMs) => listener?.({ atMs, data }),
    starts: () => starts,
    stopped: () => stopped,
  };
}

/** Puts the (synthetic) key and MAC in the device secrets, as the key section would. */
export async function saveSyntheticSecrets(test: TestRuntime, withMac = true): Promise<void> {
  await test.runtime.data.store.setSecret(SCALE_KEY_SECRET, SYNTHETIC_KEY);
  if (withMac) await test.runtime.data.store.setSecret(SCALE_MAC_SECRET, SYNTHETIC_MAC);
}

export async function openScale(test: TestRuntime, port: ScalePort, locale: "it" | "en" = "it", path = "/settings/scale") {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          <ScalePortProvider port={port}>
            <RouterProvider router={router} />
          </ScalePortProvider>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return { router, ...view };
}
