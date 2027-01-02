import './fonts';
import '../../src/theme/theme.css';
import { StrictMode, useState, type SyntheticEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { questions, rules } from './notes';
import type { Device, Theme } from './parts';
import { pages, width, type Page } from './screens';
import '../board.css';
import './board.css';

const devices: Device[] = ['desktop', 'phone'];
const themes: Theme[] = ['light', 'dark'];
const baseScale = { desktop: 0.4, phone: 0.6 };

function Frame({ page, device, theme, zoom }: { page: Page; device: Device; theme: Theme; zoom: number }) {
  const [height, setHeight] = useState(1600);
  const scale = baseScale[device] * zoom;
  const id = `${page.id}-${device}`;
  const url = `/website/frame.html?screen=${id}&theme=${theme}`;
  // A page is drawn at its whole length, which changes as it loads and is used.
  const measure = (event: SyntheticEvent<HTMLIFrameElement>) => {
    const root = event.currentTarget.contentDocument!.getElementById('root')!;
    new ResizeObserver(() => setHeight(Math.max(400, Math.ceil(root.getBoundingClientRect().height)))).observe(root);
  };
  return (
    <div className="board-shot">
      <div className="board-links">
        {device}, {theme} · <a href={url} target="_blank" rel="noreferrer">open</a> ·{' '}
        <a href={`/website/screenshots/${id}-${theme}.jpg`} target="_blank" rel="noreferrer">screenshot</a>
      </div>
      <div className={`board-device board-page-${device}`} style={{ width: width[device] * scale, height: height * scale }}>
        <iframe
          title={`${page.label} ${page.title}, ${device}, ${theme}`}
          src={url}
          width={width[device]}
          height={height}
          loading="lazy"
          onLoad={measure}
          style={{ transform: `scale(${scale})` }}
        />
      </div>
    </div>
  );
}

function Board() {
  const [zoom, setZoom] = useState(1);
  return (
    <main className="board">
      <header className="board-header">
        <div>
          <h1>The new website</h1>
          <p>
            Every page of www.memorylab.co for v2, at a computer’s width and a phone’s, in light and dark. The app screens in them
            are real: the web app’s and the phone app’s own, opened on an example library. The graph and the revision cards are
            live, so try them. Open any page at full size, or its saved screenshot, from the links above it.
          </p>
          <nav className="board-jump">
            {pages.map((page) => (
              <a key={page.id} href={`#${page.id}`}>
                {page.label} {page.title}
              </a>
            ))}
          </nav>
        </div>
        <label className="board-zoom">
          Zoom
          <input type="range" min="0.5" max="2" step="0.1" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
          {Math.round(zoom * 100)}%
        </label>
      </header>

      <section className="board-notes">
        <div className="board-note board-questions">
          <h2>For the owner to decide</h2>
          <ol>
            {questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
        </div>
        {rules.map((rule) => (
          <div key={rule.title} className="board-note">
            <h2>{rule.title}</h2>
            <ul>
              {rule.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {pages.map((page) => (
        <section key={page.id} id={page.id} className="board-lane">
          <div className="board-lane-head">
            <h2>
              <span className="board-label">{page.label}</span> {page.title} <code>{page.address}</code>{' '}
              <span className="board-status">{page.status}</span>
            </h2>
            <p>{page.about}</p>
          </div>
          <div className="board-lane-items board-pages">
            {devices.flatMap((device) => themes.map((theme) => <Frame key={`${device}-${theme}`} page={page} device={device} theme={theme} zoom={zoom} />))}
          </div>
        </section>
      ))}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Board />
  </StrictMode>,
);
