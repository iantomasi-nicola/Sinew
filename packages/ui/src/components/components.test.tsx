import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { violations } from "../test-support/axe";
import { Button, Card, Chip, EmptyState, ErrorState, Field, RetryProvider, NutriScoreBadge, ProvenanceBadge, Skeleton, Switch } from "../index";

describe("Button", () => {
  it("fires on click and on keyboard activation", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    screen.getByRole("button").focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("ignores clicks while busy but announces the state", async () => {
    const onClick = vi.fn();
    render(<Button busy onClick={onClick}>Save</Button>);
    const button = screen.getByRole("button");
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("does not fire when disabled", async () => {
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>Save</Button>);
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Switch", () => {
  function Harness() {
    const [on, setOn] = useState(false);
    return <Switch checked={on} onChange={setOn}>Reminders</Switch>;
  }

  it("exposes and toggles its state with mouse and keyboard", async () => {
    render(<Harness />);
    const sw = screen.getByRole("switch", { name: "Reminders" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await userEvent.keyboard(" ");
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });
});

describe("Field", () => {
  it("links label, hint and error to the input", async () => {
    render(<Field label="Weight (kg)" hint="Morning, fasting" error="Enter a number" />);
    const input = screen.getByLabelText("Weight (kg)");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = (input.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["Morning, fasting", "Enter a number"]);
    expect(screen.getByRole("alert").textContent).toBe("Enter a number");
  });

  it("is valid and has no description when it has no hint or error", () => {
    render(<Field label="Name" />);
    const input = screen.getByLabelText("Name");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("Field with an action", () => {
  it("puts the input and the action in one row of their own, apart from the label, with hint and error below the row", () => {
    render(<Field label="Barcode" hint="8 to 14 digits" error="Wrong digit" action={<Button variant="tonal">Scan</Button>} />);
    const input = screen.getByLabelText("Barcode");
    const action = screen.getByRole("button", { name: "Scan" });
    const row = input.parentElement as HTMLElement;
    expect(row.contains(action)).toBe(true);
    expect(row.contains(screen.getByText("Barcode", { selector: "label" }))).toBe(false);
    expect(row.contains(screen.getByText("8 to 14 digits"))).toBe(false);
    expect(row.contains(screen.getByRole("alert"))).toBe(false);
    // The pair is the second thing in the field, after the label and before the messages: the action is never level with the label.
    const children = [...(row.parentElement as HTMLElement).children];
    expect(children.map((c) => c.tagName)).toEqual(["LABEL", "DIV", "P", "P"]);
    expect(children.indexOf(row)).toBe(1);
  });

  it("keeps the input as the only labelled control, links hint and error to it, and calls the action", async () => {
    const onScan = vi.fn();
    render(<Field label="Barcode" hint="8 to 14 digits" error="Wrong digit" action={<Button onClick={onScan}>Scan</Button>} />);
    const input = screen.getByLabelText("Barcode");
    const described = (input.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(["8 to 14 digits", "Wrong digit"]);
    await userEvent.click(screen.getByRole("button", { name: "Scan" }));
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it("is reached with the keyboard right after the input, and a link works as the action too", async () => {
    render(<Field label="Search" action={<a href="/off">Search Open Food Facts</a>} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Search"));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Search Open Food Facts" }));
  });

  it("adds no wrapper when there is no action", () => {
    render(<Field label="Name" />);
    expect((screen.getByLabelText("Name").parentElement as HTMLElement).children).toHaveLength(2);
  });

  it("has no structural accessibility violations", async () => {
    const { container } = render(
      <main>
        <h1>Food</h1>
        <Field label="Barcode" hint="8 to 14 digits" error="Wrong digit" action={<Button variant="tonal">Scan</Button>} />
      </main>,
    );
    expect(await violations(container)).toEqual([]);
  });
});

describe("Chip", () => {
  it("reports the pressed state", async () => {
    const onToggle = vi.fn();
    render(<Chip selected={false} onToggle={onToggle}>Run</Chip>);
    const chip = screen.getByRole("button", { name: "Run" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(chip);
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});

describe("ProvenanceBadge", () => {
  it("shows the word and keeps the mark out of the accessible name", () => {
    render(<ProvenanceBadge provenance="estimated" label="Stimato" />);
    const badge = screen.getByText("Stimato");
    expect(badge.getAttribute("data-provenance")).toBe("estimated");
    expect(badge.textContent).toBe("Stimato");
    expect(badge.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("draws the three kinds as different shapes in SVG (never a font character): disc, half disc, ring", () => {
    const drawn = (provenance: "measured" | "derived" | "estimated"): string => {
      const { container, unmount } = render(<ProvenanceBadge provenance={provenance} label="x" />);
      const svg = container.querySelector("svg");
      const shape = `${String(svg?.querySelector("circle")?.getAttribute("fill"))}|${String(svg?.querySelectorAll("path").length)}`;
      unmount();
      return shape;
    };
    expect(drawn("measured")).toBe("currentColor|0");
    expect(drawn("derived")).toBe("none|1");
    expect(drawn("estimated")).toBe("none|0");
  });
});

describe("NutriScoreBadge", () => {
  it("writes the letter and names the score, with a mark only when dated", () => {
    const { rerender } = render(<NutriScoreBadge grade="b" label="Nutri-Score B" />);
    const badge = screen.getByRole("img", { name: "Nutri-Score B" });
    expect(badge.getAttribute("data-grade")).toBe("b");
    expect(badge.textContent).toBe("B");
    expect(badge.getAttribute("data-dated")).toBeNull();
    rerender(<NutriScoreBadge grade="b" label="Nutri-Score B" dated />);
    expect(screen.getByRole("img", { name: "Nutri-Score B" }).textContent).toBe("B*");
  });
});

describe("states", () => {
  it("announces errors and leaves empty states quiet", () => {
    render(
      <>
        <ErrorState title="Backup invalid">The file could not be read.</ErrorState>
        <EmptyState title="No meals yet" action={<Button>Add</Button>} />
      </>,
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toContain("Backup invalid");
    expect(screen.getByRole("button", { name: "Add" }).textContent).toBe("Add");
  });

  it("an error offers Retry when a screen can read again, and its own action wins", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(<ErrorState title="Cannot read">Data.</ErrorState>);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <RetryProvider value={{ label: "Retry", onRetry }}>
        <ErrorState title="Refused">Not a read.</ErrorState>
      </RetryProvider>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <RetryProvider value={{ label: "Retry", onRetry }}>
        <ErrorState retry title="Cannot read">Data.</ErrorState>
      </RetryProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(
      <RetryProvider value={{ label: "Retry", onRetry }}>
        <ErrorState retry title="Cannot read" action={<Button>Own</Button>} />
      </RetryProvider>,
    );
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.getByRole("button", { name: "Own" })).toBeTruthy();
  });

  it("hides skeletons from assistive technology", () => {
    const { container } = render(<Skeleton width="50%" />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("accessibility (axe)", () => {
  it("a screen using every component has no structural violations", async () => {
    const { container } = render(
      <main>
        <h1>Check-in</h1>
        <Card>
          <Field label="Weight (kg)" hint="Morning" />
          <Switch checked onChange={() => undefined}>Reminders</Switch>
          <Chip selected onToggle={() => undefined}>Run</Chip>
          <ProvenanceBadge provenance="measured" label="Misurato" />
          <Button>Save</Button>
          <Skeleton />
        </Card>
        <ErrorState title="Sync failed">Try again.</ErrorState>
        <EmptyState title="Nothing here" />
      </main>,
    );
    expect(await violations(container)).toEqual([]);
  });
});
