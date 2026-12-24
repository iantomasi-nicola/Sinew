import { Component, Suspense, lazy, type ComponentType, type ReactElement, type ReactNode } from "react";

/** One entry per screen whose download failed: calling it makes the screen ask the network again (`lazy` alone remembers a failure for ever). */
const failedDownloads = new Set<() => void>();

/**
 * A screen in its own chunk, as the element of a route. The download starts when the route is first shown; until it arrives the
 * nearest `Suspense` decides what is on screen (on a navigation, the screen the person is leaving).
 */
export function screen(load: () => Promise<ComponentType>): ReactElement {
  const start = () =>
    lazy(async () => {
      try {
        return { default: await load() };
      } catch (cause) {
        failedDownloads.add(() => (View = start()));
        throw cause;
      }
    });
  let View = start();
  function Screen() {
    return <View />;
  }
  return <Screen />;
}

/** A chunk that cannot be fetched (the network dropped in that moment) leaves its slot empty instead of an error screen. */
export const optional = (load: () => Promise<{ default: ComponentType }>) => lazy(() => load().catch((): { default: ComponentType } => ({ default: () => null })));

/** The message itself is a chunk too: if not even that one can be fetched the main area stays empty, with the navigation still there. */
const ScreenError = optional(() => import("../routes/RouteError").then((m) => ({ default: m.RouteError })));

interface BoundaryProps {
  /** Identifies the visit (the history entry): moving to another one tries again. */
  readonly visit: string;
  readonly children: ReactNode;
}

interface BoundaryState {
  readonly visit: string;
  readonly failed: boolean;
}

/** A screen that fails to open or to draw is said in words inside the shell, and only until the person goes somewhere else. */
export class ScreenBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { visit: this.props.visit, failed: false };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): BoundaryState | null {
    return props.visit === state.visit ? null : { visit: props.visit, failed: false };
  }

  override componentDidCatch(): void {
    for (const forget of failedDownloads) forget();
    failedDownloads.clear();
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <Suspense fallback={null}>
        <ScreenError />
      </Suspense>
    );
  }
}
