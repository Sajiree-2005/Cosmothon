import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/global.css';
import './styles/pages.css';
import './styles/studio.css';
import App from './App';

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);

// Test hook for the browser end-to-end suite (opt-in via ?e2e)
if (new URLSearchParams(location.search).has('e2e')) {
  void Promise.all([import('./gl/studio'), import('./engine/sample'), import('./engine/fits'), import('./app/studio'), import('./engine/fitsWriter')]).then(([g, sample, fits, st, fw]) => { (window as unknown as Record<string, unknown>).__av = { studio: g.getStudio(), sample, fits, fitsWriter: fw, store: st.useStudio }; });
}
