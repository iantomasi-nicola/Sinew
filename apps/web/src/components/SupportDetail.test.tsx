import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { SupportDetail } from "./SupportDetail";

describe("SupportDetail", () => {
  it.each([
    ["it", "Dettaglio per l'assistenza"],
    ["en", "Detail for support"],
  ] as const)("keeps the technical detail folded and in the chosen language (%s)", async (locale, title) => {
    render(
      <LocaleProvider initial={locale}>
        <SupportDetail detail="unknown-target: abc" />
      </LocaleProvider>,
    );
    const details = screen.getByText(title).closest("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    await userEvent.click(screen.getByText(title));
    expect(details?.open).toBe(true);
    expect(screen.getByText("unknown-target: abc")).toBeTruthy();
  });
});
