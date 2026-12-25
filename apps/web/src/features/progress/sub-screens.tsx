import { useParams } from "react-router";
import { screen } from "../../shell/screen";
import { NotFound } from "../../routes/NotFound";
import { Journal } from "../lifestyle/Journal";
import { Soreness } from "../lifestyle/Soreness";
import { Wellbeing } from "../lifestyle/Wellbeing";
import { Recap } from "../lifestyle/Recap";
import { Photos } from "./photos/Photos";

/** The trends draw on every area of the app: a chunk of their own, so the other screens here do not download them. */
const insights = screen(() => import("../insights/Insights").then((m) => m.Insights));
/** The printable recap of a period (`/progress/insights/recap`) is a chunk of its own, opened only to print. */
const recap = screen(() => import("../insights/Recap").then((m) => m.Recap));

/** Tape measures are typed now and then: a chunk of their own, kept out of the first visit. */
const measures = screen(() => import("./measures/Measures").then((m) => m.Measures));

/** Running tests are logged now and then: a chunk of their own too. */
const runTests = screen(() => import("../runtests/RunTests").then((m) => m.RunTests));

/** Measured health is opened now and then: a chunk of its own too. */
const health = screen(() => import("../health/Health").then((m) => m.Health));

/**
 * The screens under Body (`/progress/<name>`): photos, measures, journal, wellbeing, soreness, recap, insights, health. One route in the router and one lazy chunk for all of them, so the
 * initial bundle carries a single path instead of four (the budget is 110 KB gzip). Every screen is still its own address; any other name is «not found».
 */
export function SubScreen() {
  const params = useParams();
  // The only address with a second part is the recap of the trends; any other one is «not found».
  if (params["*"] !== undefined && params["*"] !== "" && !(params["screen"] === "insights" && params["*"] === "recap")) return <NotFound />;
  switch (params["screen"]) {
    case "photos":
      return <Photos />;
    case "measures":
      return measures;
    case "journal":
      return <Journal />;
    case "wellbeing":
      return <Wellbeing />;
    case "soreness":
      return <Soreness />;
    case "runtests":
      return runTests;
    case "health":
      return health;
    case "insights":
      return params["*"] === "recap" ? recap : insights;
    case "recap":
      return <Recap />;
    default:
      return <NotFound />;
  }
}
