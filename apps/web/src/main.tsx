import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { getBuildInfo } from './lib/buildInfo';
import './index.css';

window.__VELDLUX_BUILD__ = getBuildInfo();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
