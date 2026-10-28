import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eanModules } from "../../../../apps/web/src/features/foods/capture/test-frames";

/*
  The camera of the end-to-end tests: Chromium's fake device plays a video FILE instead of its test pattern, and this
  file is made here once per run: a white picture with an EAN-13 bar code (an invented code), as an MJPEG stream. The
  same picture, as a JPEG, is what the photo tests choose from the gallery, and a second one without a code is the
  «front of the pack». Nothing real is photographed.
*/

export const FAKE_DIR = join(tmpdir(), "sinew-e2e-fake");
export const FAKE_VIDEO = join(FAKE_DIR, "barcode.mjpeg");
export const FAKE_BARCODE_JPEG = join(FAKE_DIR, "barcode.jpg");
export const FAKE_FRONT_JPEG = join(FAKE_DIR, "front.jpg");
/** The invented code drawn in the pictures (valid check digit). */
export const FAKE_CODE = "8001234567897";

export const FAKE_CAMERA_ARGS = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${FAKE_VIDEO}`];

/** Draws the pictures in a real browser canvas and writes them as files. */
export default async function generateFakeMedia(): Promise<void> {
  mkdirSync(FAKE_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const draw = (kind: "barcode" | "front", modules: string): Promise<string> =>
      page.evaluate(
        ({ kind: what, modules: bars }) => {
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 480;
          const context = canvas.getContext("2d");
          if (context === null) throw new Error("no canvas");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, 640, 480);
          context.fillStyle = "#000000";
          if (what === "barcode") {
            const scale = 5;
            const left = Math.round((640 - bars.length * scale) / 2);
            for (let i = 0; i < bars.length; i++) if (bars[i] === "1") context.fillRect(left + i * scale, 90, scale, 300);
          } else {
            context.font = "48px sans-serif";
            context.fillText("BISCOTTI FINTI", 120, 200);
            context.font = "28px sans-serif";
            context.fillText("Marca Finta - 350 g", 160, 260);
          }
          return canvas.toDataURL("image/jpeg", 0.92).split(",")[1] ?? "";
        },
        { kind, modules },
      );
    const barcode = Buffer.from(await draw("barcode", eanModules(FAKE_CODE)), "base64");
    const front = Buffer.from(await draw("front", ""), "base64");
    writeFileSync(FAKE_BARCODE_JPEG, barcode);
    writeFileSync(FAKE_FRONT_JPEG, front);
    // An MJPEG stream is the pictures one after the other.
    writeFileSync(FAKE_VIDEO, Buffer.concat(Array.from({ length: 45 }, () => barcode)));
  } finally {
    await browser.close();
  }
}
