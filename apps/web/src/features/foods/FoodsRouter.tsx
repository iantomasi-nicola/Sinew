import { useParams } from "react-router";
import { NotFound } from "../../routes/NotFound";
import { FoodEditPage } from "./FoodEditPage";
import { FoodsPage } from "./FoodsPage";
import { OffPreviewPage } from "./off/OffPreviewPage";
import { OffSearchPage } from "./off/OffSearchPage";
import { RecipeEditPage } from "./RecipeEditPage";
import { RecipesPage } from "./RecipesPage";

/*
  The application's route table holds one entry for `/foods/*` and one for `/recipes/*`, so the first download carries
  two lines instead of one per screen (nested route components would add about 0.5 KB gzip to it, and the budget has
  no room). Each screen still has its own URL; this only reads what follows the group's path.
*/

/** The segments after the group's own path: `/foods/off/123` gives `["off", "123"]`. */
function useRest(): readonly string[] {
  const { "*": rest } = useParams();
  return (rest ?? "").split("/").filter((segment) => segment !== "");
}

/** `/foods`, `/foods/new`, `/foods/off`, `/foods/off/:code`, `/foods/:id`. */
export function FoodsRouter() {
  const [first, second, ...more] = useRest();
  if (first === undefined) return <FoodsPage />;
  if (more.length > 0) return <NotFound />;
  if (second === undefined) {
    if (first === "off") return <OffSearchPage />;
    return <FoodEditPage id={first === "new" ? null : first} />;
  }
  return first === "off" ? <OffPreviewPage code={second} /> : <NotFound />;
}

/** `/recipes`, `/recipes/new`, `/recipes/:id`. */
export function RecipesRouter() {
  const [first, second] = useRest();
  if (first === undefined) return <RecipesPage />;
  if (second !== undefined) return <NotFound />;
  return <RecipeEditPage id={first === "new" ? null : first} />;
}
