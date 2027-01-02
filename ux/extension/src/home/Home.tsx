import { LogoIcon } from 'webapp-v2/src/components/icons';
import './Home.css';

export function Home() {
  return (
    <>
      <header className="home-header">
        <LogoIcon className="home-logo" size={28} viewBox="-28 -11 156 156" strokeWidth="11" />
        <span className="home-name">Memory Lab</span>
        <a className="home-revise" href={`${import.meta.env.VITE_WEB_APP_URL}/revision`} target="_blank" rel="noreferrer">
          Revise
        </a>
      </header>
      <main />
    </>
  );
}
