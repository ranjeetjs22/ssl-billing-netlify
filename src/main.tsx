import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {IconContext} from '@phosphor-icons/react';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <IconContext.Provider value={{size: 24, weight: 'regular'}}>
      <App />
    </IconContext.Provider>
  </StrictMode>,
);
