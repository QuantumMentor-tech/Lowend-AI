import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './workspaces.css';
import { readReducedMotion, setReducedMotion } from './lib/motion';

const root = document.getElementById('root');
if (root) {
  setReducedMotion(readReducedMotion());
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
