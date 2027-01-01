import type { FirebaseAuth, SignedInUser } from '../auth/services';

type Account = { id: string; email: string };
type Link = { email: string; state: 'unused' | 'used' | 'expired' };

// The Firebase project: its accounts and the tokens and links it has issued, shared by every Auth instance on it.
class Project {
  accounts = new Map<string, Account>();
  customTokens = new Map<string, Account>();
  links = new Map<string, Link>();
  idTokens = new Map<string, Account>();
  private counter = 0;

  next(prefix: string) {
    return `${prefix}-${++this.counter}`;
  }

  account(email: string): Account {
    let account = this.accounts.get(email);
    if (!account) {
      account = { id: this.next('uid'), email };
      this.accounts.set(email, account);
    }
    return account;
  }
}

const failure = (code: string) => Object.assign(new Error(code), { code });

// Firebase Auth in memory. A session is restored only once the test calls restore(), as the real one reads IndexedDB.
export class FakeFirebase implements FirebaseAuth {
  private current: Account | null = null;
  private restored = false;
  private listeners = new Set<(user: SignedInUser | null) => void>();
  private readonly synchronous: boolean;

  constructor(
    options: { signedInAs?: string; restoreNow?: boolean; restoredBeforeSubscribing?: boolean } = {},
    private readonly project = new Project(),
  ) {
    if (options.signedInAs) this.current = project.account(options.signedInAs);
    this.synchronous = options.restoredBeforeSubscribing ?? false;
    if (this.synchronous) this.restored = true;
    else if (options.restoreNow ?? true) queueMicrotask(() => this.restore());
  }

  restore() {
    if (this.restored) return;
    this.restored = true;
    this.emit();
  }

  // Another Auth instance on the same project, with a session of its own.
  separate(options: ConstructorParameters<typeof FakeFirebase>[0] = {}) {
    return new FakeFirebase(options, this.project);
  }

  // What the content API's Google or Apple callback puts in the return URL's hash.
  issueCustomToken(email: string) {
    const token = this.project.next('custom');
    this.project.customTokens.set(token, this.project.account(email));
    return token;
  }

  // The URL an emailed sign-in link lands on, as Firebase appends its parameters to the continue URL.
  issueEmailLink(email: string, continueUrl: string, state: Link['state'] = 'unused') {
    const oobCode = this.project.next('oob');
    this.project.links.set(oobCode, { email, state });
    const url = new URL(continueUrl);
    url.searchParams.set('apiKey', 'fake-key');
    url.searchParams.set('oobCode', oobCode);
    url.searchParams.set('mode', 'signIn');
    return url.toString();
  }

  // The account a Firebase ID token belongs to, as the content API's Firebase Admin check finds it.
  verifyIdToken(token: string) {
    return this.project.idTokens.get(token);
  }

  get signedIn() {
    return this.current?.email ?? null;
  }

  onUserChanged(listener: (user: SignedInUser | null) => void) {
    this.listeners.add(listener);
    if (this.synchronous) listener(this.user());
    else if (this.restored) queueMicrotask(() => this.listeners.has(listener) && listener(this.user()));
    return () => {
      this.listeners.delete(listener);
    };
  }

  async signInWithCustomToken(token: string) {
    const account = this.project.customTokens.get(token);
    if (!account) throw failure('auth/invalid-custom-token');
    return this.signIn(account);
  }

  isEmailLink(url: string) {
    const params = new URL(url).searchParams;
    return params.get('mode') === 'signIn' && params.has('oobCode');
  }

  async signInWithEmailLink(email: string, url: string) {
    const link = this.project.links.get(new URL(url).searchParams.get('oobCode') ?? '');
    if (!link) throw failure('auth/invalid-action-code');
    if (link.state === 'expired') throw failure('auth/expired-action-code');
    if (link.state === 'used') throw failure('auth/invalid-action-code');
    if (link.email !== email) throw failure('auth/invalid-email');
    link.state = 'used';
    return this.signIn(this.project.account(email));
  }

  async signOut() {
    this.current = null;
    this.emit();
  }

  private signIn(account: Account) {
    this.current = account;
    this.restored = true;
    this.emit();
    return this.user()!;
  }

  private user(): SignedInUser | null {
    const account = this.current;
    if (!account) return null;
    return {
      id: account.id,
      email: account.email,
      idToken: async () => {
        const token = this.project.next('id-token');
        this.project.idTokens.set(token, account);
        return token;
      },
    };
  }

  private emit() {
    const user = this.user();
    for (const listener of this.listeners) listener(user);
  }
}
