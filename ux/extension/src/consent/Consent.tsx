import { Button } from 'webapp-v2/src/components/Button';
import { agree, agreeAndSignIn } from './agreement';
import './Consent.css';

/** Says what saving sends, and asks the person to agree, and to sign in where they haven't. */
export function Consent({ signedIn }: { signedIn: boolean }) {
  return (
    <div className="consent">
      <p>
        When you save, the text you select, about a paragraph on either side, and the page’s title and address go to Memory Lab, and its AI
        writes your note and its exercise from them. Notes you write yourself are sent too, and AI drafts their exercise. When you ask for
        key ideas, the page’s text is sent. While the panel is open, it sees what you select on that tab, or on every tab if you turn that
        on, and sends it only when you save.{' '}
        <a href="https://www.memorylab.co/privacy-policy" target="_blank" rel="noreferrer">
          Privacy policy
        </a>
      </p>
      <Button variant="primary" size="lg" onClick={() => void (signedIn ? agree() : agreeAndSignIn())}>
        {signedIn ? 'Agree' : 'Agree and sign up to start saving'}
      </Button>
      {!signedIn && (
        <button className="consent-sign-in" onClick={() => void agreeAndSignIn()}>
          I have an account: agree and sign in
        </button>
      )}
    </div>
  );
}
