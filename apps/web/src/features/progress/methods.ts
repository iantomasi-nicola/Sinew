/**
 * The "how it is calculated" facts of each formula the screens use, copied from the scientific registry
 * (docs/SCIENTIFIC_METHODS.md). A test checks that every identifier, equation and reference below is in the registry
 * itself, so the screen cannot drift from it. The prose (population, error, limits, verification) lives in the catalog.
 */
import type { Method } from "@sinew/science";
import type { FactorialSwitches } from "./factorial";

export type MethodId = "SCI-EN-01" | "SCI-EN-03" | "SCI-EN-04" | "SCI-EN-05" | "SCI-EN-06" | "SCI-EN-07";

/**
 * The registry switches of the factorial need (rollback without a release of the formulas): the factorial form of SCI-EN-06 with
 * SCI-EN-03/04/05, and the running model SCI-EN-07, both v1 active from 11/11/2026; the Compendium 2024 table of SCI-EN-04 (v1, active
 * from 12/11/2026). Turning one off changes only what is shown:
 * nothing is stored, so no history is rewritten.
 */
export const FACTORIAL_SWITCHES: FactorialSwitches = { factorial: true, runningModel: true, compendium: true };

export interface Citation {
  readonly text: string;
  readonly pmid: string;
  readonly doi: string;
}

export interface MethodFacts {
  readonly id: MethodId;
  /** The version of the formula in `@sinew/science`: a new version there is a type error here until the screen is reviewed. */
  readonly version: Method["version"];
  /** Decimal points, as in the registry with its decimal commas turned into points. */
  readonly equation: string;
  readonly citations: readonly Citation[];
}

const HERRMANN = { text: "Herrmann SD et al. J Sport Health Sci 2024;13:6–12", pmid: "38242596", doi: "10.1016/j.jshs.2023.10.010" };

export const METHODS: Readonly<Record<MethodId, MethodFacts>> = {
  "SCI-EN-01": {
    id: "SCI-EN-01",
    version: 1,
    equation: "RMR [kJ/d] = 49.940·W + 2459.053·H − 34.014·A + 799.257·S + 122.502; RMR [kcal/d] = RMR [kJ/d] / 4.184 (W kg, H m, A years, S = 1 male / 0 female)",
    citations: [
      { text: "ten Haaf T, Weijs PJM. PLoS One 2014;9:e108460", pmid: "25275434", doi: "10.1371/journal.pone.0108460" },
      { text: "O'Neill JER et al. Sports Med 2023;53:2373–98", pmid: "37632665", doi: "10.1007/s40279-023-01896-z" },
    ],
  },
  "SCI-EN-03": {
    id: "SCI-EN-03",
    version: 1,
    equation: "TEF [kcal/d] = 0.10 · EI (giorno senza diario: 0.10 · TDEE)",
    citations: [{ text: "Westerterp KR. Nutr Metab (Lond) 2004;1:5", pmid: "15507147", doi: "10.1186/1743-7075-1-5" }],
  },
  "SCI-EN-04": {
    id: "SCI-EN-04",
    version: 1,
    equation: "EAT_lordo [kcal] = MET · W · t, MET dal codice del Compendium 2024; EAT_netto = EAT_lordo − (RMR/24)·t; dall'orologio: EAT_netto = kcal_dispositivo − (RMR/1440)·t_min, banda ±20%",
    citations: [HERRMANN, { text: "Shcherbina A et al. J Pers Med 2017;7:3", pmid: "28538708", doi: "10.3390/jpm7020003" }],
  },
  "SCI-EN-05": {
    id: "SCI-EN-05",
    version: 1,
    equation: "t_cammino [min] = passi / 100; NEAT_netto = NEAT_lordo − (RMR/1440) · t_cammino; passi esclusi: 180/min di corsa, 100/min di cammino",
    citations: [
      { text: "Tudor-Locke C et al. Int J Behav Nutr Phys Act 2019;16:8", pmid: "30654810", doi: "10.1186/s12966-019-0769-6" },
      { text: "Luedke LE, Rauh MJ. Front Sports Act Living 2021;2:628348", pmid: "33575547", doi: "10.3389/fspor.2020.628348" },
    ],
  },
  "SCI-EN-07": {
    id: "SCI-EN-07",
    version: 1,
    equation: "EAT_corsa_netto [kcal] = C · d · W / 210, C = 0.179 mL O₂·kg⁻¹·m⁻¹; MET_eq = 1 + C · v / 3.5 (d m, W kg, v m/min; 2–6 m/s)",
    citations: [
      { text: "di Prampero PE et al. Eur J Appl Physiol 1986;55:259–66", pmid: "3732253", doi: "10.1007/BF02343797" },
      { text: "Lacour JR, Bourdin M. Eur J Appl Physiol 2015;115:651–73", pmid: "25681108", doi: "10.1007/s00421-015-3115-y" },
      HERRMANN,
    ],
  },
  "SCI-EN-06": {
    id: "SCI-EN-06",
    version: 1,
    equation: "TDEE_oss = EI_medio − ρ · dW/dt; ρ = f·39.5 + (1 − f)·7.6 MJ/kg, f = 0.5 (0.3–0.7). Fattoriale: TDEE_f = RMR + TEF + NEAT_netto + EAT_netto",
    citations: [
      { text: "Hall KD et al. Lancet 2011;378:826–37", pmid: "21872751", doi: "10.1016/S0140-6736(11)60812-X" },
      { text: "Hall KD. Int J Obes 2008;32:573–6", pmid: "17848938", doi: "10.1038/sj.ijo.0803720" },
      { text: "Sanghvi A et al. Am J Clin Nutr 2015;102:353–8", pmid: "26040640", doi: "10.3945/ajcn.115.111070" },
    ],
  },
};
