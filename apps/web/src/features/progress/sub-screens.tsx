import { useParams } from "react-router";
import { screen } from "../../shell/screen";
import { NotFound } from "../../routes/NotFound";
import { Journal } from "../lifestyle/Journal";
import { Soreness } from "../lifestyle/Soreness";
import { Wellbeing } from "../lifestyle/Wellbeing";
import { Recap } from "../lifestyle/Recap";
import { Measures } from "./measures/Measures";
import { Photos } from "./photos/Photos";

/** The trends draw on every area of the app: a chunk of their own, so the other screens here do not download them. */
const insights = screen(() => import("../insights/Insights").then((m) => m.Insights));

/**
 * The screens under Body (`/progress/<name>`): photos, measures, journal, wellbeing, soreness, recap, insights. One route in the router and one lazy chunk for all of them, so the
 * initial bundle carries a single path instead of four (the budget is 110 KB gzip). Every screen is still its own address; any other name is «not found».
 */
export function SubScreen() {
  switch (useParams()["screen"]) {
    case "photos":
      return <Photos />;
    case "measures":
      return <Measures />;
    case "journal":
      return <Journal />;
    case "wellbeing":
      return <Wellbeing />;
    case "soreness":
      return <Soreness />;
    case "insights":
      return insights;
    case "recap":
      return <Recap />;
    default:
      return <NotFound />;
  }
}
