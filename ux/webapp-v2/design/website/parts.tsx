import { createContext, useContext, type ReactNode } from 'react';
import { Button } from '../../src/components/Button';
import { copy } from './copy';

export type Device = 'desktop' | 'phone';
export type Theme = 'light' | 'dark';

const FrameContext = createContext<{ device: Device; theme: Theme }>({ device: 'desktop', theme: 'light' });
export const FrameProvider = FrameContext.Provider;
export const useFrame = () => useContext(FrameContext);

const captures = import.meta.glob<string>('./captures/*.png', { eager: true, query: '?url', import: 'default' });

/** A screen of the web or phone app, in the page's theme. */
export function Capture({ name, alt, className = '' }: { name: string; alt: string; className?: string }) {
  const { theme } = useFrame();
  const kind = name.startsWith('phone-') ? 'phone' : 'web';
  return (
    <span className={`site-capture site-capture-${kind} ${className}`}>
      <img src={captures[`./captures/${name}-${theme}.png`]} alt={alt} />
    </span>
  );
}

export function Logo() {
  return (
    <span className="site-logo">
      <span className="site-logo-mark">
        <svg width="24" height="24" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
          <path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
          <path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
        </svg>
      </span>
      Memory Lab
    </span>
  );
}

/** On a computer the browser comes first; on a phone, the two stores do. */
export function GetButtons({ onDark = false }: { onDark?: boolean }) {
  const { device } = useFrame();
  return (
    <div className="site-get" data-on-dark={onDark || undefined}>
      {device === 'desktop' && (
        <Button size="lg" variant={onDark ? 'accent' : 'primary'}>
          {copy.get.web}
        </Button>
      )}
      <Button size="lg" variant={device === 'phone' ? (onDark ? 'accent' : 'primary') : 'secondary'}>
        {copy.get.ios}
      </Button>
      <Button size="lg" variant={device === 'phone' ? (onDark ? 'accent' : 'primary') : 'secondary'}>
        {copy.get.android}
      </Button>
    </div>
  );
}

function Header({ current }: { current?: string }) {
  const { device } = useFrame();
  const { nav } = copy;
  return (
    <header className="site-header">
      <Logo />
      {device === 'desktop' ? (
        <nav className="site-nav">
          {[nav.how, nav.chats, nav.docs].map((link) => (
            <a key={link} href="#" aria-current={link === current ? 'page' : undefined}>
              {link}
            </a>
          ))}
          <span className="site-nav-end">
            <a href="#">{nav.signIn}</a>
            <Button variant="primary">{nav.get}</Button>
          </span>
        </nav>
      ) : (
        <span className="site-nav-end">
          <Button variant="primary" size="sm">
            {nav.get}
          </Button>
          <Button iconOnly variant="ghost" aria-label={nav.menu}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </Button>
        </span>
      )}
    </header>
  );
}

function Footer() {
  const { footer } = copy;
  return (
    <footer className="site-footer">
      <div className="site-footer-brand">
        <Logo />
        <p>{footer.line}</p>
      </div>
      {footer.groups.map((group) => (
        <div key={group.title} className="site-footer-group">
          <h2>{group.title}</h2>
          {group.links.map((link) => (
            <a key={link} href="#">
              {link}
            </a>
          ))}
        </div>
      ))}
      <p className="site-footer-legal">{footer.legal}</p>
    </footer>
  );
}

export function Page({ current, children }: { current?: string; children: ReactNode }) {
  const { device } = useFrame();
  return (
    <div className="site" data-device={device}>
      <Header current={current} />
      <main>{children}</main>
      <Footer />
    </div>
  );
}

export function Points({ items }: { items: readonly { title: string; text: string }[] }) {
  return (
    <dl className="site-points">
      {items.map((item) => (
        <div key={item.title}>
          <dt>{item.title}</dt>
          <dd>{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}
