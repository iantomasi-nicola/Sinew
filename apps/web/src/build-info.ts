export interface BuildInfo {
  readonly version: string;
  readonly commit: string;
  /** Day of the build, `YYYY-MM-DD`. */
  readonly builtAt: string;
}

/** The build the user is running. Tests run unbundled, so they get a fixed stand-in. */
export const BUILD_INFO: BuildInfo = typeof __SINEW_BUILD__ === "undefined" ? { version: "0.0.0", commit: "test", builtAt: "1970-01-01" } : __SINEW_BUILD__;
