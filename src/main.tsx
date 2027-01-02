import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { AdvertiserFilterProvider } from './context/AdvertiserFilterContext';
import { MetricsQueryProvider } from './context/MetricsQueryContext';
import { AdvertiserAccountFilterSync } from './components/AdvertiserAccountFilterSync';
import App from './App';
import { runZeroStateMigration } from './utils/zeroStateMigration';
import { registerServiceWorker } from './utils/webPush';
import './index.css';
import './control/control.css';
import './styles/app-shell.css';
import './styles/pages.css';
import './styles/login.css';
import './styles/home.css';
import './styles/howtocar.css';
import './styles/company.css';
import './styles/confirmed-report.css';
import './styles/ad-plans.css';
import './styles/claude-drafts.css';
// 스마트폰 화면 공통 다듬기: 다른 CSS보다 우선하도록 마지막에 불러옵니다.
import './styles/mobile.css';

runZeroStateMigration();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <AdvertiserFilterProvider>
          <AdvertiserAccountFilterSync />
          <MetricsQueryProvider>
            <App />
          </MetricsQueryProvider>
        </AdvertiserFilterProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
