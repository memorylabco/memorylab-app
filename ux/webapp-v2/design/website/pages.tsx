import type { ComponentType } from 'react';
import { Button } from '../../src/components/Button';
import { ConnectionsIcon } from '../../src/components/icons';
import { ModePreview } from '../onboarding/web';
import { copy } from './copy';
import { LiveGraph, LiveSession } from './demos';
import { noteYear, type Visit } from './noteYear';
import { Capture, GetButtons, Page, Points, useFrame } from './parts';

const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function Year() {
  const { device } = useFrame();
  const { year } = copy.home;
  const visits = noteYear('krebs-cycle');
  const ask = (visit: Visit) => (visit.kind === 'recall' || visit.kind === 'explain' ? year.asks[visit.kind](visit.question) : visit.question);
  const stops = [
    { day: 0, label: year.written.day, kind: year.written.kind, text: year.written.text },
    ...visits.map((visit) => ({ day: visit.day, label: `Day ${visit.day}`, kind: year.kinds[visit.kind], text: ask(visit) })),
  ];
  return (
    <section className="site-year">
      <div className="site-year-head">
        <h2>{year.title(words[visits.length]!)}</h2>
        <p>{year.text}</p>
      </div>
      {device === 'desktop' && <YearLine days={stops.map((stop) => stop.day)} />}
      <ol className="site-year-stops">
        {stops.map((stop, index) => (
          <li
            key={stop.day}
            data-written={index === 0 || undefined}
            style={device === 'phone' && index > 0 ? { paddingTop: 20 + Math.sqrt(stop.day - stops[index - 1]!.day) * 5 } : undefined}
          >
            <span className="site-year-day">{stop.label}</span>
            <span className="site-year-kind">{stop.kind}</span>
            <span className="site-year-text">{stop.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The year to scale, with a line from each day down to its card. */
function YearLine({ days }: { days: number[] }) {
  const width = 1056;
  const column = width / days.length;
  const at = (day: number) => 6 + (day / 365) * (width - 12);
  return (
    <svg className="site-year-line" viewBox={`0 0 ${width} 92`} aria-hidden="true">
      <path d={`M6 14 H${width - 6}`} className="site-year-axis" />
      {days.map((day, index) => {
        const x = index * column + 10;
        return (
          <g key={day}>
            <path d={`M${at(day)} 14 C ${at(day)} 60, ${x} 40, ${x} 92`} className="site-year-drop" />
            <circle cx={at(day)} cy="14" r="6" data-written={index === 0 || undefined} />
          </g>
        );
      })}
    </svg>
  );
}

export function Home() {
  const { device } = useFrame();
  const { home } = copy;
  return (
    <Page>
      <section className="site-hero">
        <h1>
          {home.title.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </h1>
        <div className="site-hero-side">
          <p className="site-lead">{home.text}</p>
          <GetButtons />
          <p className="site-hint">{device === 'desktop' ? home.hint : home.phoneHint}</p>
        </div>
      </section>
      <Year />

      <section className="site-section site-connect">
        <div className="site-section-text">
          <h2>{home.connect.title}</h2>
          <p>{home.connect.text}</p>
          <Points items={home.connect.points} />
        </div>
        <figure>
          <LiveGraph of={['deck-rome', 'deck-econ']} shows="Inflation causes The fall of the Western Empire" />
          <figcaption className="site-hint">{home.connect.hint}</figcaption>
        </figure>
      </section>

      <section className="site-section site-revise">
        <div className="site-section-text">
          <h2>{home.revise.title}</h2>
          <p>{home.revise.text}</p>
          <Points items={home.revise.points} />
          <p className="site-small">{home.revise.more}</p>
        </div>
        <figure>
          <LiveSession />
          <figcaption className="site-hint">{home.revise.hint}</figcaption>
        </figure>
      </section>

      <section className="site-section site-ask">
        <div className="site-section-text">
          <h2>{home.ask.title}</h2>
          <p>{home.ask.text}</p>
        </div>
        <div className="site-ask-captures">
          <Capture name="web-study-ai-answer" alt="Study AI open beside a note, answering “Why does spacing beat cramming?” from two of the person’s notes" />
          <Capture name="phone-draft" alt="Study AI on the phone, with a drafted note to save, edit or remove" />
        </div>
        <Points items={home.ask.points} />
      </section>

      <section className="site-section site-mode">
        <div className="site-section-text">
          <h2>{home.mode.title}</h2>
          <p>{home.mode.text}</p>
        </div>
        <div className="site-modes">
          {(['autopilot', 'copilot'] as const).map((mode) => (
            <div key={mode} className="site-mode-card">
              <h3>{home.mode[mode].title}</h3>
              <p>{home.mode[mode].text}</p>
              <ModePreview mode={mode} />
            </div>
          ))}
        </div>
        <p className="site-either">
          <ConnectionsIcon />
          <span>{home.mode.either}</span>
        </p>
      </section>

      <section className="site-section site-together">
        <div className="site-section-text">
          <h2>{home.together.title}</h2>
          <p>{home.together.text}</p>
        </div>
        <div className="site-together-columns">
          <div>
            <Capture name="web-home" alt="Memory Lab’s home on the web, with 16 notes due and the week’s revision" />
            <h3>{home.together.web.title}</h3>
            <ul>
              {home.together.web.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
          <div>
            <Capture name="phone-home" alt="Memory Lab’s home on the phone, with 16 notes due and what the latest note connects to" />
            <h3>{home.together.phone.title}</h3>
            <ul>
              {home.together.phone.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="site-section site-save">
        <div className="site-section-text">
          <h2>{home.save.title}</h2>
          <p>{home.save.text}</p>
        </div>
        <div className="site-save-items">
          {home.save.items.map((item) => (
            <div key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
              <a href="#">{item.link}</a>
            </div>
          ))}
        </div>
      </section>

      <section className="site-section site-questions">
        <h2>{home.questions.title}</h2>
        <dl>
          {home.questions.items.map((item) => (
            <div key={item.q}>
              <dt>{item.q}</dt>
              <dd>
                {item.a} {item.link && <a href="#">{item.link}</a>}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="site-close">
        <h2>{home.close.title}</h2>
        <p>{home.close.text}</p>
        <GetButtons onDark />
      </section>
    </Page>
  );
}

function PageHead({ title, text }: { title: string; text: string }) {
  return (
    <section className="site-page-head">
      <h1>{title}</h1>
      <p className="site-lead">{text}</p>
    </section>
  );
}

export function Get() {
  const { getPage } = copy;
  return (
    <Page current={copy.nav.get}>
      <PageHead title={getPage.title} text={getPage.text} />
      <section className="site-apps">
        <div className="site-app" data-app="web">
          <div>
            <h2>{getPage.apps[0]!.title}</h2>
            <p>{getPage.apps[0]!.text}</p>
            <Button size="lg" variant="primary">
              {getPage.apps[0]!.button}
            </Button>
          </div>
          <Capture name="web-connection" alt="The Connections graph on the web, with why Inflation connects to The fall of the Western Empire" />
        </div>
        <div className="site-app" data-app="phone">
          {getPage.apps.slice(1).map((app) => (
            <div key={app.id}>
              <h2>{app.title}</h2>
              <p>{app.text}</p>
              <Button size="lg" variant="primary">
                {app.button}
              </Button>
            </div>
          ))}
          <Capture name="phone-relate" alt="Revision on the phone, asking for a note from one it’s connected to" />
        </div>
        <p className="site-small">{getPage.signIn}</p>
      </section>

      <section className="site-section site-extension">
        <div className="site-section-text">
          <h2>{getPage.extension.title}</h2>
          <p>{getPage.extension.text}</p>
          <Button size="lg">{getPage.extension.button}</Button>
        </div>
        <ol className="site-steps">
          {getPage.extension.steps.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
        <div className="site-note">
          <h3>{getPage.extension.fit.title}</h3>
          <p>{getPage.extension.fit.text}</p>
        </div>
      </section>

      <section className="site-section site-row">
        <div>
          <h2>{getPage.chats.title}</h2>
          <p>{getPage.chats.text}</p>
        </div>
        <Button size="lg">{getPage.chats.button}</Button>
      </section>
    </Page>
  );
}

export function Connectors() {
  const { connectors } = copy;
  return (
    <Page current={copy.nav.chats}>
      <PageHead title={connectors.title} text={connectors.text} />
      <section className="site-address">
        <span className="site-address-label">{connectors.address.label}</span>
        <div>
          <code>{connectors.address.value}</code>
          <Button size="lg" variant="primary">
            {connectors.address.button}
          </Button>
        </div>
        <p className="site-hint">{connectors.address.hint}</p>
      </section>

      <section className="site-section site-add">
        <div className="site-section-text">
          <h2>{connectors.steps.title}</h2>
          <div className="site-tabs" role="tablist">
            {connectors.steps.tabs.map((tab, index) => (
              <button key={tab} type="button" role="tab" aria-selected={index === 0}>
                {tab}
              </button>
            ))}
          </div>
          <p className="site-small">{connectors.steps.note}</p>
        </div>
        <ol className="site-steps">
          {connectors.steps.items.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="site-section">
        <h2>{connectors.say.title}</h2>
        <div className="site-say">
          {connectors.say.groups.map((group) => (
            <div key={group.title}>
              <h3>{group.title}</h3>
              {group.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="site-section site-pair">
        <div>
          <h2>{connectors.after.title}</h2>
          <p>{connectors.after.text}</p>
        </div>
        <div>
          <h2>{connectors.sees.title}</h2>
          <p>
            {connectors.sees.text} <a href="#">{connectors.sees.link}</a>
          </p>
        </div>
      </section>
    </Page>
  );
}

export function WhatsNew() {
  const { whatsNew } = copy;
  return (
    <Page>
      <section className="site-page-head">
        <h1>{whatsNew.title}</h1>
        <p className="site-lead">{whatsNew.text}</p>
        <Button size="lg" variant="primary">
          {whatsNew.button}
        </Button>
      </section>
      <section className="site-same">
        <h2>{whatsNew.same.title}</h2>
        <ul>
          {whatsNew.same.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
      <section className="site-section site-fresh">
        <div>
          <h2>{whatsNew.fresh.title}</h2>
          <Points items={whatsNew.fresh.items} />
        </div>
        <Capture name="phone-relate-answer" alt="A connection question on the phone with its answer shown, and why the two notes connect" />
      </section>
      <section className="site-section">
        <h2>{whatsNew.moved.title}</h2>
        <dl className="site-moved">
          {whatsNew.moved.rows.map((row) => (
            <div key={row.was}>
              <dt>{row.was}</dt>
              <dd>{row.now}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Page>
  );
}

export function Docs() {
  const { docs } = copy;
  return (
    <Page current={copy.nav.docs}>
      <PageHead title={docs.title} text={docs.text} />
      <div className="site-docs">
        {docs.groups.map((group) => (
          <section key={group.title}>
            <h2>{group.title}</h2>
            {group.items.map((item) => (
              <a key={item.title} href="#">
                <strong>{item.title}</strong>
                <span>{item.text}</span>
              </a>
            ))}
          </section>
        ))}
      </div>
    </Page>
  );
}

function DocsNav() {
  const { device } = useFrame();
  if (device === 'phone')
    return (
      <Button className="site-docs-menu">
        {copy.docs.title}: {copy.article.title}
      </Button>
    );
  return (
    <nav className="site-docs-nav">
      {copy.docs.groups.map((group) => (
        <div key={group.title}>
          <h2>{group.title}</h2>
          {group.items.map((item) => (
            <a key={item.title} href="#" aria-current={item.title === copy.article.title ? 'page' : undefined}>
              {item.title}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function Article() {
  const { article } = copy;
  return (
    <Page current={copy.nav.docs}>
      <div className="site-reading">
        <DocsNav />
        <article>
          <h1>{article.title}</h1>
          <p className="site-lead">{article.text}</p>
          <h2>{article.start.title}</h2>
          <p>{article.start.text}</p>
          <h2>{article.asks.title}</h2>
          <p>{article.asks.text}</p>
          <dl className="site-table">
            {article.asks.rows.map((row) => (
              <div key={row.kind}>
                <dt>
                  <span className="session-chip">{row.kind}</span>
                </dt>
                <dd>{row.text}</dd>
              </div>
            ))}
          </dl>
          <h2>{article.try.title}</h2>
          <p>{article.try.text}</p>
          <LiveSession />
          <h2>{article.rate.title}</h2>
          <p>{article.rate.text}</p>
          <Points items={article.rate.items.map((item) => ({ title: item.name, text: item.text }))} />
          <h2>{article.stop.title}</h2>
          <p>{article.stop.text}</p>
          <h2>{article.keys.title}</h2>
          <dl className="site-table site-keys">
            {article.keys.rows.map((row) => (
              <div key={row.key}>
                <dt>
                  <kbd>{row.key}</kbd>
                </dt>
                <dd>{row.text}</dd>
              </div>
            ))}
          </dl>
          <a href="#" className="site-next">
            {article.next}
          </a>
        </article>
      </div>
    </Page>
  );
}

export function Policy() {
  const { device } = useFrame();
  const { policy } = copy;
  const { section } = policy;
  return (
    <Page>
      <div className="site-reading">
        {device === 'desktop' && (
          <nav className="site-docs-nav">
            <div>
              {policy.contents.map((item) => (
                <a key={item} href="#">
                  {item}
                </a>
              ))}
            </div>
          </nav>
        )}
        <article>
          <h1>{policy.title}</h1>
          <p className="site-small">{policy.dates}</p>
          <p>{policy.intro}</p>
          <h2>{section.title}</h2>
          <h3>{section.part}</h3>
          <h4>{section.account.title}</h4>
          <p>{section.account.text}</p>
          <ul className="site-list">
            {section.account.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>{section.account.after}</p>
          <h4>{section.content.title}</h4>
          <p>{section.content.text}</p>
        </article>
      </div>
    </Page>
  );
}

/** Each page's drawing, by its id in screens.ts. */
export const pages: Record<string, ComponentType> = {
  home: Home,
  get: Get,
  connectors: Connectors,
  'whats-new': WhatsNew,
  docs: Docs,
  article: Article,
  policy: Policy,
};
