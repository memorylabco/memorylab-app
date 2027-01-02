import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';
import { setUpVideo } from './video';

const YOUTUBE = 'https://www.youtube-nocookie.com';

const homePage = () => {
  const { window } = new JSDOM(readFileSync(new URL('../../../dist/index.html', import.meta.url), 'utf8'), {
    url: 'https://www.memorylab.co/',
  });
  window.matchMedia = () => ({ matches: false }) as MediaQueryList;
  const doc = window.document;
  setUpVideo(doc);
  const play = doc.querySelector<HTMLElement>('button[aria-label^="Play video"]')!;
  return {
    play,
    isPlayShown: () => window.getComputedStyle(play).display !== 'none',
    player: () => doc.querySelector('iframe'),
    addresses: () => [...doc.querySelectorAll('iframe, script[src]')].map((el) => new URL((el as HTMLIFrameElement).src).origin),
    playerSays: (data: unknown, origin = YOUTUBE) =>
      window.dispatchEvent(
        new window.MessageEvent('message', { data: JSON.stringify(data), origin, source: doc.querySelector('iframe')!.contentWindow }),
      ),
  };
};

test('nothing is loaded from YouTube until the video is played', () => {
  const page = homePage();
  expect(page.addresses().filter((origin) => /youtube/.test(origin))).toEqual([]);
});

test('pressing play plays the video from YouTube’s no-cookie address, in place of the picture', () => {
  const page = homePage();
  page.play.click();
  const address = new URL(page.player()!.src);
  expect(address.origin).toBe(YOUTUBE);
  expect(address.pathname).toBe('/embed/CQHEqzksIBs');
  expect(address.searchParams.get('autoplay')).toBe('1');
  expect(page.player()!.allow).toContain('autoplay');
  expect(page.addresses().filter((origin) => /youtube/.test(origin))).toEqual([YOUTUBE]);
  expect(page.isPlayShown()).toBe(false);
});

test('when the video ends the picture comes back, and it can be played again', () => {
  const page = homePage();
  page.play.click();
  page.playerSays({ event: 'infoDelivery', info: { playerState: 1 } });
  expect(page.isPlayShown()).toBe(false);
  page.playerSays({ event: 'infoDelivery', info: { playerState: 0 } });
  expect(page.player()).toBeNull();
  expect(page.isPlayShown()).toBe(true);
  page.play.click();
  expect(page.player()).not.toBeNull();
});
