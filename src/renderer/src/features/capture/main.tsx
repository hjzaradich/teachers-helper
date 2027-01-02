// The page of the small window, capture.html.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/tokens.css';
import '../../styles/base.css';
import './style.css';
import { Capture } from './Capture';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Capture />
  </StrictMode>,
);
