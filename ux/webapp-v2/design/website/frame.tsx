import './fonts';
import '../../src/theme/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { pages } from './pages';
import { FrameProvider, type Theme } from './parts';
import { screenById, width } from './screens';
import './site.css';

const params = new URLSearchParams(window.location.search);
const theme: Theme = params.get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
const screen = screenById.get(params.get('screen') ?? '');
const Drawn = screen && pages[screen.page.id];

if (screen) {
  document.body.style.width = `${width[screen.device]}px`;
  document.body.style.margin = '0 auto';
  // The board gives each frame the whole page's height.
  if (window.self !== window.top) document.body.style.overflow = 'hidden';
  document.title = `${screen.page.label} ${screen.page.title}, ${screen.device} · ${theme}`;
}
document.addEventListener('click', (event) => {
  if ((event.target as Element).closest('a[href="#"]')) event.preventDefault();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {Drawn ? (
      <FrameProvider value={{ device: screen.device, theme }}>
        <Drawn />
      </FrameProvider>
    ) : (
      <p>No page named “{params.get('screen')}”.</p>
    )}
  </StrictMode>,
);
