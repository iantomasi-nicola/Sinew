import { Route, Routes } from "react-router";
import { NotFound } from "./NotFound";
import { QuarantineScreen } from "../features/import/QuarantineScreen";
import { Gestures } from "../features/gestures/Gestures";
import { HistoryDetail, HistoryList } from "../features/history/History";
import { DeleteAccount } from "../features/account-delete/DeleteAccount";
import { Restore } from "./Restore";
import { AiKeys, UsdaKey } from "../features/ai/AiKeys";
import { ExportTables } from "../features/backup/ExportTables";
import { SecretsBackup } from "../features/secrets/SecretsBackup";

/** The screens under `/settings/`: one lazy entry in the route table (like Foods), so the first download does not grow with each screen. Every screen has its own URL. */
export function SettingsRouter() {
  return (
    <Routes>
      <Route path="import/quarantine" element={<QuarantineScreen />} />
      <Route path="gestures" element={<Gestures />} />
      <Route path="delete-account" element={<DeleteAccount />} />
      <Route path="ai" element={<AiKeys />} />
      <Route path="usda" element={<UsdaKey />} />
      <Route path="keys" element={<SecretsBackup />} />
      <Route path="export" element={<ExportTables />} />
      <Route path="restore" element={<Restore />} />
      <Route path="history" element={<HistoryList />} />
      <Route path="history/:collection/:id" element={<HistoryDetail />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
