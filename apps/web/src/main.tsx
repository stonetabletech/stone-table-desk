import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './app/App';
import { bootstrap } from './app/bootstrap';
import { sharedSessionExpired, signOutAndErase } from './sync/device';

async function start(): Promise<void> {
  // A shared computer whose session ended (browser closed / idle) is wiped before anything shows.
  if (sharedSessionExpired()) {
    await signOutAndErase({ force: true });
    return; // reloads
  }
  void bootstrap();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
