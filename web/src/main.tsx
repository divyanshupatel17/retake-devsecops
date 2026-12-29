import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import { report } from './api.ts';
import './style.css';

addEventListener('error', () => report('script'));
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
