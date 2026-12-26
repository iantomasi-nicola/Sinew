import { type NutritionTargetsLookup } from "@sinew/data";
import { AddSheet } from "./AddSheet";
import type { Controls } from "./controls";
import { DaySheet } from "./DaySheet";
import { EatSheet } from "./EatSheet";
import { FillSheet } from "./FillSheet";
import { ItemSheet } from "./ItemSheet";
import { KeysSheet } from "./KeysSheet";
import { MealSheet } from "./MealSheet";
import { OtherSheet } from "./OtherSheet";
import { RecurringSheet } from "./RecurringSheet";
import { SharesSheet } from "./SharesSheet";
import { SwapSheet } from "./SwapSheet";
import { TargetsSheet } from "./TargetsSheet";
import { TemplateSheet } from "./TemplateSheet";
import { TemplatesSheet } from "./TemplatesSheet";

/** The open sheet, chosen by the URL (`?sheet=`): Back closes it, and a reload brings it back. Each one is a `Sheet` of the design system, over the plan. */
export function OpenSheet({ controls, targetsRead }: { readonly controls: Controls; readonly targetsRead: NutritionTargetsLookup }) {
  const { place } = controls;
  switch (place.sheet) {
    case "add":
      return <AddSheet controls={controls} />;
    case "item":
      return <ItemSheet controls={controls} />;
    case "day":
      return <DaySheet controls={controls} />;
    case "other":
      return <OtherSheet controls={controls} />;
    case "eat":
      return <EatSheet controls={controls} />;
    case "fill":
      return <FillSheet controls={controls} />;
    case "shares":
      return <SharesSheet controls={controls} />;
    case "targets":
      return <TargetsSheet controls={controls} read={targetsRead} />;
    case "templates":
      return <TemplatesSheet controls={controls} />;
    case "template":
      return <TemplateSheet controls={controls} />;
    case "keys":
      return <KeysSheet controls={controls} />;
    case "meal":
      return <MealSheet controls={controls} />;
    case "recurring":
      return <RecurringSheet controls={controls} />;
    case "swap":
      return <SwapSheet controls={controls} />;
    case null:
      return null;
  }
}
