import { Navigate, useLocation } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { FOODS_MESSAGES } from "./messages";
import { DishPage } from "./dish/DishPage";
import { FoodEditPage } from "./FoodEditPage";
import { FoodsPage } from "./FoodsPage";
import { MasterDetail, useWideDesktop } from "./components/MasterDetail";
import { MergePage } from "./MergePage";
import { OffPreviewPage } from "./off/OffPreviewPage";
import { OffSearchPage } from "./off/OffSearchPage";
import { PhotoPage } from "./capture/PhotoPage";
import { ReviewPage } from "./capture/ReviewPage";
import { RereadPage } from "./reference/RereadPage";
import { RecipeEditPage } from "./RecipeEditPage";
import { ImportPage } from "./recipeimport/ImportPage";
import { ImportReviewPage } from "./recipeimport/ReviewPage";
import { RecipesPage } from "./RecipesPage";

/*
  The application's route table holds one pair of entries (`/foods/*`, `/recipes/*`) that load this component, so the
  first download carries two short lines instead of one per screen (nested route components would add about 0.5 KB
  gzip to it, and the budget has no room). Each screen still has its own URL; this only reads the path.
*/

/** What the empty right-hand pane says on a wide desktop. */
function Empty({ of }: { readonly of: "food" | "recipe" }) {
  const t = useCatalog(FOODS_MESSAGES);
  return <>{t(of === "food" ? "split.emptyFood" : "split.emptyRecipe")}</>;
}

/** A path that is not one of the screens goes back to the list of its group. */
function Back() {
  return <Navigate to={useLocation().pathname.startsWith("/recipes") ? "/recipes" : "/foods"} replace />;
}

/**
 * `/foods`, `/foods/new`, `/foods/off`, `/foods/off/:code`, `/foods/photo`, `/foods/photo/review`, `/foods/dish` (a plate from a photo), `/foods/usda` (carbohydrates of old USDA records), `/foods/:id/merge` (merge a duplicate into it), `/foods/:id` (with `#ai-fill` the AI sheet is open over it),
 * `/recipes`, `/recipes/new`, `/recipes/import`, `/recipes/import/review`, `/recipes/:id`.
 */
export function FoodsRouter() {
  const [group, first, second, ...more] = useLocation().pathname.split("/").filter((segment) => segment !== "");
  const wide = useWideDesktop();
  if (more.length > 0) return <Back />;
  if (group === "recipes") {
    if (first === undefined) return wide ? <MasterDetail master={<RecipesPage />} detail={null} empty={<Empty of="recipe" />} /> : <RecipesPage />;
    if (first === "import") return second === undefined ? <ImportPage /> : second === "review" ? <ImportReviewPage /> : <Back />;
    if (second !== undefined) return <Back />;
    const id = first === "new" ? null : first;
    // Wide: the list stays where it is and the recipe opens beside it, in the same pane whichever recipe is open.
    return wide ? <MasterDetail master={<RecipesPage />} detail={<RecipeEditPage key={first} id={id} embedded />} empty={<Empty of="recipe" />} /> : <RecipeEditPage id={id} />;
  }
  if (first === undefined) return wide ? <MasterDetail master={<FoodsPage />} detail={null} empty={<Empty of="food" />} /> : <FoodsPage />;
  if (second === undefined) {
    if (first === "off") return <OffSearchPage />;
    if (first === "scan") return <Navigate to="/foods/photo" replace />;
    if (first === "photo") return <PhotoPage />;
    if (first === "dish") return <DishPage />;
    if (first === "usda") return <RereadPage />;
    const id = first === "new" ? null : first;
    return wide ? <MasterDetail master={<FoodsPage />} detail={<FoodEditPage key={first} id={id} embedded />} empty={<Empty of="food" />} /> : <FoodEditPage id={id} />;
  }
  if (first === "off") return <OffPreviewPage code={second} />;
  if (second === "merge") return <MergePage id={first} />;
  return first === "photo" && second === "review" ? <ReviewPage /> : <Back />;
}
