import { Agentation } from 'agentation';
import AppProviders from './AppProviders';
import AppRoutes from './routes/AppRoutes';
import { buildAdminTheme } from './theme/adminTheme';
import { getAllSettings } from './services/settingsService';
import { isReadOnlyStorefrontPreview } from './utils/previewStorage';

const admin = { buildTheme: buildAdminTheme, getSettings: getAllSettings };

export default function App() {
  return (
    <AppProviders admin={admin}>
      <AppRoutes />
      {import.meta.env.DEV && !(isReadOnlyStorefrontPreview && window.parent !== window) && <Agentation />}
    </AppProviders>
  );
}
