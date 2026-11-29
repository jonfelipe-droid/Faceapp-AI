import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import './ui/styles/global.css';
import { App } from './App';
import { exposeForTests } from './app/store';
import { installConsoleFilter } from './app/consoleFilter';

installConsoleFilter();
exposeForTests();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
