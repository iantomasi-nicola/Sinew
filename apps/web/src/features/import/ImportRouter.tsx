import { Navigate, Route, Routes } from "react-router";
import { Choose } from "./Choose";
import { Confirm } from "./Confirm";
import { ImportFlow } from "./ImportFlow";
import { Preview } from "./Preview";
import { Report } from "./Report";

/**
 * `/import`, `/import/preview`, `/import/confirm`, `/import/report`: one lazy entry in the route table (like Foods), one URL per step.
 * The flow keeps the file in memory only; a step opened without it goes back to the first.
 */
export function ImportRouter() {
  return (
    <ImportFlow>
      <Routes>
        <Route index element={<Choose />} />
        <Route path="preview" element={<Preview />} />
        <Route path="confirm" element={<Confirm />} />
        <Route path="report" element={<Report />} />
        <Route path="*" element={<Navigate to="/import" replace />} />
      </Routes>
    </ImportFlow>
  );
}
