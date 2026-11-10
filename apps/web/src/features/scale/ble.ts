import { err, ok, type Result } from "@sinew/domain";

/*
  The Bluetooth door of the scale screen. Everything the screen knows about radio is this one small interface, so the screen,
  the tests and the end-to-end run all work with a fake that plays SYNTHETIC packets, and the real adapter below is the only
  place that touches `navigator.bluetooth`.

  What is NOT verified (first manual test on the Pixel, see docs/LEGACY_MAP.csv SNW-900): that Chrome for Android lists the
  S400 in the device chooser, and that `watchAdvertisements()` hands over the 0xFE95 service data of its encrypted frames.
*/

/** MiBeacon service UUID (Xiaomi, 16-bit 0xFE95) as the browser names it in `serviceData`. */
export const MIBEACON_SERVICE = "0000fe95-0000-1000-8000-00805f9b34fb";
const MIBEACON_SHORT = 0xfe95;

/** One broadcast of the scale: the service-data bytes and the instant they arrived (ms since epoch). */
export type Advertisement = Readonly<{ atMs: number; data: Uint8Array }>;

export type ScanFailure = "unsupported" | "denied" | "cancelled" | "failed";

export interface ScanHandle {
  stop(): void;
}

export interface ScalePort {
  /** `false` where the browser has no Web Bluetooth (iPad Safari, Firefox): the screen explains it and never errors. */
  readonly supported: boolean;
  /** Must be called straight from a tap (the browser asks for the user gesture). Resolves once the listening has begun. */
  start(onAdvertisement: (ad: Advertisement) => void): Promise<Result<ScanHandle, ScanFailure>>;
}

// ------------------------------------------------------------------ the real adapter (typed by hand: lib.dom has no Bluetooth)

interface BtAdvertisementEvent extends Event {
  readonly serviceData?: ReadonlyMap<string, DataView>;
}
interface BtDevice extends EventTarget {
  watchAdvertisements?(options?: { signal?: AbortSignal }): Promise<void>;
}
interface BtApi {
  requestDevice(options: { acceptAllDevices: true; optionalServices: number[] }): Promise<BtDevice>;
}

function bluetoothOf(nav: Navigator | undefined): BtApi | null {
  const candidate = (nav as (Navigator & { bluetooth?: BtApi }) | undefined)?.bluetooth;
  return candidate !== undefined && typeof candidate.requestDevice === "function" ? candidate : null;
}

function failureOf(cause: unknown): ScanFailure {
  const name = cause instanceof DOMException ? cause.name : "";
  // «NotFoundError» is what the chooser reports when the person closes it without choosing.
  if (name === "NotFoundError" || name === "AbortError") return "cancelled";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  return "failed";
}

export function createWebBluetoothPort(env: { readonly navigator: Navigator | undefined; readonly now: () => number } = { navigator: globalThis.navigator, now: () => Date.now() }): ScalePort {
  const api = bluetoothOf(env.navigator);
  return {
    supported: api !== null,
    async start(onAdvertisement) {
      if (api === null) return err("unsupported");
      let device: BtDevice;
      try {
        device = await api.requestDevice({ acceptAllDevices: true, optionalServices: [MIBEACON_SHORT] });
      } catch (cause) {
        return err(failureOf(cause));
      }
      if (typeof device.watchAdvertisements !== "function") return err("unsupported");
      const abort = new AbortController();
      const listener = (event: Event): void => {
        const view = (event as BtAdvertisementEvent).serviceData?.get(MIBEACON_SERVICE);
        if (view === undefined) return;
        onAdvertisement({ atMs: env.now(), data: new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)) });
      };
      device.addEventListener("advertisementreceived", listener);
      try {
        await device.watchAdvertisements({ signal: abort.signal });
      } catch (cause) {
        device.removeEventListener("advertisementreceived", listener);
        return err(failureOf(cause));
      }
      return ok({
        stop: () => {
          abort.abort();
          device.removeEventListener("advertisementreceived", listener);
        },
      });
    },
  };
}
