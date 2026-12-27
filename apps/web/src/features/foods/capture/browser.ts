import { err, ok, type Result } from "@sinew/domain";
import { MAX_PHOTO_FILE_BYTES } from "../../../net/file-limits";
import { createFrameDecoder, type FrameDecoder, type NativeDetectorConstructor } from "./decode";
import type { CameraProblem, CameraSession, CaptureEnv, PhotoProblem } from "./env";
import { createIdbPendingStore } from "./pending";
import type { PreparedImage } from "./photo";
import { encodeUnder, fitWithin } from "./shrink";

/*
  The device as the browser gives it: camera (getUserMedia), pictures (canvas) and connection. It is the only file that
  touches those APIs. Pictures are reduced and compressed here and live in memory; none is written anywhere.
*/

/** The shutter's still is only an intermediate: `preparePhoto` reduces it before anything is sent. */
const SNAPSHOT_QUALITY = 0.9;
const THUMB_SIDE = 96;
const THUMB_QUALITY = 0.6;
/** The live picture handed to the decoder: wide enough for a bar code held at arm's length, small enough to be fast. */
const FRAME_MAX_WIDTH = 800;

/** Why the camera could not open, from the error the browser gave. */
export function classifyCameraError(error: unknown): CameraProblem {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return "no-camera";
  if (name === "NotReadableError" || name === "AbortError" || name === "TrackStartError") return "busy";
  if (name === "TypeError") return "unsupported";
  return "failed";
}

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean; zoom?: { min: number; max: number } };

/** The most the track can zoom in, when the browser says (Chrome on Android does; Safari does not): 1 when it cannot. */
function zoomMaxOf(track: MediaStreamTrack | undefined): number {
  try {
    const zoom = (track?.getCapabilities?.() as TorchCapabilities | undefined)?.zoom;
    return zoom !== undefined && Number.isFinite(zoom.max) ? zoom.max : 1;
  } catch {
    return 1;
  }
}

function hasTorch(track: MediaStreamTrack | undefined): boolean {
  try {
    return (track?.getCapabilities?.() as TorchCapabilities | undefined)?.torch === true;
  } catch {
    return false;
  }
}

async function openCamera(): Promise<Result<CameraSession, CameraProblem>> {
  if (!window.isSecureContext) return err("insecure");
  const media = navigator.mediaDevices as MediaDevices | undefined;
  if (media === undefined || typeof media.getUserMedia !== "function") return err("unsupported");
  let stream: MediaStream;
  try {
    stream = await media.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (cause) {
    return err(classifyCameraError(cause));
  }
  const track = stream.getVideoTracks()[0];
  const canvas = document.createElement("canvas");
  let shown: HTMLVideoElement | null = null;
  return ok({
    attach(video) {
      shown = video;
      video.srcObject = stream;
      void video.play().catch(() => undefined);
    },
    grab() {
      if (shown === null || shown.videoWidth === 0 || shown.videoHeight === 0) return null;
      const scale = Math.min(1, FRAME_MAX_WIDTH / shown.videoWidth);
      canvas.width = Math.round(shown.videoWidth * scale);
      canvas.height = Math.round(shown.videoHeight * scale);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) return null;
      context.drawImage(shown, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      return { data: image.data, width: image.width, height: image.height };
    },
    snapshot() {
      if (shown === null || shown.videoWidth === 0 || shown.videoHeight === 0) return Promise.resolve(null);
      const still = document.createElement("canvas");
      still.width = shown.videoWidth;
      still.height = shown.videoHeight;
      still.getContext("2d")?.drawImage(shown, 0, 0);
      return toJpeg(still, SNAPSHOT_QUALITY);
    },
    torch: hasTorch(track),
    async setTorch(on) {
      try {
        await track?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
        return on;
      } catch {
        return false;
      }
    },
    zoomMax: zoomMaxOf(track),
    async setZoom(factor) {
      try {
        await track?.applyConstraints({ advanced: [{ zoom: factor } as MediaTrackConstraintSet] });
        return factor;
      } catch {
        return 1;
      }
    },
    stop() {
      for (const t of stream.getTracks()) t.stop();
      if (shown !== null) shown.srcObject = null;
      shown = null;
    },
  });
}

function readAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const text = String(reader.result);
      resolve(text.slice(text.indexOf(",") + 1));
    };
    reader.readAsDataURL(blob);
  });
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

export function createBrowserEnv(): CaptureEnv {
  let decoder: Promise<FrameDecoder> | null = null;
  const getDecoder = (): Promise<FrameDecoder> => (decoder ??= createFrameDecoder({ native: (globalThis as { BarcodeDetector?: NativeDetectorConstructor }).BarcodeDetector }).catch((cause: unknown) => {
      decoder = null; // a failed download is not remembered: «Try again» asks the network again
      throw cause;
    }));

  async function preparePhoto(file: Blob): Promise<Result<PreparedImage, PhotoProblem>> {
    if (file.size > MAX_PHOTO_FILE_BYTES) return err("unreadable");
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const size = fitWithin(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context === null) return err("unreadable");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();

      // A code in the picture is read here, on the device: it wins over the digits a model would read.
      let scan: PreparedImage["scan"] = null;
      try {
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const hit = await (await getDecoder()).decode({ data: image.data, width: image.width, height: image.height });
        scan = hit === null ? null : { text: hit.text.slice(0, 2048), format: hit.format.slice(0, 40) };
      } catch {
        scan = null;
      }

      const jpeg = await encodeUnder((quality) => toJpeg(canvas, quality));
      if (jpeg === null) return err("unreadable");
      const small = document.createElement("canvas");
      const ratio = THUMB_SIDE / Math.max(canvas.width, canvas.height);
      small.width = Math.max(1, Math.round(canvas.width * ratio));
      small.height = Math.max(1, Math.round(canvas.height * ratio));
      small.getContext("2d")?.drawImage(canvas, 0, 0, small.width, small.height);
      return ok({ id: crypto.randomUUID(), base64: await readAsBase64(jpeg), thumb: small.toDataURL("image/jpeg", THUMB_QUALITY), scan });
    } catch {
      return err("unreadable");
    }
  }

  return {
    openCamera,
    decoder: getDecoder,
    preparePhoto,
    pending: createIdbPendingStore(),
    vibrate(milliseconds) {
      try {
        navigator.vibrate?.(milliseconds);
      } catch {
        // No vibration on this device: the screen shows the result anyway.
      }
    },
    isOnline: () => navigator.onLine,
    onOnline(listener) {
      window.addEventListener("online", listener);
      return () => window.removeEventListener("online", listener);
    },
  };
}
