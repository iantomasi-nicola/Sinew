import { afterEach, describe, expect, it, vi } from "vitest";
import { listAsText, shareText } from "./share";

afterEach(() => vi.unstubAllGlobals());

describe("listAsText", () => {
  it("writes a title, then each group with one dashed line per item, leaving out empty groups", () => {
    expect(
      listAsText("Spesa", [
        { heading: "Dispensa", lines: ["Pasta: 1 confezione (500 g)", "Sugo: 1 confezione (400 g)"] },
        { heading: "Frutta", lines: [] },
        { heading: "Extra", lines: ["Spugne"] },
      ]),
    ).toBe("Spesa\n\nDispensa\n- Pasta: 1 confezione (500 g)\n- Sugo: 1 confezione (400 g)\n\nExtra\n- Spugne");
  });
});

describe("shareText", () => {
  it("uses the share sheet when there is one", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { share });
    expect(await shareText("T", "body")).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "T", text: "body" });
  });
  it("copies to the clipboard otherwise", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await shareText("T", "body")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("body");
  });
  it("treats closing the share sheet as nothing happened, and a real failure as failed", async () => {
    vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue(new DOMException("closed", "AbortError")) });
    expect(await shareText("T", "b")).toBe("cancelled");
    vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue(new Error("no")) });
    expect(await shareText("T", "b")).toBe("failed");
    vi.stubGlobal("navigator", {});
    expect(await shareText("T", "b")).toBe("failed");
  });
});
