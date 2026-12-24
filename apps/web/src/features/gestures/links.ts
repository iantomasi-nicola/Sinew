import { pickText, type Pick } from "../mealplan/library";

/** The «add» sheet of the day view of the plan with a food or recipe already chosen: a swipe only brings the person here, the meal is picked there. */
export const addToPlanHref = (pick: Pick): string => `/meals?view=day&sheet=add&pick=${encodeURIComponent(pickText(pick))}`;
