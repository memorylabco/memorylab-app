import { act, fireEvent, renderRouter, screen, waitFor, within } from './test/router';
import { AppState, Platform, type AppStateStatus } from 'react-native';

import { network, secureStoreReads, speech } from './test/fakes';
import { signedIn } from './test/signedIn';

beforeEach(signedIn);
// jest-expo runs as iOS, and only Android downloads languages.
beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));
afterEach(() => jest.restoreAllMocks());

async function openLanguages() {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  await fireEvent.press(await screen.findByRole('button', { name: /^Dictation language/ }));
  expect(await screen.findByRole('header', { name: 'Dictation language' })).toBeVisible();
}

async function openCapture() {
  await renderRouter('./src/app', { initialUrl: '/capture' });
  await screen.findByRole('button', { name: 'Dictate' });
}

async function dictate() {
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  await waitFor(() => expect(speech.startedWith).toHaveLength(1));
}

test('dictation listens in English (US) until the user picks another language', async () => {
  await renderRouter('./src/app', { initialUrl: '/profile' });
  expect(within(await screen.findByRole('button', { name: /^Dictation language/ })).getByText('English (US)')).toBeVisible();
  await screen.unmount();

  await openCapture();

  expect(within(screen.getByRole('button', { name: 'Dictate' })).getByText('EN')).toBeVisible();
  await dictate();
  expect(speech.startedWith).toEqual([expect.objectContaining({ lang: 'en-US', requiresOnDeviceRecognition: true })]);
});

test('Profile lists the languages the phone recognises on the device, with the one in use picked', async () => {
  await openLanguages();

  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual([
    'English (UK)',
    'English (US)',
    'French (France)',
  ]);
  expect(screen.getByRole('radio', { name: 'English (US)' })).toBeChecked();
  expect(within(screen.getByRole('radio', { name: 'English (UK)' })).getByText('Not downloaded')).toBeVisible();
  expect(within(screen.getByRole('radio', { name: 'French (France)' })).queryByText('Not downloaded')).toBeNull();
});

test('every language a phone lists shows by name, and one the app has no name for by its code', async () => {
  speech.locales = ['en-AU', 'de-AT', 'cmn-Hans-CN', 'cmn-Hant-TW', 'yue-Hant-HK', 'es-419', 'pt-BR', 'hi-IN', 'ja_JP', 'sr-RS', 'ar', 'tlh-US'];
  await openLanguages();

  expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual([
    'Arabic',
    'Cantonese (Hong Kong)',
    'Chinese (China)',
    'Chinese (Taiwan)',
    'English (Australia)',
    'German (Austria)',
    'Hindi (India)',
    'Japanese (Japan)',
    'Portuguese (Brazil)',
    'Serbian (Serbia)',
    'Spanish (Latin America)',
    'tlh-US',
  ]);
});

test('a picked language is shown on Profile and the Dictate button, and dictation listens in it on the device, after a restart too', async () => {
  await openLanguages();

  await fireEvent.press(screen.getByRole('radio', { name: 'French (France)' }));
  expect(screen.getByRole('radio', { name: 'French (France)' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to profile' }));
  expect(within(await screen.findByRole('button', { name: /^Dictation language/ })).getByText('French (France)')).toBeVisible();
  await screen.unmount();

  await openCapture();
  network.offline = true;

  await waitFor(() => expect(within(screen.getByRole('button', { name: 'Dictate' })).getByText('FR')).toBeVisible());
  await dictate();
  expect(speech.startedWith).toEqual([expect.objectContaining({ lang: 'fr-FR', requiresOnDeviceRecognition: true })]);
  expect(screen.getByText('Listening… on-device')).toBeVisible();
});

test('picking a language the phone has not downloaded downloads it, and dictation then listens in it', async () => {
  await openLanguages();

  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));

  await waitFor(() => expect(within(screen.getByRole('radio', { name: 'English (UK)' })).queryByText('Not downloaded')).toBeNull());
  expect(screen.getByRole('radio', { name: 'English (UK)' })).toBeChecked();
  expect(speech.downloadsRequested).toEqual(['en-GB']);
  await screen.unmount();

  await openCapture();
  await dictate();
  expect(speech.startedWith).toEqual([expect.objectContaining({ lang: 'en-GB', requiresOnDeviceRecognition: true })]);
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each([
  ['download_scheduled', 'This phone will download English (UK), perhaps once it’s on Wi-Fi. Dictation can use it after that.'],
  ['opened_dialog', 'Download English (UK) in the window the phone opened. Dictation can use it after that.'],
] as const)('a download that finishes later (%s) says so, and dictation until then says what is missing', async (status, said) => {
  speech.download = status;
  await openLanguages();

  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(said);
  expect(screen.getByRole('radio', { name: 'English (UK)' })).toBeChecked();
  await screen.unmount();

  await openCapture();
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This phone hasn’t downloaded English (UK) for dictation yet. Pick it again in Profile, under Dictation language, to download it.',
  );
  expect(speech.listening).toBe(false);
});

test('a download finished in the phone’s window shows once the app is back in front, and the message goes', async () => {
  let onChange: ((state: AppStateStatus) => void) | undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    onChange = listener;
    return { remove: () => (onChange = undefined) };
  });
  speech.download = 'opened_dialog';
  await openLanguages();
  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));
  expect(await screen.findByRole('alert')).toBeVisible();

  speech.installed.push('en-GB');
  await act(async () => onChange?.('active'));

  await waitFor(() => expect(within(screen.getByRole('radio', { name: 'English (UK)' })).queryByText('Not downloaded')).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
});

test('dictation that cannot read the picked language from the phone says so and does not listen', async () => {
  await openLanguages();
  await fireEvent.press(screen.getByRole('radio', { name: 'French (France)' }));
  await screen.unmount();
  await openCapture();
  await waitFor(() => expect(within(screen.getByRole('button', { name: 'Dictate' })).getByText('FR')).toBeVisible());
  secureStoreReads.fail = true;

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t read the dictation language on this phone. Try again.');
  expect(speech.startedWith).toEqual([]);
});

test('picking a language again once its queued download has finished uses it without asking for another download', async () => {
  speech.download = 'download_scheduled';
  await openLanguages();
  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  speech.installed.push('en-GB');

  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));

  await waitFor(() => expect(within(screen.getByRole('radio', { name: 'English (UK)' })).queryByText('Not downloaded')).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(speech.downloadsRequested).toEqual(['en-GB']);
});

test('a language the phone could not read at first shows once a later read succeeds', async () => {
  secureStoreReads.failKey = 'dictationLanguage';
  await openCapture();
  expect(within(screen.getByRole('button', { name: 'Dictate' })).queryByText('EN')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  secureStoreReads.failKey = undefined;

  await dictate();
  await fireEvent.press(screen.getByRole('button', { name: 'Stop' }));

  expect(within(screen.getByRole('button', { name: 'Dictate' })).getByText('EN')).toBeVisible();
  expect(speech.startedWith).toEqual([expect.objectContaining({ lang: 'en-US' })]);
});

test('a second language tapped while the first is still being picked is ignored', async () => {
  await openLanguages();
  let release!: () => void;
  speech.localesHeld = new Promise((resolve) => {
    release = resolve;
  });

  await fireEvent.press(screen.getByRole('radio', { name: 'French (France)' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));
  await act(async () => release());

  await waitFor(() => expect(screen.getByRole('radio', { name: 'French (France)' })).toBeChecked());
  expect(screen.getByRole('radio', { name: 'English (UK)' })).not.toBeChecked();
  expect(speech.downloadsRequested).toEqual([]);
});

test('a language the phone cannot read is said on Profile and the picker, and picking one sets it', async () => {
  secureStoreReads.failKey = 'dictationLanguage';
  await renderRouter('./src/app', { initialUrl: '/profile' });
  expect(within(await screen.findByRole('button', { name: /^Dictation language/ })).getByText('Couldn’t read')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Dictation language/ }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Memory Lab couldn’t read the dictation language on this phone. Pick one to set it.');
  expect(screen.getAllByRole('radio').filter((radio) => radio.props.accessibilityState.checked)).toEqual([]);
  await fireEvent.press(screen.getByRole('radio', { name: 'French (France)' }));

  await waitFor(() => expect(screen.getByRole('radio', { name: 'French (France)' })).toBeChecked());
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a phone that can read neither its languages nor the one in use says so, and reads it again once back in front', async () => {
  const onChange = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    onChange.add(listener);
    return { remove: () => onChange.delete(listener) };
  });
  secureStoreReads.failKey = 'dictationLanguage';
  speech.locales = speech.installed = [];
  await openLanguages();
  expect(
    await screen.findByText('This phone can’t list the languages it recognises offline, and Memory Lab couldn’t read the dictation language on it.'),
  ).toBeVisible();

  secureStoreReads.failKey = undefined;
  await act(async () => onChange.forEach((listener) => listener('active')));

  expect(await screen.findByText('This phone can’t list the languages it recognises offline, so dictation stays in English (US).')).toBeVisible();
});

test('a download that fails says so and keeps the language in use', async () => {
  speech.download = 'fails';
  await openLanguages();

  await fireEvent.press(screen.getByRole('radio', { name: 'English (UK)' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This phone couldn’t download English (UK). Try again, or pick another language.',
  );
  expect(screen.getByRole('radio', { name: 'English (US)' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'English (UK)' })).not.toBeChecked();
});

test.each([
  ['lists no languages', () => (speech.locales = speech.installed = [])],
  ['cannot list its languages', () => (speech.localesFail = true)],
])('a phone that %s says dictation stays in the language in use', async (_, phone) => {
  phone();

  await openLanguages();

  expect(await screen.findByText('This phone can’t list the languages it recognises offline, so dictation stays in English (US).')).toBeVisible();
  expect(screen.queryAllByRole('radio')).toEqual([]);
});

test('a phone without on-device recognition says dictation is off and does not listen', async () => {
  speech.onDevice = false;
  await openCapture();

  await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('This phone can’t recognise speech offline, so dictation is off.');
  expect(speech.startedWith).toEqual([]);
});

describe('on an iPhone or iPad', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'ios'));

  async function pickFrench() {
    await openLanguages();
    await fireEvent.press(screen.getByRole('radio', { name: 'French (France)' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'French (France)' })).toBeChecked());
    await screen.unmount();
  }

  test('Profile lists only the languages the phone recognises on the device', async () => {
    speech.serverOnly = ['en-GB'];

    await openLanguages();

    expect(screen.getAllByRole('radio').map((radio) => radio.props.accessibilityLabel)).toEqual(['English (US)', 'French (France)']);
  });

  test('dictation in a picked language the phone no longer recognises on the device names it, points to Profile and does not listen', async () => {
    await pickFrench();
    speech.serverOnly = ['fr-FR'];
    await openCapture();
    await waitFor(() => expect(within(screen.getByRole('button', { name: 'Dictate' })).getByText('FR')).toBeVisible());

    await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This phone can’t recognise French (France) offline, so dictation is off. Pick another language in Profile, under Dictation language.',
    );
    expect(speech.startedWith).toEqual([]);
  });

  test('dictation listens on the device in a language the phone recognises there, though not in the phone’s own language', async () => {
    speech.serverOnly = ['en-US'];
    await pickFrench();
    await openCapture();
    await waitFor(() => expect(within(screen.getByRole('button', { name: 'Dictate' })).getByText('FR')).toBeVisible());

    await dictate();

    expect(speech.startedWith).toEqual([expect.objectContaining({ lang: 'fr-FR', requiresOnDeviceRecognition: true })]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('dictation in a language the phone can’t recognise on the device says so without asking for the microphone', async () => {
    speech.serverOnly = ['en-US'];
    await openCapture();

    await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This phone can’t recognise English (US) offline, so dictation is off. Pick another language in Profile, under Dictation language.',
    );
    expect(speech.permissionRequests).toBe(0);
    expect(speech.startedWith).toEqual([]);
  });

  test('dictation in a language the phone recognises on the device asks for the microphone, then listens', async () => {
    let answer!: () => void;
    speech.permissionHeld = new Promise((resolve) => {
      answer = resolve;
    });
    await openCapture();

    await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(speech.permissionRequests).toBe(1));
    expect(speech.startedWith).toEqual([]);
    await act(async () => answer());

    await waitFor(() => expect(screen.getByText('Listening… on-device')).toBeVisible());
    expect(speech.startedWith).toEqual([expect.objectContaining({ lang: 'en-US', requiresOnDeviceRecognition: true })]);
  });

  test('closing capture while the phone checks the language neither asks for the microphone nor starts it', async () => {
    let answer!: () => void;
    speech.onDeviceCheckHeld = new Promise((resolve) => {
      answer = resolve;
    });
    await openCapture();

    await fireEvent.press(screen.getByRole('button', { name: 'Dictate' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await act(async () => answer());

    expect(speech.permissionRequests).toBe(0);
    expect(speech.startedWith).toEqual([]);
    expect(speech.listening).toBe(false);
  });
});
