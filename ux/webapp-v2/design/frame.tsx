import '@fontsource/open-sans/400.css';
import '@fontsource/open-sans/600.css';
import '@fontsource/open-sans/700.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '../src/theme/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { frames } from './onboarding/frames';
import { screenById, size } from './onboarding/screens';

// One screen alone, at its device's size, in the theme the address names. The board shows each in an iframe, where it
// mustn't scroll; opened on its own, it scrolls on a smaller screen.
const params = new URLSearchParams(window.location.search);
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';
const screen = screenById.get(params.get('screen') ?? '');
const Frame = screen && frames[screen.id];

if (screen) {
  const { width, height } = size[screen.device];
  Object.assign(document.body.style, { width: `${width}px`, height: `${height}px` });
  if (window.self !== window.top) document.body.style.overflow = 'hidden';
  document.title = `${screen.label} ${screen.title} · ${document.documentElement.dataset.theme}`;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{Frame ? <Frame /> : <p>No screen named “{params.get('screen')}”.</p>}</StrictMode>,
);
