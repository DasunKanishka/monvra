import { type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/app';
import './index.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element missing');
}

function render(page: ReactNode) {
  createRoot(root!).render(<StrictMode>{page}</StrictMode>);
}

// A production build drops this branch, and the gallery with it.
if (import.meta.env.DEV && window.location.pathname === '/design-system') {
  void import('./design-system/gallery').then(({ Gallery }) =>
    render(<Gallery />),
  );
} else {
  render(<App />);
}
