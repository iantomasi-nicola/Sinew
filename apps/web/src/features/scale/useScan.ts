import { useCallback, useEffect, useRef, useState } from "react";
import type { Weighing } from "@sinew/domain";
import type { Advertisement, ScanFailure, ScalePort, ScanHandle } from "./ble";
import type { ScaleSecrets } from "./credentials";
import { currentWeighing, EMPTY_SESSION, ingest, type FrameFailure, type Session } from "./session";

export type ScanPhase = "idle" | "asking" | "listening" | ScanFailure;

export interface Scan {
  readonly phase: ScanPhase;
  /** The weighing received so far (updates while the scale sends the rest of its frames). */
  readonly weighing: Weighing | null;
  /** Why the latest frame could not be read, while no weighing has been received. */
  readonly failure: FrameFailure | null;
  readonly start: () => void;
  readonly stop: () => void;
  /** Forgets the weighing received (after saving or discarding it) and goes on listening. */
  readonly clear: () => void;
}

/** One listening on the injected port. The secrets are read from a ref at each packet, so changing them never restarts the radio. */
export function useScan(port: ScalePort, secrets: ScaleSecrets): Scan {
  const [phase, setPhase] = useState<ScanPhase>("idle");
  const [session, setSession] = useState<Session>(EMPTY_SESSION);
  const handle = useRef<ScanHandle | null>(null);
  const secretsRef = useRef(secrets);
  secretsRef.current = secrets;

  const release = useCallback((): void => {
    handle.current?.stop();
    handle.current = null;
  }, []);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      release();
    };
  }, [release]);

  const start = useCallback((): void => {
    if (!port.supported) {
      setPhase("unsupported");
      return;
    }
    release();
    setSession(EMPTY_SESSION);
    setPhase("asking");
    // The port is called synchronously from the tap: the browser wants the user gesture.
    void port
      .start((ad: Advertisement) => setSession((s) => ingest(s, ad, secretsRef.current)))
      .then((result) => {
        if (!result.ok) {
          setPhase(result.error);
          return;
        }
        if (!mounted.current) {
          result.value.stop();
          return;
        }
        handle.current = result.value;
        setPhase("listening");
      });
  }, [port, release]);

  const stop = useCallback((): void => {
    release();
    setPhase("idle");
  }, [release]);

  const clear = useCallback((): void => setSession(EMPTY_SESSION), []);

  return { phase, weighing: currentWeighing(session), failure: session.failure, start, stop, clear };
}
