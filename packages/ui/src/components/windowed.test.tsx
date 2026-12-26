import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ListItem, WINDOW_STEP, WindowedList } from "../index";

const rows = Array.from({ length: 5000 }, (_, i) => ({ id: `r${String(i)}`, name: `Riga ${String(i)}` }));

function Harness({ items, resetKey = "" }: { readonly items: typeof rows; readonly resetKey?: string }) {
  return (
    <WindowedList items={items} itemKey={(r) => r.id} resetKey={resetKey} moreLabel={(n) => `Mostra altre (${String(n)})`}>
      {(r) => <ListItem title={r.name} />}
    </WindowedList>
  );
}

describe("WindowedList", () => {
  it("draws only the first rows of 5000 and calls the row renderer for those only", () => {
    let drawn = 0;
    render(
      <WindowedList items={rows} itemKey={(r) => r.id} moreLabel={(n) => `Mostra altre (${String(n)})`}>
        {(r) => {
          drawn++;
          return <ListItem title={r.name} />;
        }}
      </WindowedList>,
    );
    expect(drawn).toBe(WINDOW_STEP);
    expect(screen.getAllByRole("listitem")).toHaveLength(WINDOW_STEP + 1); // the rows and the «show more» entry
    expect(screen.getByRole("button", { name: `Mostra altre (${String(5000 - WINDOW_STEP)})` })).toBeTruthy();
  });

  it("adds the next rows on the button and goes back to the top when the key changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness items={rows} />);
    await user.click(screen.getByRole("button", { name: /Mostra altre/ }));
    expect(screen.getAllByRole("listitem")).toHaveLength(WINDOW_STEP * 2 + 1);
    rerender(<Harness items={rows.slice(0, 200)} resetKey="q" />);
    expect(screen.getAllByRole("listitem")).toHaveLength(WINDOW_STEP + 1);
  });

  it("shows a short list whole and without the button", () => {
    render(<Harness items={rows.slice(0, 10)} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
