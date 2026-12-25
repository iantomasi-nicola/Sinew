import { Route, Routes } from "react-router";
import { NotFound } from "../../routes/NotFound";
import { Assign } from "./Assign";
import { Gear } from "./Gear";
import { GearForm } from "./GearForm";

/** `/gear`, `/gear/new`, `/gear/assign`, `/gear/:id`: one lazy entry in the route table; every screen has its own URL. */
export function GearRouter() {
  return (
    <Routes>
      <Route index element={<Gear />} />
      <Route path="new" element={<GearForm />} />
      <Route path="assign" element={<Assign />} />
      <Route path=":id" element={<GearForm />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
