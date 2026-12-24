import { Route, Routes } from "react-router";
import { NotFound } from "../../routes/NotFound";
import { Spending } from "./spending/Spending";
import { Prices } from "./prices/Prices";
import { Micros } from "./micros/Micros";
import { MicroFood } from "./micros/MicroFood";
import { Fueling } from "./fueling/Fueling";
import { Evidence } from "./evidence/Evidence";
import { Reminders } from "./reminders/Reminders";
import { Optimizer } from "./optimizer/Optimizer";

/** The screens under `/meals/`: one lazy entry in the route table (like Foods), so the first download does not grow with each screen. Every screen has its own URL. */
export function NutritionRouter() {
  return (
    <Routes>
      <Route path="spending" element={<Spending />} />
      <Route path="prices" element={<Prices />} />
      <Route path="micros" element={<Micros />} />
      <Route path="micros/:foodId" element={<MicroFood />} />
      <Route path="fueling" element={<Fueling />} />
      <Route path="supplements" element={<Evidence />} />
      <Route path="reminders" element={<Reminders />} />
      <Route path="optimize" element={<Optimizer />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
