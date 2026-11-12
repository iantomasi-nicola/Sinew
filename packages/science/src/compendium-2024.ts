import { z } from "zod";

/*
  The MET values Sinew uses, transcribed from the 2024 Adult Compendium of Physical Activities (Herrmann et al. 2024,
  J Sport Health Sci 13:6-12, DOI 10.1016/j.jshs.2023.10.010, PMID 38242596), read on 12/11/2026 at pacompendium.com.
  Every row was read three times and agreed on code and MET: the category pages of the site (bicycling, conditioning-exercise,
  walking, water-activities), the official 2024 PDF (1_2024-adult-compendium_1_2024.pdf) and the tracking guide of the versions
  (4_2024_adult-compendium-tracking-guide-1-2024.pdf). Descriptions are the site's text with runs of spaces collapsed; `estimated`
  is the site's red code ("Specific Activity Codes in red are estimated MET values"). Registry: docs/SCIENTIFIC_METHODS.md, SCI-EN-04.
  Nothing here is remembered or interpolated: a value that was not read is not in the table.
*/

const CODE = z.string().regex(/^\d{5}$/);

const EntrySchema = z
  .object({
    code: CODE,
    /** Standard MET (1 MET = 3.5 mL O2/kg/min), as printed: rounded by the Compendium to .0, .3, .5 or .8. */
    met: z.number().positive().max(25),
    description: z.string().min(1),
    /** True when the Compendium marks the value as estimated rather than measured. */
    estimated: z.boolean(),
  })
  .strict();

const SPORT = z.enum(["cycling", "swimming", "walking", "hiking", "strength", "calisthenics", "rowing"]);

/** Speed bands: a band starts at `from` (inclusive) and ends where the next starts; at or above `max` the table has no code. */
const SpeedSchema = z
  .object({
    unit: z.enum(["mph", "yd/min"]),
    bands: z.array(z.object({ from: z.number().min(0), code: CODE }).strict()).min(1),
    max: z.number().positive().nullable(),
  })
  .strict()
  .refine((s) => s.bands[0]?.from === 0 && s.bands.every((b, i) => i === 0 || b.from > (s.bands[i - 1]?.from ?? Infinity)), "bands must start at 0 and grow")
  .refine((s) => s.max === null || s.max > (s.bands[s.bands.length - 1]?.from ?? Infinity), "max must be above the last band");

const RuleSchema = z
  .object({
    sport: SPORT,
    /** Without speed: the code used, and the lightest and hardest codes of the same activity (the effort is unknown). */
    typical: CODE,
    low: CODE,
    high: CODE,
    speed: SpeedSchema.optional(),
  })
  .strict();

export const CompendiumTableSchema = z
  .object({
    edition: z.literal("2024 Adult Compendium of Physical Activities"),
    /** Version of Sinew's transcription; a new version never rewrites a stored number (nothing is stored). */
    version: z.literal(1),
    activeFrom: z.iso.date(),
    readOn: z.iso.date(),
    source: z.literal("https://pacompendium.com"),
    verification: z.literal("primary"),
    entries: z.array(EntrySchema).min(1),
    rules: z.array(RuleSchema).min(1),
  })
  .strict()
  .superRefine((t, ctx) => {
    const codes = new Set<string>();
    for (const e of t.entries) {
      if (codes.has(e.code)) ctx.addIssue({ code: "custom", message: `duplicate code ${e.code}` });
      codes.add(e.code);
    }
    const sports = new Set<string>();
    for (const r of t.rules) {
      if (sports.has(r.sport)) ctx.addIssue({ code: "custom", message: `duplicate rule ${r.sport}` });
      sports.add(r.sport);
      for (const code of [r.typical, r.low, r.high, ...(r.speed?.bands.map((b) => b.code) ?? [])]) {
        if (!codes.has(code)) ctx.addIssue({ code: "custom", message: `rule ${r.sport} names ${code}, which is not in the table` });
      }
    }
  });

export type CompendiumTable = z.infer<typeof CompendiumTableSchema>;
export type CompendiumEntry = z.infer<typeof EntrySchema>;
export type CompendiumSport = z.infer<typeof SPORT>;
export const COMPENDIUM_SPORTS: readonly CompendiumSport[] = SPORT.options;

/** As transcribed; read only through `compendiumTable()`, which validates it. */
export const COMPENDIUM_2024_RAW: unknown = {
  edition: "2024 Adult Compendium of Physical Activities",
  version: 1,
  activeFrom: "2026-11-12",
  readOn: "2026-11-12",
  source: "https://pacompendium.com",
  verification: "primary",
  entries: [
    { code: "01010", met: 4.0, description: "Bicycling, <10 mph, leisure, to work or for pleasure (Taylor Code 115)", estimated: false },
    { code: "01015", met: 4.3, description: "Bicycling, self-selected easy pace", estimated: false },
    { code: "01016", met: 7.0, description: "Bicycling, self-selected moderate pace", estimated: false },
    { code: "01017", met: 9.0, description: "Bicycling, self-selected vigorous pace", estimated: false },
    { code: "01020", met: 6.8, description: "Bicycling, 10-11.9 mph, leisure, slow, light effort", estimated: false },
    { code: "01030", met: 8.0, description: "Bicycling, 12-13.9 mph, leisure, moderate effort", estimated: false },
    { code: "01040", met: 10.0, description: "Bicycling, 14-15.9 mph, racing or leisure, fast, vigorous effort", estimated: false },
    { code: "01050", met: 12.0, description: "Bicycling, 16-19 mph, racing/not drafting or >19 mph drafting, very fast, racing general", estimated: true },
    { code: "01060", met: 16.8, description: "Bicycling, >20 mph, racing, not drafting", estimated: false },
    { code: "02020", met: 7.5, description: "Calisthenics (e.g., pushups, sit ups, pull-ups, jumping jacks, burpees, battling ropes), vigorous effort", estimated: false },
    { code: "02022", met: 3.8, description: "Calisthenics (e.g., pushups, sit ups, pull-ups, lunges), moderate effort", estimated: false },
    { code: "02024", met: 2.8, description: "Calisthenics (e.g., curl ups, abdominal crunches, plank), light effort", estimated: false },
    { code: "02050", met: 6.0, description: "Resistance (weight lifting – free weight, nautilus or universal-type), power lifting or body building, vigorous effort (Taylor Code 210)", estimated: false },
    { code: "02054", met: 3.5, description: "Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance", estimated: false },
    { code: "02070", met: 7.3, description: "Rowing, stationary ergometer, general, vigorous effort", estimated: false },
    { code: "02071", met: 5.0, description: "Rowing, stationary ergometer, general, <100 watts, moderate effort", estimated: false },
    { code: "02073", met: 11.0, description: "Rowing, stationary, 150 to 199 watts, vigorous effort", estimated: false },
    { code: "17012", met: 7.8, description: "Backpacking, hiking with a daypack, organized walking with daypack", estimated: false },
    { code: "17080", met: 6.0, description: "Hiking, cross country (Taylor Code 040)", estimated: false },
    { code: "17081", met: 3.8, description: "Hiking slowly or ambling through fields and hillsides, no load", estimated: false },
    { code: "17151", met: 2.3, description: "Walking, less than 2.0 mph, level, strolling, very slow", estimated: false },
    { code: "17152", met: 2.8, description: "Walking, 2.0 to 2.4 mph, level, slow pace, firm surface", estimated: false },
    { code: "17170", met: 3.0, description: "Walking, 2.5 mph, firm, level surface", estimated: false },
    { code: "17190", met: 3.8, description: "Walking, 2.8 to 3.4 mph, level, moderate pace, firm surface", estimated: false },
    { code: "17200", met: 4.8, description: "Walking, 3.5 to 3.9 mph, level, brisk, firm surface, walking for exercise", estimated: false },
    // The site page says "7.1 km/h", the PDF and the tracking guide "7.0 km/h": the PDF's text is kept (the MET agrees in all three).
    { code: "17220", met: 5.5, description: "Walking, 4.0 to 4.4 mph (6.4 to 7.0 km/h), level, firm surface, very brisk pace", estimated: false },
    { code: "17230", met: 7.0, description: "Walking, 4.5 to 4.9 mph, level, firm surface, very, very brisk", estimated: false },
    // "(8.8 to 8.9 km/h)" is the source's text (5.0-5.5 mph is 8.0-8.9 km/h); bands use the mph.
    { code: "17231", met: 8.5, description: "Walking, 5.0 to 5.5 mph (8.8 to 8.9 km/h), level, firm surface", estimated: false },
    { code: "17255", met: 4.0, description: "Walking, self-selected speed, indoor track or outdoors, firm surface", estimated: false },
    { code: "18230", met: 9.8, description: "Swimming laps, freestyle, fast, vigorous effort", estimated: false },
    { code: "18240", met: 5.8, description: "Swimming laps, freestyle, slow, recreational", estimated: false },
    { code: "18280", met: 10.5, description: "Swimming, crawl, fast speed, ~75 yards/minute, vigorous effort", estimated: false },
    { code: "18290", met: 8.0, description: "Swimming, crawl, medium speed, ~50 yards/minute, vigorous effort", estimated: false },
    { code: "18292", met: 5.8, description: "Swimming, crawl, slow speed, 30-45 yards/minute, moderate effort", estimated: false },
    { code: "18294", met: 14.5, description: "Swimming, crawl, elite swimmers, competition, >90 yards/minute", estimated: false },
  ],
  // Choice of the code per session: engineering choices declared in the registry (SCI-EN-04, "Scelta del codice").
  rules: [
    {
      sport: "cycling",
      typical: "01016",
      low: "01015",
      high: "01017",
      speed: {
        unit: "mph",
        bands: [
          { from: 0, code: "01010" },
          { from: 10, code: "01020" },
          { from: 12, code: "01030" },
          { from: 14, code: "01040" },
          { from: 16, code: "01050" },
          { from: 20, code: "01060" },
        ],
        max: 30,
      },
    },
    {
      sport: "walking",
      typical: "17255",
      low: "17152",
      high: "17220",
      speed: {
        unit: "mph",
        bands: [
          { from: 0, code: "17151" },
          { from: 2, code: "17152" },
          { from: 2.5, code: "17170" },
          { from: 2.8, code: "17190" },
          { from: 3.5, code: "17200" },
          { from: 4, code: "17220" },
          { from: 4.5, code: "17230" },
          { from: 5, code: "17231" },
        ],
        max: 5.5,
      },
    },
    {
      sport: "swimming",
      typical: "18240",
      low: "18240",
      high: "18230",
      speed: {
        unit: "yd/min",
        bands: [
          { from: 0, code: "18240" },
          { from: 30, code: "18292" },
          { from: 47.5, code: "18290" },
          { from: 62.5, code: "18280" },
          { from: 90, code: "18294" },
        ],
        max: 120,
      },
    },
    { sport: "hiking", typical: "17080", low: "17081", high: "17012" },
    { sport: "strength", typical: "02054", low: "02054", high: "02050" },
    { sport: "calisthenics", typical: "02022", low: "02024", high: "02020" },
    { sport: "rowing", typical: "02070", low: "02071", high: "02073" },
  ],
};
