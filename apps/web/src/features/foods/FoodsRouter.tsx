import { Navigate, useLocation } from "react-router";
import { FoodEditPage } from "./FoodEditPage";
import { FoodsPage } from "./FoodsPage";
import { OffPreviewPage } from "./off/OffPreviewPage";
import { OffSearchPage } from "./off/OffSearchPage";
import { FillPage } from "./aifill/FillPage";
import { FillReviewPage } from "./aifill/FillReviewPage";
import { PhotoPage } from "./capture/PhotoPage";
import { ReviewPage } from "./capture/ReviewPage";
import { ScanPage } from "./capture/ScanPage";
import { RecipeEditPage } from "./RecipeEditPage";
import { RecipesPage } from "./RecipesPage";

/*
  The application's route table holds one pair of entries (`/foods/*`, `/recipes/*`) that load this component, so the
  first download carries two short lines instead of one per screen (nested route components would add about 0.5 KB
  gzip to it, and the budget has no room). Each screen still has its own URL; this only reads the path.
*/

/** A path that is not one of the screens goes back to the list of its group. */
function Back() {
  return <Navigate to={useLocation().pathname.startsWith("/recipes") ? "/recipes" : "/foods"} replace />;
}

/**
 * `/foods`, `/foods/new`, `/foods/off`, `/foods/off/:code`, `/foods/scan`, `/foods/photo`, `/foods/photo/review`, `/foods/ai-fill`, `/foods/ai-fill/review`, `/foods/:id`,
 * `/recipes`, `/recipes/new`, `/recipes/:id`.
 */
export function Component() {
  const [group, first, second, ...more] = useLocation().pathname.split("/").filter((segment) => segment !== "");
  if (more.length > 0) return <Back />;
  if (group === "recipes") {
    if (first === undefined) return <RecipesPage />;
    return second === undefined ? <RecipeEditPage id={first === "new" ? null : first} /> : <Back />;
  }
  if (first === undefined) return <FoodsPage />;
  if (second === undefined) {
    if (first === "off") return <OffSearchPage />;
    if (first === "scan") return <ScanPage />;
    if (first === "photo") return <PhotoPage />;
    if (first === "ai-fill") return <FillPage />;
    return <FoodEditPage id={first === "new" ? null : first} />;
  }
  if (first === "off") return <OffPreviewPage code={second} />;
  if (first === "ai-fill" && second === "review") return <FillReviewPage />;
  return first === "photo" && second === "review" ? <ReviewPage /> : <Back />;
}
