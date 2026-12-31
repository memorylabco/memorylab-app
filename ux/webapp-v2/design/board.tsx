import '@fontsource/open-sans/400.css';
import '@fontsource/open-sans/600.css';
import '@fontsource/open-sans/700.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import '../src/theme/theme.css';
import { StrictMode, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { questions, rules } from './onboarding/notes';
import { lanes, screenById, size, type Item, type Screen } from './onboarding/screens';
import './board.css';

const themes = ['light', 'dark'] as const;
const baseScale = { web: 0.42, phone: 0.62 };
const frameUrl = (screen: Screen, theme: string) => `/frame.html?screen=${screen.id}&theme=${theme}`;
const shotUrl = (screen: Screen, theme: string) => `/onboarding/screenshots/${screen.id}-${theme}.png`;

function Frame({ screen, zoom }: { screen: Screen; zoom: number }) {
  const { width, height } = size[screen.device];
  const scale = baseScale[screen.device] * zoom;
  return (
    <figure className="board-frame">
      <figcaption>
        <span className="board-label">{screen.label}</span>
        <span className="board-title">{screen.title}</span>
        <span className="board-status" data-status={screen.status}>
          {screen.status}
        </span>
      </figcaption>
      {themes.map((theme) => (
        <div key={theme} className="board-shot">
          <div
            className={`board-device board-device-${screen.device}`}
            style={{ width: width * scale, height: height * scale } as CSSProperties}
          >
            <iframe
              title={`${screen.label} ${screen.title}, ${theme}`}
              src={frameUrl(screen, theme)}
              width={width}
              height={height}
              loading="lazy"
              style={{ transform: `scale(${scale})` }}
            />
          </div>
          <div className="board-links">
            {theme} · <a href={frameUrl(screen, theme)} target="_blank" rel="noreferrer">open</a> ·{' '}
            <a href={shotUrl(screen, theme)} target="_blank" rel="noreferrer">screenshot</a>
          </div>
        </div>
      ))}
    </figure>
  );
}

function LaneItem({ item, zoom }: { item: Item; zoom: number }) {
  if ('end' in item) return <div className="board-end">{item.end}</div>;
  if ('either' in item)
    return (
      <div className="board-either">
        <span className="board-either-head">One of these</span>
        {item.either.map((step) => (
          <div key={step.screen} className="board-either-option">
            <em>{step.when}</em>
            <Frame screen={screenById.get(step.screen)!} zoom={zoom} />
          </div>
        ))}
      </div>
    );
  return <Frame screen={screenById.get(item.screen)!} zoom={zoom} />;
}

function Board() {
  const [zoom, setZoom] = useState(1);
  return (
    <main className="board">
      <header className="board-header">
        <div>
          <h1>v2 onboarding</h1>
          <p>
            Every screen a person sees the first time they open v2, on the web and the phone, in light and dark. Lanes read
            left to right. A dashed arrow is a step only some people see, and a stack marked “One of these” shows one
            screen of the two. <b>as built</b> marks a screen that ships today,
            drawn for context. Open any frame at full size, or its saved screenshot, from the links under it.
          </p>
        </div>
        <label className="board-zoom">
          Zoom
          <input type="range" min="0.5" max="2" step="0.1" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
          {Math.round(zoom * 100)}%
        </label>
      </header>

      <section className="board-notes">
        {questions.length > 0 && (
          <div className="board-note board-questions">
            <h2>For the owner to confirm when testing</h2>
            <ol>
              {questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ol>
          </div>
        )}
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

      {lanes.map((lane) => (
        <section key={lane.title} className="board-lane" data-device={lane.device}>
          <div className="board-lane-head">
            <h2>{lane.title}</h2>
            <p>{lane.when}</p>
          </div>
          <div className="board-lane-items">
            {lane.items.map((item, index) => (
              <div key={index} className="board-step">
                {index > 0 && (
                  <div className="board-arrow" data-conditional={('screen' in item && item.when) || undefined}>
                    <span />
                    {'screen' in item && item.when && <em>{item.when}</em>}
                  </div>
                )}
                <LaneItem item={item} zoom={zoom} />
              </div>
            ))}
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
