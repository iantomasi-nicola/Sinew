import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { violations } from "../../test-support/axe";
import { BarChart, type BarChartProps } from "./BarChart";
import { LineChart, type LineChartProps } from "./LineChart";
import { Ring, type RingProps } from "./Ring";
import { Sparkline, type SparklineProps } from "./Sparkline";
import { ZoneBar, type ZoneBarProps } from "./ZoneBar";

const TEXT = { loadingLabel: "Caricamento", emptyLabel: "Nessun dato" };
const INSPECT = { tableLabel: "Dati in tabella", hintLabel: "Tocca o usa le frecce" };
const MISSING = "n/d";

/** The drawing of a chart, as the one image that assistive technology announces. */
function image(container: HTMLElement): SVGElement {
  const svg = container.querySelector("svg[role='img']");
  if (svg === null) throw new Error("no chart drawing");
  return svg as SVGElement;
}

function tableRows(container: HTMLElement): string[][] {
  return [...container.querySelectorAll("table tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent ?? ""));
}

const lineProps = (over: Partial<LineChartProps> = {}): LineChartProps => ({
  label: "Peso, ultimi giorni: da 72,4 a 71,8 kg",
  xHeader: "Data",
  missingLabel: MISSING,
  series: [{ id: "w", label: "Peso", points: [{ x: "2026-10-20", y: 72.4 }, { x: "2026-10-21", y: 72.1 }, { x: "2026-10-22", y: null }, { x: "2026-10-23", y: 71.9 }, { x: "2026-10-24", y: 71.8 }] }],
  ...TEXT,
  ...INSPECT,
  ...over,
});

describe("LineChart", () => {
  it("is one labelled image and has the same data as a table", () => {
    const { container } = render(<LineChart {...lineProps()} />);
    expect(image(container).getAttribute("aria-label")).toBe("Peso, ultimi giorni: da 72,4 a 71,8 kg");
    expect(container.querySelector("table caption")?.textContent).toBe("Peso, ultimi giorni: da 72,4 a 71,8 kg");
    expect([...container.querySelectorAll("table thead th")].map((th) => th.textContent)).toEqual(["Data", "Peso"]);
    expect(tableRows(container)).toEqual([
      ["2026-10-20", "72.4"],
      ["2026-10-21", "72.1"],
      ["2026-10-22", MISSING],
      ["2026-10-23", "71.9"],
      ["2026-10-24", "71.8"],
    ]);
  });

  it("joins the measured points of a series that asks to connect gaps, still never drawing a zero", () => {
    const base = lineProps();
    const [only] = base.series;
    if (only === undefined) throw new Error("fixture has no series");
    const { container } = render(<LineChart {...base} series={[{ ...only, connectGaps: true }]} />);
    expect(image(container).querySelectorAll("path")).toHaveLength(1);
    const ys = [...(container.querySelector("path")?.getAttribute("d") ?? "").matchAll(/[ML][\d.-]+ ([\d.-]+)/g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(4);
    expect(Math.max(...ys)).toBeLessThan(172);
    // The table still says that nothing was measured on the 22nd.
    expect(tableRows(container)[2]).toEqual(["2026-10-22", MISSING]);
  });

  it("breaks the line at a missing value instead of dropping to zero", () => {
    const { container } = render(<LineChart {...lineProps()} />);
    expect(image(container).querySelectorAll("path")).toHaveLength(2);
    const ys = [...image(container).querySelectorAll("path")].flatMap((p) => [...(p.getAttribute("d") ?? "").matchAll(/[ML][\d.-]+ ([\d.-]+)/g)].map((m) => Number(m[1])));
    // 4 measured points were drawn, and none sits on the 0 line at the bottom of the plot.
    expect(ys).toHaveLength(4);
    expect(Math.max(...ys)).toBeLessThan(172);
  });

  it("draws a single point as a marker, with no line", () => {
    const { container } = render(<LineChart {...lineProps({ series: [{ id: "w", label: "Peso", points: [{ x: "2026-10-20", y: 72.4 }] }] })} />);
    expect(image(container).querySelectorAll("path")).toHaveLength(0);
    expect(container.querySelectorAll("circle")).toHaveLength(1);
  });

  it("marks an isolated point between two gaps", () => {
    const points = [{ x: "2026-10-20", y: 1 }, { x: "2026-10-21", y: null }, { x: "2026-10-22", y: 2 }, { x: "2026-10-23", y: null }, { x: "2026-10-24", y: 3 }, { x: "2026-10-25", y: 4 }];
    const { container } = render(<LineChart {...lineProps({ series: [{ id: "w", label: "Peso", points }] })} />);
    expect(image(container).querySelectorAll("path")).toHaveLength(1);
  });

  it("tells several series apart by dash and marker, not only by colour", () => {
    const series = [0, 1, 2, 3].map((n) => ({ id: `s${n}`, label: `Serie ${n}`, points: [{ x: "2026-10-20", y: n }, { x: "2026-10-21", y: n + 1 }] }));
    const { container } = render(<LineChart {...lineProps({ series })} />);
    const dashes = [...container.querySelectorAll("figure > svg path")].map((p) => p.getAttribute("stroke-dasharray"));
    expect(new Set(dashes).size).toBe(4);
    const legend = container.querySelector("ul");
    expect(legend?.getAttribute("aria-hidden")).toBe("true");
    expect(legend?.querySelectorAll("li")).toHaveLength(4);
    const shapes = [...legend!.querySelectorAll("li")].map((li) => li.querySelector("circle, rect, polygon")?.tagName + String(li.querySelector("polygon")?.getAttribute("points")?.split(" ").length));
    expect(new Set(shapes).size).toBe(4);
    expect([...container.querySelectorAll("table thead th")]).toHaveLength(5);
  });

  it("has no legend for a single series and ignores series beyond four", () => {
    const one = render(<LineChart {...lineProps()} />);
    expect(one.container.querySelector("ul")).toBeNull();
    one.unmount();
    const six = [0, 1, 2, 3, 4, 5].map((n) => ({ id: `s${n}`, label: `Serie ${n}`, points: [{ x: "2026-10-20", y: n }] }));
    const { container } = render(<LineChart {...lineProps({ series: six })} />);
    expect(container.querySelectorAll("table thead th")).toHaveLength(5);
  });

  it("shows the empty state when there is nothing to draw", () => {
    for (const series of [[], [{ id: "w", label: "Peso", points: [] }], [{ id: "w", label: "Peso", points: [{ x: "2026-10-20", y: null }] }]]) {
      const { container, unmount } = render(<LineChart {...lineProps({ series })} />);
      expect(screen.getByText("Nessun dato")).toBeTruthy();
      expect(container.querySelector("svg")).toBeNull();
      unmount();
    }
  });

  it("drops points whose date is not a real date", () => {
    const points = [{ x: "2026-10-20", y: 1 }, { x: "2026-02-30", y: 9 }, { x: "ieri", y: 8 }, { x: "2026-10-21", y: 2 }];
    const { container } = render(<LineChart {...lineProps({ series: [{ id: "w", label: "Peso", points }] })} />);
    expect(tableRows(container)).toEqual([["2026-10-20", "1"], ["2026-10-21", "2"]]);
  });

  it("uses the caller's formatters for dates and values", () => {
    const { container } = render(<LineChart {...lineProps({ formatX: (iso) => iso.slice(8), formatY: (v) => `${String(v).replace(".", ",")} kg` })} />);
    expect(tableRows(container)[0]).toEqual(["20", "72,4 kg"]);
  });

  it("shows a loading state without a drawing", () => {
    const { container } = render(<LineChart {...lineProps({ status: "loading" })} />);
    expect(screen.getByRole("status").textContent).toBe("Caricamento");
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
  });

  it("renders identically every time", () => {
    const stable = (html: string): string => html.replaceAll(/_r_\w+_/g, "id");
    const a = stable(render(<LineChart {...lineProps()} />).container.innerHTML);
    const b = stable(render(<LineChart {...lineProps()} />).container.innerHTML);
    expect(a).toBe(b);
  });
});

const barProps = (over: Partial<BarChartProps> = {}): BarChartProps => ({
  label: "Calorie della settimana: sopra l'obiettivo 2 giorni",
  headers: { category: "Giorno", value: "kcal" },
  missingLabel: MISSING,
  bars: [{ label: "Lun", value: 2400 }, { label: "Mar", value: null }, { label: "Mer", value: 0 }, { label: "Gio", value: 2800 }],
  ...TEXT,
  ...INSPECT,
  ...over,
});

describe("BarChart", () => {
  it("is one labelled image with a table of the same values", () => {
    const { container } = render(<BarChart {...barProps()} />);
    expect(image(container).getAttribute("aria-label")).toBe("Calorie della settimana: sopra l'obiettivo 2 giorni");
    expect(tableRows(container)).toEqual([["Lun", "2400"], ["Mar", MISSING], ["Mer", "0"], ["Gio", "2800"]]);
  });

  it("draws no bar for a missing value but a thin stub for a real 0", () => {
    const { container } = render(<BarChart {...barProps()} />);
    const rects = [...container.querySelectorAll("rect")];
    expect(rects).toHaveLength(3);
    const heights = rects.map((r) => Number(r.getAttribute("height")));
    expect(Math.min(...heights)).toBeGreaterThan(0);
    expect(Math.min(...heights)).toBeLessThan(5);
    expect(container.textContent).toContain("–");
  });

  it("draws negative values below the zero line", () => {
    const { container } = render(<BarChart {...barProps({ bars: [{ label: "a", value: 5 }, { label: "b", value: -5 }] })} />);
    const [up, down] = [...container.querySelectorAll("rect")];
    expect(Number(down?.getAttribute("y"))).toBeGreaterThan(Number(up?.getAttribute("y")));
  });

  it("labels at most eight categories on a crowded axis but keeps all in the table", () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({ label: `g${i + 1}`, value: i }));
    const { container } = render(<BarChart {...barProps({ bars })} />);
    const labels = [...container.querySelectorAll("svg text")].filter((t) => /^g\d+$/.test(t.textContent ?? ""));
    expect(labels.length).toBeLessThanOrEqual(8);
    expect(tableRows(container)).toHaveLength(30);
  });

  it("shows empty and loading states", () => {
    const empty = render(<BarChart {...barProps({ bars: [] })} />);
    expect(screen.getByText("Nessun dato")).toBeTruthy();
    empty.unmount();
    const allMissing = render(<BarChart {...barProps({ bars: [{ label: "Lun", value: null }] })} />);
    expect(screen.getByText("Nessun dato")).toBeTruthy();
    allMissing.unmount();
    render(<BarChart {...barProps({ status: "loading" })} />);
    expect(screen.getByRole("status").textContent).toBe("Caricamento");
  });
});

const sparkProps = (over: Partial<SparklineProps> = {}): SparklineProps => ({
  label: "Frequenza a riposo: stabile intorno a 52",
  headers: { point: "Giorno", value: "bpm" },
  missingLabel: MISSING,
  points: [{ label: "L", value: 52 }, { label: "M", value: 53 }, { label: "M", value: null }, { label: "G", value: 51 }, { label: "V", value: 52 }],
  ...TEXT,
  ...INSPECT,
  ...over,
});

describe("Sparkline", () => {
  it("is one labelled image with its data table and breaks at a gap", () => {
    const { container } = render(<Sparkline {...sparkProps()} />);
    expect(image(container).getAttribute("aria-label")).toBe("Frequenza a riposo: stabile intorno a 52");
    expect(tableRows(container)[2]).toEqual(["M", MISSING]);
    expect(container.querySelectorAll("svg path")).toHaveLength(2);
    expect(container.querySelectorAll("svg circle")).toHaveLength(1);
  });

  it("draws a single point as a dot and a flat series as a level line", () => {
    const one = render(<Sparkline {...sparkProps({ points: [{ label: "L", value: 52 }] })} />);
    expect(one.container.querySelectorAll("svg path")).toHaveLength(0);
    expect(one.container.querySelectorAll("svg circle")).toHaveLength(1);
    one.unmount();
    const flat = render(<Sparkline {...sparkProps({ points: [{ label: "L", value: 50 }, { label: "M", value: 50 }] })} />);
    expect(flat.container.querySelector("path")?.getAttribute("d")).not.toContain("NaN");
  });

  it("can show the raw readings as quiet dots behind the line, one more column in the table, on a scale that holds both", () => {
    const raw = [{ label: "L", value: 50 }, { label: "M", value: 54 }, { label: "M", value: null }, { label: "G", value: 51 }, { label: "V", value: 55 }];
    const { container } = render(<Sparkline {...sparkProps({ scatter: { points: raw, header: "grezzo" }, wide: true })} />);
    // the line keeps its own latest marker; the raw readings are four small dots of another class
    expect(container.querySelectorAll("svg circle")).toHaveLength(1 + 4);
    expect(tableRows(container)[0]).toEqual(["L", "52", "50"]);
    expect(tableRows(container)[2]).toEqual(["M", MISSING, MISSING]);
    expect(container.querySelector("figure")?.className).toMatch(/wide/);
    // every drawn coordinate is finite and inside the box (the raw 55 is above the line's own 53)
    for (const c of container.querySelectorAll("svg circle")) {
      expect(Number(c.getAttribute("cy"))).toBeGreaterThanOrEqual(0);
      expect(Number(c.getAttribute("cy"))).toBeLessThanOrEqual(48);
    }
  });

  it("shows empty and loading states", () => {
    const empty = render(<Sparkline {...sparkProps({ points: [{ label: "L", value: null }] })} />);
    expect(screen.getByText("Nessun dato")).toBeTruthy();
    expect(empty.container.querySelector("svg")).toBeNull();
    empty.unmount();
    render(<Sparkline {...sparkProps({ status: "loading" })} />);
    expect(screen.getByRole("status").textContent).toBe("Caricamento");
  });
});

const ringProps = (over: Partial<RingProps> = {}): RingProps => ({
  value: 96,
  goal: 140,
  label: "Proteine: 96 su 140 g",
  valueText: "69%",
  caption: "proteine",
  headers: { metric: "Voce", value: "Valore" },
  rows: [{ label: "Obiettivo", value: "140 g" }, { label: "Raggiunto", value: "96 g" }],
  loadingLabel: "Caricamento",
  ...over,
});

describe("Ring", () => {
  it("is one labelled image, writes the figure once and has a table", () => {
    const { container } = render(<Ring {...ringProps()} />);
    expect(image(container).getAttribute("aria-label")).toBe("Proteine: 96 su 140 g");
    expect(screen.getAllByText("69%")).toHaveLength(1);
    expect(screen.getByText("69%").closest("[aria-hidden='true']")).not.toBeNull();
    expect(tableRows(container)).toEqual([["Obiettivo", "140 g"], ["Raggiunto", "96 g"]]);
  });

  it("fills the arc in proportion to the goal", () => {
    const { container } = render(<Ring {...ringProps({ value: 70, goal: 140 })} />);
    expect(container.querySelector("circle[stroke-dasharray]")?.getAttribute("stroke-dasharray")).toBe("50 50");
  });

  it("shows a patterned ring, not only another colour, once the goal is passed", () => {
    const { container } = render(<Ring {...ringProps({ value: 200 })} />);
    expect(container.querySelector("circle[stroke-dasharray]")?.getAttribute("stroke-dasharray")).toBe("6 3");
  });

  it("draws no arc for a missing value, for 0 or for a goal that is not above zero", () => {
    for (const props of [{ value: null }, { value: 0 }, { goal: 0 }, { value: Number.NaN }]) {
      const { container, unmount } = render(<Ring {...ringProps(props)} />);
      expect(container.querySelector("circle[stroke-dasharray]")).toBeNull();
      expect(container.querySelectorAll("circle")).toHaveLength(1);
      unmount();
    }
  });

  it("shows a loading state", () => {
    const { container } = render(<Ring {...ringProps({ status: "loading" })} />);
    expect(screen.getByRole("status").textContent).toBe("Caricamento");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("takes its size from a custom property, not an inline size", () => {
    const { container } = render(<Ring {...ringProps({ size: "6rem" })} />);
    expect((container.querySelector("div") as HTMLElement).style.getPropertyValue("--ring-size")).toBe("6rem");
  });
});

const zoneProps = (over: Partial<ZoneBarProps> = {}): ZoneBarProps => ({
  label: "Tempo nelle zone: soprattutto zona 2",
  headers: { zone: "Zona", value: "Tempo" },
  zones: [
    { id: "z1", label: "Z1", value: 600, valueText: "10 min" },
    { id: "z2", label: "Z2", value: 1800, valueText: "30 min" },
    { id: "z3", label: "Z3", value: 0, valueText: "0 min" },
    { id: "z4", label: "Z4", value: null, valueText: MISSING },
    { id: "z5", label: "Z5", value: 1200, valueText: "20 min" },
  ],
  ...TEXT,
  ...INSPECT,
  ...over,
});

describe("ZoneBar", () => {
  it("is one labelled image whose segments are proportional and fill the bar", () => {
    const { container } = render(<ZoneBar {...zoneProps()} />);
    expect(image(container).getAttribute("aria-label")).toBe("Tempo nelle zone: soprattutto zona 2");
    const widths = [...container.querySelectorAll("g rect")].map((r) => Number(r.getAttribute("width")));
    expect(widths).toHaveLength(3);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(360, 1);
    expect(widths[1]! / widths[0]!).toBeCloseTo(3, 1);
  });

  it("separates zones by texture as well as colour", () => {
    const { container } = render(<ZoneBar {...zoneProps()} />);
    const patterns = [...container.querySelectorAll("pattern")];
    expect(patterns).toHaveLength(5);
    const textures = patterns.map((p) => p.innerHTML);
    expect(new Set(textures).size).toBe(5);
    const fills = [...container.querySelectorAll("g rect")].map((r) => r.getAttribute("fill"));
    for (const fill of fills) expect(container.querySelector(`pattern[id='${fill?.slice(5, -1)}']`)).not.toBeNull();
  });

  it("writes each amount in the legend and the table, and hides the legend from screen readers", () => {
    const { container } = render(<ZoneBar {...zoneProps()} />);
    const legend = container.querySelector("ul");
    expect(legend?.getAttribute("aria-hidden")).toBe("true");
    expect(legend?.textContent).toContain("30 min");
    expect(tableRows(container)).toEqual([["Z1", "10 min"], ["Z2", "30 min"], ["Z3", "0 min"], ["Z4", MISSING], ["Z5", "20 min"]]);
  });

  it("shows the empty state when no zone has time, and a loading state", () => {
    const empty = render(<ZoneBar {...zoneProps({ zones: [{ id: "z1", label: "Z1", value: 0, valueText: "0 min" }] })} />);
    expect(screen.getByText("Nessun dato")).toBeTruthy();
    empty.unmount();
    const none = render(<ZoneBar {...zoneProps({ zones: [] })} />);
    expect(screen.getByText("Nessun dato")).toBeTruthy();
    none.unmount();
    render(<ZoneBar {...zoneProps({ status: "loading" })} />);
    expect(screen.getByRole("status").textContent).toBe("Caricamento");
  });

  it("keeps ids unique when two bars share a page", () => {
    const { container } = render(
      <>
        <ZoneBar {...zoneProps()} />
        <ZoneBar {...zoneProps()} />
      </>,
    );
    const ids = [...container.querySelectorAll("[id]")].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("accessibility (axe)", () => {
  it("every chart in every state has no structural violations", async () => {
    const { container } = render(
      <main>
        <h1>Charts</h1>
        <LineChart {...lineProps()} />
        <LineChart {...lineProps({ series: [], status: "ready" })} />
        <LineChart {...lineProps({ status: "loading" })} />
        <BarChart {...barProps()} />
        <BarChart {...barProps({ bars: [] })} />
        <Sparkline {...sparkProps()} />
        <Sparkline {...sparkProps({ status: "loading" })} />
        <Ring {...ringProps()} />
        <Ring {...ringProps({ value: null })} />
        <Ring {...ringProps({ status: "loading" })} />
        <ZoneBar {...zoneProps()} />
        <ZoneBar {...zoneProps({ zones: [] })} />
      </main>,
    );
    expect(await violations(container)).toEqual([]);
  });
});

describe("reading one value (touch, mouse, keyboard)", () => {
  const readout = (container: HTMLElement): string => container.querySelector("p[aria-live='polite']")?.textContent ?? "";

  it("says how to read a value until one is chosen, and describes the drawing with that line", () => {
    const { container } = render(<LineChart {...lineProps()} />);
    expect(readout(container)).toBe("Tocca o usa le frecce");
    const svg = image(container);
    expect(svg.getAttribute("tabindex")).toBe("0");
    expect(svg.getAttribute("aria-describedby")).toBe(container.querySelector("p[aria-live='polite']")?.id);
  });

  it("reads a line chart with the arrows from the latest value, says «missing» for a gap and clears with Escape", () => {
    const { container } = render(<LineChart {...lineProps({ formatX: (iso) => `g${iso.slice(8)}` })} />);
    const svg = image(container);
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    expect(readout(container)).toBe("g24 · 71.8");
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    expect(readout(container)).toBe(`g22 · ${MISSING}`);
    fireEvent.keyDown(svg, { key: "Home" });
    expect(readout(container)).toBe("g20 · 72.4");
    fireEvent.keyDown(svg, { key: "Escape" });
    expect(readout(container)).toBe("Tocca o usa le frecce");
  });

  it("names each series when there are several", () => {
    const two = [
      { id: "a", label: "Ora", points: [{ x: "2026-10-20", y: 1 }, { x: "2026-10-21", y: 2 }] },
      { id: "b", label: "Prima", points: [{ x: "2026-10-20", y: 5 }, { x: "2026-10-21", y: null }] },
    ];
    const { container } = render(<LineChart {...lineProps({ series: two })} />);
    fireEvent.keyDown(image(container), { key: "End" });
    expect(readout(container)).toBe(`2026-10-21 · Ora: 2 · Prima: ${MISSING}`);
  });

  it("reads the point under a tap, from its place on the drawing", () => {
    const { container } = render(<LineChart {...lineProps()} />);
    const svg = image(container);
    svg.getBoundingClientRect = () => ({ left: 0, width: 360, top: 0, height: 200, right: 360, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(svg, { clientX: 340, pointerType: "touch" });
    expect(readout(container)).toBe("2026-10-24 · 71.8");
    fireEvent.pointerMove(svg, { clientX: 50, pointerType: "touch", buttons: 0 });
    expect(readout(container)).toBe("2026-10-24 · 71.8");
    fireEvent.pointerMove(svg, { clientX: 50, pointerType: "mouse" });
    expect(readout(container)).toBe("2026-10-20 · 72.4");
  });

  it("reads a bar chart, a missing bar and a real zero apart", () => {
    const { container } = render(<BarChart {...barProps()} />);
    const svg = image(container);
    fireEvent.keyDown(svg, { key: "Home" });
    expect(readout(container)).toBe("Lun · kcal: 2400");
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    expect(readout(container)).toBe(`Mar · kcal: ${MISSING}`);
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    expect(readout(container)).toBe("Mer · kcal: 0");
  });

  it("keeps the table in a closed section for everyone", async () => {
    const { container } = render(<BarChart {...barProps()} />);
    expect(container.querySelector("details summary")?.textContent).toContain("Dati in tabella");
    expect((await violations(container)).length).toBe(0);
  });
});

describe("BarChart reference line", () => {
  it("draws the goal as a line and lists it in the table", () => {
    const { container } = render(
      <BarChart {...TEXT} tableLabel="Table" hintLabel="Hint" label="Energy" headers={{ category: "Day", value: "kcal" }} missingLabel="–" bars={[{ label: "Mon", value: 1800 }, { label: "Tue", value: null }]} reference={{ value: 2000, label: "Goal" }} />,
    );
    expect(container.querySelector("line[class*='reference']")).not.toBeNull();
    expect(container.textContent).toContain("Goal");
    expect(container.textContent).toContain("2000");
  });
});
