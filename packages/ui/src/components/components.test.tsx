import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, Card, Chip, EmptyState, ErrorState, Field, ProvenanceBadge, Skeleton, Switch } from "../index";

/** Structural accessibility check. jsdom has no layout, so colour contrast is covered by the token tests. */
async function violations(container: HTMLElement): Promise<string[]> {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.help}`);
}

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
  it("shows the word and keeps the glyph out of the accessible name", () => {
    render(<ProvenanceBadge provenance="estimated" label="Stimato" />);
    const badge = screen.getByText("Stimato");
    expect(badge.getAttribute("data-provenance")).toBe("estimated");
    expect(badge.textContent).toBe("○Stimato");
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
