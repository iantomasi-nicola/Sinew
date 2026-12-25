import { Route, Routes } from "react-router";
import { NotFound } from "../../routes/NotFound";
import { Weather } from "./Weather";
import { WeatherPlace } from "./WeatherPlace";

/** `/weather` and `/weather/place`: one lazy entry in the route table; every screen has its own URL. */
export function WeatherRouter() {
  return (
    <Routes>
      <Route index element={<Weather />} />
      <Route path="place" element={<WeatherPlace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
