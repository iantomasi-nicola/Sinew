import type { Page } from "@playwright/test";

/*
  A fake Web Bluetooth for the scale tests: `navigator.bluetooth` is replaced by a device that plays SYNTHETIC packets (built
  with Node's own AES-CCM for an invented key and MAC, see the domain decoder tests). Nothing here is a real key or address.
*/

export const KEY = "00112233445566778899aabbccddeeff";
export const MAC = "A4:C1:38:11:22:33";
export const FRAME_WEIGHT = [0x48, 0x58, 0x0e, 0x4b, 0x07, 0x90, 0x5f, 0x5b, 0x59, 0xc4, 0xa5, 0x41, 0x9d, 0x01, 0x82, 0x93, 0x49, 0x01, 0x00, 0x00, 0x44, 0x45, 0x41, 0x12];
export const FRAME_250 = [0x48, 0x58, 0x0e, 0x4b, 0x08, 0x76, 0xc4, 0xc9, 0x7e, 0x42, 0xd3, 0x77, 0x7b, 0xcc, 0xb6, 0x29, 0x92, 0x00, 0x00, 0x00, 0x29, 0xcb, 0x26, 0x9a];

export type Mode = "works" | "denied" | "absent";

export async function fakeBluetooth(page: Page, mode: Mode): Promise<void> {
  await page.addInitScript((m) => {
    if (m === "absent") {
      Object.defineProperty(navigator, "bluetooth", { value: undefined, configurable: true });
      return;
    }
    const device = new EventTarget() as EventTarget & { watchAdvertisements: () => Promise<void> };
    device.watchAdvertisements = () => Promise.resolve();
    (window as unknown as { __advertise: (bytes: number[]) => void }).__advertise = (bytes) => {
      const buffer = new Uint8Array(bytes).buffer;
      const event = Object.assign(new Event("advertisementreceived"), { serviceData: new Map([["0000fe95-0000-1000-8000-00805f9b34fb", new DataView(buffer)]]) });
      device.dispatchEvent(event);
    };
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: { requestDevice: () => (m === "denied" ? Promise.reject(new DOMException("blocked", "NotAllowedError")) : Promise.resolve(device)) },
    });
  }, mode);
}

export const advertise = (page: Page, bytes: number[]) => page.evaluate((b) => (window as unknown as { __advertise: (x: number[]) => void }).__advertise(b), bytes);

