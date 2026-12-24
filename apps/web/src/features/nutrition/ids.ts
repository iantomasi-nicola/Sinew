import { nameUuid } from "@sinew/data";
import { SHOPPING_NAMESPACE } from "../pantry/actions";

/** The id of a record there can be only one of (the micronutrients of a food): the same on every device, so two of them never fight. */
export const nutritionIdFor = (name: string): string => nameUuid(SHOPPING_NAMESPACE, name);
