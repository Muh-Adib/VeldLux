import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { getBuildInfo } from './lib/buildInfo';
import './index.css';

window.__VELDLUX_BUILD__ = getBuildInfo();

// Visual QA for procedural device models: `/?device-gallery` (all) or `/?device-gallery=<id>`.
const galleryParam = new URLSearchParams(window.location.search).get('device-gallery');
const DeviceGallery = React.lazy(() => import('./components/models/DeviceGallery'));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {galleryParam !== null ? (
      <React.Suspense fallback={null}>
        <DeviceGallery focus={galleryParam || undefined} />
      </React.Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
