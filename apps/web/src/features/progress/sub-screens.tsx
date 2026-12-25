import { useParams } from "react-router";
import { NotFound } from "../../routes/NotFound";
import { Journal } from "../lifestyle/Journal";
import { Soreness } from "../lifestyle/Soreness";
import { Wellbeing } from "../lifestyle/Wellbeing";
import { Recap } from "../lifestyle/Recap";
import { Photos } from "./photos/Photos";

/**
 * The screens under Body (`/progress/<name>`): photos, journal, wellbeing, soreness, recap. One route in the router and one lazy chunk for all of them, so the
 * initial bundle carries a single path instead of four (the budget is 110 KB gzip). Every screen is still its own address; any other name is «not found».
 */
export function SubScreen() {
  switch (useParams()["screen"]) {
    case "photos":
      return <Photos />;
    case "journal":
      return <Journal />;
    case "wellbeing":
      return <Wellbeing />;
    case "soreness":
      return <Soreness />;
    case "recap":
      return <Recap />;
    default:
      return <NotFound />;
  }
}
