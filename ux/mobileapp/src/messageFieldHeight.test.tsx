import { type Database } from '@memorylab/storage';
import { content } from '@memorylab/storage/schema';
import { useLayoutEffect, useRef, type Ref } from 'react';
import type { TextInputInstance, TextInputProps } from 'react-native';

import { openAppDatabase } from './storage/appDatabase';
import { acceptIdToken, network, speech } from './test/fakes';
import { act, configure, fireEvent, renderRouter, screen, waitFor } from './test/router';
import { signedIn } from './test/signedIn';

// Storage and the agent do their real work here, which a busy machine slows.
configure({ asyncUtilTimeout: 10_000 });
jest.setTimeout(30_000);

const LONG = 'one\ntwo\nthree';

// The module itself, as an import is a copy whose parts can't be replaced for the app.
const ReactNative = require('react-native') as typeof import('react-native');

let db: Database;
// How many lines tall the message field was last laid out.
let tall: number;

const linesOf = (text: string) => text.split('\n').length;
const RealTextInput = ReactNative.TextInput;

/**
 * A field as iOS lays it out: for what is typed at once, but for text the app gives it, for the text it held until
 * then. It is laid out again only once one of its props changes.
 */
function IosTextInput({ ref, ...props }: TextInputProps & { ref?: Ref<TextInputInstance> }) {
  const held = useRef(props.value ?? '');
  const laidOutFor = useRef('');
  const look = JSON.stringify(props);
  useLayoutEffect(() => {
    if (look === laidOutFor.current) return;
    laidOutFor.current = look;
    if (props.accessibilityLabel === 'Message') tall = props.multiline ? linesOf(held.current) : 1;
    held.current = props.value ?? '';
  });
  return (
    <RealTextInput
      {...props}
      ref={ref}
      onChangeText={(text) => {
        held.current = text;
        props.onChangeText?.(text);
      }}
    />
  );
}

beforeEach(async () => {
  jest.spyOn(ReactNative as unknown as { TextInput: object }, 'TextInput', 'get').mockReturnValue(IosTextInput);
  acceptIdToken('stored-id-token');
  db = await openAppDatabase();
  db.delete(content).run();
  await signedIn();
  network.model = () => '';
  network.agent = () => ({ tokens: ['Heard.'] });
  await renderRouter('./src/app', { initialUrl: '/study-ai' });
  jest.useRealTimers();
});

afterEach(() => jest.restoreAllMocks());

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const field = () => screen.getByLabelText('Message');

test('the message field grows with what is typed, and is one line tall again once it is sent', async () => {
  await fireEvent.changeText(field(), LONG);
  expect(tall).toBe(3);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());

  await press('Send');

  expect(field()).toHaveDisplayValue('');
  await waitFor(() => expect(tall).toBe(1));
  await screen.findByText('Heard.');
  expect(tall).toBe(1);
});

test('the message field grows with what is dictated', async () => {
  await press('Dictate');
  await waitFor(() => expect(speech.listening).toBe(true));
  await act(async () => speech.say(LONG, true));
  await press('Stop');

  await waitFor(() => expect(field()).toHaveDisplayValue(LONG));
  await waitFor(() => expect(tall).toBe(3));
});
