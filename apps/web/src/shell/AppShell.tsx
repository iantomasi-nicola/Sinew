import { startTransition, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RetryProvider } from "@sinew/ui/retry";
import { Link, matchRoutes, Outlet, useLocation, useNavigate, type RouteObject } from "react-router";
import { useT } from "../i18n/LocaleProvider";
import { Mark } from "../brand/Mark";
import { Icon } from "../icons/Icon";
import styles from "./AppShell.module.css";
import { currentPage, DESTINATIONS, destinationOf, MORE, type Destination } from "./destinations";
import { AFTER_FIRST_SCREEN_MS } from "../startup-delay";
import { useNavWidth } from "./nav-width";
import { optional, ScreenBoundary } from "./screen";

/** The «data safe» indicator and the update button load right after the first paint, in the space the bar keeps for them. */
const SyncIndicator = optional(() => import("./SyncIndicator").then((m) => ({ default: m.SyncIndicator })));
const UpdateControl = optional(() => import("../pwa/UpdateControl"));
/** Appears on every screen, above it, only while the device is out of space (a write was refused). */
const StorageNotice = optional(() => import("./StorageNotice"));

/** True once the page has loaded and the first screen has had its time: what the first screen does not need starts then, not before. */
function useAfterFirstScreen(): boolean {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = (): void => {
      timer = setTimeout(() => setAfter(true), AFTER_FIRST_SCREEN_MS);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("load", start);
    };
  }, []);
  return after;
}

function DestinationLink({ destination, current }: { readonly destination: Destination; readonly current: boolean }) {
  const t = useT();
  return (
    <Link to={destination.to} className={styles["destination"] ?? ""} aria-current={current ? "page" : undefined} title={t(destination.label)}>
      <span className={styles["indicator"]}>
        <Icon name={destination.icon} />
      </span>
      <span className={styles["label"]}>{t(destination.label)}</span>
    </Link>
  );
}

/** What a route says about its screen (`handle` in the route table). */
interface ScreenTraits {
  /** A column of forms or lists: the content keeps a reading width on a desktop. */
  readonly measure?: "reading";
  /** Used with a busy hand: on a phone the navigation steps aside. */
  readonly focus?: boolean;
}

/** The main area: the tabs of the open destination above the screen, or above nothing (marked busy) while the first screen is still downloading. */
function Main({ children, reading, busy = false }: { readonly children?: ReactNode; readonly reading: boolean; readonly busy?: boolean }) {
  const t = useT();
  const { pathname } = useLocation();
  const active = destinationOf(pathname);
  const tabs = active !== null && active.tabs ? active.pages : [];
  const shown = currentPage(pathname, active?.pages ?? []);
  const tabsRef = useRef<HTMLElement>(null);

  /** The tabs scroll sideways on a phone: the open page is brought into view, so it is never the one cut off at the edge. */
  useEffect(() => {
    tabsRef.current?.querySelector("[aria-current=page]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [pathname]);

  return (
    <main id="main" className={styles["main"]} tabIndex={-1} aria-busy={busy ? true : undefined}>
      <div className={styles["content"]} data-measure={reading ? "reading" : "wide"}>
        <Suspense fallback={null}>
          <StorageNotice />
        </Suspense>
        {tabs.length > 1 && (
          <nav ref={tabsRef} className={styles["tabs"]} aria-label={t("nav.pages")}>
            {tabs.map((page) => (
              <Link key={page.to} to={page.to} className={styles["tab"] ?? ""} aria-current={page === shown ? "page" : undefined}>
                {t(page.label)}
              </Link>
            ))}
          </nav>
        )}
        {children}
      </div>
    </main>
  );
}

/** The shell around the screen the route is showing: the bar and the navigation paint at once, whatever the screen is still waiting for. */
export function AppShell({ screens }: { readonly screens: RouteObject[] }) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname, key } = useLocation();
  const active = destinationOf(pathname);
  const shown = currentPage(pathname, active?.pages ?? []);
  const inMore = active?.id === "more";
  const { width, toggle } = useNavWidth();
  const afterFirstScreen = useAfterFirstScreen();
  const navRef = useRef<HTMLElement>(null);
  /** When the capsule scrolls on its own (large text on a narrow phone) the open destination is brought into view, as the tabs do. */
  useEffect(() => {
    navRef.current?.querySelector("a[aria-current=page]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [pathname]);
  const traits = useMemo(() => matchRoutes(screens, pathname)?.at(-1)?.route.handle as ScreenTraits | undefined, [screens, pathname]);
  const reading = traits?.measure === "reading";
  /*
    The first screen arrives as a transition, like every later one: the busy main area stays until its code is here, then gives way at
    once. A Suspense fallback would do the same but React holds back what follows one for up to 300 ms.
  */
  const [opened, setOpened] = useState(false);
  /** «Retry» on a failed read: the screen mounts again (a new key) and asks its data again. */
  const [tries, setTries] = useState(0);
  const retry = useMemo(() => ({ label: t("state.retry"), onRetry: () => setTries((n) => n + 1) }), [t]);
  useEffect(() => startTransition(() => setOpened(true)), []);

  /** Ctrl/Cmd+K opens the search-and-go screen from anywhere. */
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && pathname !== "/go") {
        event.preventDefault();
        void navigate("/go");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, pathname]);

  return (
    <div className={styles["shell"]} data-nav={width} data-focus={traits?.focus === true ? "true" : undefined}>
      <a className={styles["skip"]} href="#main">
        {t("skip")}
      </a>
      <header className={styles["top"]}>
        <Link to="/" className={styles["brand"] ?? ""}>
          <Mark />
          <span className={styles["brandWord"]}>Sinew</span>
        </Link>
        <div className={styles["tools"]}>
          <Suspense fallback={<span className={styles["pillRoom"]} aria-hidden="true" />}>
            <SyncIndicator />
          </Suspense>
          {/* The update button starts the service worker: it waits for the first screen, in the room it will take. */}
          <Suspense fallback={<span className={styles["buttonRoom"]} aria-hidden="true" />}>
            {afterFirstScreen ? <UpdateControl /> : <span className={styles["buttonRoom"]} aria-hidden="true" />}
          </Suspense>
          <Link to={MORE.to} className={styles["search"] ?? ""} aria-label={t(MORE.label)} title={t(MORE.label)} aria-current={inMore ? "page" : undefined}>
            <Icon name="more" />
          </Link>
          <Link to="/go" className={styles["search"] ?? ""} aria-label={`${t("nav.search")}, Ctrl K`} title={`${t("nav.search")} (Ctrl K)`}>
            <Icon name="search" />
            <kbd className={styles["kbd"]} aria-hidden="true">
              Ctrl K
            </kbd>
          </Link>
        </div>
      </header>
      <nav ref={navRef} className={styles["nav"]} aria-label={t("nav.label")}>
        <div className={styles["navHead"]}>
          <span className={styles["navBrand"]} aria-hidden="true">
            <Mark />
            <span className={styles["wordmark"]}>Sinew</span>
          </span>
          {/* Tablets and desktops only: icons alone, or icons with their labels. The choice is kept on the device. */}
          <button type="button" className={styles["collapse"]} aria-label={t("nav.menu")} title={t("nav.menu")} aria-expanded={width === "expanded"} aria-controls="nav-destinations" onClick={toggle}>
            <Icon name="panel" />
          </button>
        </div>
        <ul id="nav-destinations" className={styles["list"]}>
          {DESTINATIONS.map((destination) => {
            const current = active?.id === destination.id;
            return (
              <li key={destination.id} className={styles["entry"]}>
                <DestinationLink destination={destination} current={current} />
                {current && destination.pages.length > 1 && (
                  <ul className={styles["pages"]}>
                    {destination.pages.map((page) => (
                      <li key={page.to}>
                        <Link to={page.to} className={styles["page"] ?? ""} aria-current={page === shown ? "page" : undefined}>
                          {t(page.label)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      <Suspense fallback={<Main busy reading={reading} />}>
        {opened ? (
          <Main reading={reading}>
            <ScreenBoundary visit={key}>
              <RetryProvider value={retry}>
                <Outlet key={tries} />
              </RetryProvider>
            </ScreenBoundary>
          </Main>
        ) : (
          <Main busy reading={reading} />
        )}
      </Suspense>
    </div>
  );
}
