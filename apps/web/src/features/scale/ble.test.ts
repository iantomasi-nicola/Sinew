import { describe, expect, it } from "vitest";
import { createWebBluetoothPort, MIBEACON_SERVICE } from "./ble";

/** A device that behaves like the browser's: it dispatches `advertisementreceived` events with a service-data map. */
class FakeDevice extends EventTarget {
  aborted = false;
  watching = false;
  constructor(private readonly watchError?: DOMException) {
    super();
  }
  watchAdvertisements(options?: { signal?: AbortSignal }): Promise<void> {
    if (this.watchError !== undefined) return Promise.reject(this.watchError);
    this.watching = true;
    options?.signal?.addEventListener("abort", () => (this.aborted = true));
    return Promise.resolve();
  }
  advertise(serviceData: Map<string, DataView>): void {
    this.dispatchEvent(Object.assign(new Event("advertisementreceived"), { serviceData }));
  }
}

const navigatorOf = (bluetooth: unknown): Navigator => ({ bluetooth }) as unknown as Navigator;
const view = (bytes: number[]): DataView => new DataView(new Uint8Array(bytes).buffer);

describe("the Web Bluetooth adapter", () => {
  it("is unsupported where the browser has no Bluetooth, and says so when asked to start", async () => {
    const port = createWebBluetoothPort({ navigator: navigatorOf(undefined), now: () => 1 });
    expect(port.supported).toBe(false);
    expect(await port.start(() => undefined)).toEqual({ ok: false, error: "unsupported" });
  });

  it("hands over the MiBeacon bytes with the arrival time, ignores other services, and stops cleanly", async () => {
    const device = new FakeDevice();
    const port = createWebBluetoothPort({ navigator: navigatorOf({ requestDevice: async () => device }), now: () => 1234 });
    expect(port.supported).toBe(true);
    const seen: { atMs: number; data: number[] }[] = [];
    const started = await port.start((ad) => seen.push({ atMs: ad.atMs, data: [...ad.data] }));
    expect(started.ok).toBe(true);
    device.advertise(new Map([["0000180f-0000-1000-8000-00805f9b34fb", view([9])]]));
    device.advertise(new Map([[MIBEACON_SERVICE, view([1, 2, 3])]]));
    expect(seen).toEqual([{ atMs: 1234, data: [1, 2, 3] }]);
    if (started.ok) started.value.stop();
    expect(device.aborted).toBe(true);
    device.advertise(new Map([[MIBEACON_SERVICE, view([4])]]));
    expect(seen).toHaveLength(1);
  });

  it.each([
    ["NotFoundError", "cancelled"],
    ["NotAllowedError", "denied"],
    ["SecurityError", "denied"],
    ["NetworkError", "failed"],
  ] as const)("a chooser that rejects with %s is %s", async (name, expected) => {
    const port = createWebBluetoothPort({ navigator: navigatorOf({ requestDevice: async () => Promise.reject(new DOMException("x", name)) }), now: () => 1 });
    expect(await port.start(() => undefined)).toEqual({ ok: false, error: expected });
  });

  it("a device that cannot watch advertisements is unsupported; a refused watch is reported", async () => {
    const bare = new EventTarget();
    const noWatch = createWebBluetoothPort({ navigator: navigatorOf({ requestDevice: async () => bare }), now: () => 1 });
    expect(await noWatch.start(() => undefined)).toEqual({ ok: false, error: "unsupported" });
    const refused = createWebBluetoothPort({ navigator: navigatorOf({ requestDevice: async () => new FakeDevice(new DOMException("x", "NotAllowedError")) }), now: () => 1 });
    expect(await refused.start(() => undefined)).toEqual({ ok: false, error: "denied" });
  });
});
