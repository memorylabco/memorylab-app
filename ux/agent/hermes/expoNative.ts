// Stands in for the native half of the Expo modules the agent reaches: expo-crypto's and expo/fetch's.
const { installExpoGlobalPolyfill } = require('expo-modules-core/src/polyfill/dangerous-internal') as { installExpoGlobalPolyfill(): void };

export type NativeReply = {
  status: number;
  body: Uint8Array[];
  /** Leaves the reply open after its last chunk, until the request is cancelled. */
  hold?: boolean;
};
type Answer = (url: string, init: { method?: string }, body: string) => NativeReply;

type Expo = {
  modules: Record<string, object>;
  SharedObject: new () => { emit(event: string, ...values: unknown[]): void };
};
const scope = globalThis as unknown as { expo: Expo; __randomness?: object };

let answer: Answer = (url) => {
  throw new Error(`Nothing answers ${url}`);
};
/** Answers every later request, as the content API would. */
export const answerRequests = (next: Answer) => (answer = next);

installExpoGlobalPolyfill();

class NativeResponse extends scope.expo.SharedObject {
  reply: NativeReply = { status: 0, body: [] };
  url = '';
  cancelled = false;
  redirected = false;
  _rawHeaders: [string, string][] = [];

  get status() {
    return this.reply.status;
  }
  get statusText() {
    return '';
  }
  async startStreaming() {
    const send = (index: number) => {
      if (this.cancelled) return;
      if (index < this.reply.body.length) this.emit('didReceiveResponseData', this.reply.body[index]);
      else if (this.reply.hold) return;
      else return this.emit('didComplete');
      setTimeout(() => send(index + 1), 1);
    };
    setTimeout(() => send(0), 1);
    return null;
  }
  cancelStreaming() {
    this.cancelled = true;
  }
  async arrayBuffer() {
    const bytes = new Uint8Array(this.reply.body.flatMap((chunk) => [...chunk]));
    return bytes.buffer;
  }
  async text() {
    return new TextDecoder().decode(await this.arrayBuffer());
  }
}

class NativeRequest extends scope.expo.SharedObject {
  constructor(readonly response: NativeResponse) {
    super();
  }
  async start(url: string, init: { method?: string }, body: Uint8Array | null) {
    this.response.url = url;
    this.response.reply = answer(url, init, body ? new TextDecoder().decode(body) : '');
    return this.response;
  }
  cancel() {
    this.response.cancelled = true;
  }
}

scope.expo.modules.ExpoFetchModule = { NativeRequest, NativeResponse };
scope.expo.modules.ExpoAsset = {};
scope.expo.modules.ExpoCryptoAES = { EncryptionKey: scope.expo.SharedObject, SealedData: scope.expo.SharedObject };
scope.expo.modules.ExpoCrypto = scope.__randomness!;
delete scope.__randomness;
