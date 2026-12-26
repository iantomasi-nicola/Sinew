import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { List, ListItem } from "../index";

describe("ListItem detail", () => {
  it("draws no detail box when every child is empty (several conditional children that are all undefined)", () => {
    const none = undefined;
    const { container } = render(
      <List label="Prova">
        <ListItem title="Uno">{none}{none}</ListItem>
        <ListItem title="Due">{false}{null}</ListItem>
      </List>,
    );
    expect(container.querySelectorAll('[class*="detail"]')).toHaveLength(0);
  });

  it("keeps the detail box when there is something to show", () => {
    const { container } = render(
      <List label="Prova">
        <ListItem title="Uno">{undefined}<span>nota</span></ListItem>
      </List>,
    );
    expect(container.querySelectorAll('[class*="detail"]')).toHaveLength(1);
  });
});
