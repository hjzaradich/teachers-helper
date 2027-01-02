// The page of the small window, capture.html. The box itself is not built yet.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/tokens.css';
import '../../styles/base.css';
import './style.css';
import { Placeholder } from '../../screens/Placeholder';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Placeholder label="Quick capture" />
  </StrictMode>,
);
