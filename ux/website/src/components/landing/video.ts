const YOUTUBE = 'https://www.youtube-nocookie.com';
const ENDED = 0;

const playerState = (message: unknown) => {
  try {
    return JSON.parse(String(message))?.info?.playerState;
  } catch {
    return undefined;
  }
};

/** Loads the player only once play is pressed, so opening the page contacts YouTube for nothing. */
export function setUpVideo(doc: Document) {
  const win = doc.defaultView!;
  const frame = doc.getElementById('video-frame');
  const overlay = doc.getElementById('video-overlay');
  const slot = doc.getElementById('video-player');
  if (!frame || !overlay || !slot) return;

  let player: HTMLIFrameElement | undefined;

  overlay.addEventListener('click', () => {
    const options = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', enablejsapi: '1', origin: win.location.origin });
    const iframe = doc.createElement('iframe');
    iframe.src = `${YOUTUBE}/embed/${frame.dataset.videoId}?${options}`;
    iframe.title = 'How Memory Lab works';
    iframe.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    iframe.allowFullscreen = true;
    // The player reports its state only to a page that says it is listening.
    iframe.addEventListener('load', () => iframe.contentWindow?.postMessage(JSON.stringify({ event: 'listening' }), YOUTUBE));
    slot.replaceChildren(iframe);
    player = iframe;
    overlay.style.display = 'none';
    iframe.focus();

    if (win.matchMedia('(max-width: 768px)').matches) {
      const requestFullscreen = iframe.requestFullscreen ?? (iframe as any).webkitRequestFullscreen;
      requestFullscreen?.call(iframe)?.catch?.(() => {});
    }
  });

  win.addEventListener('message', (event) => {
    if (!player || event.origin !== YOUTUBE || event.source !== player.contentWindow) return;
    if (playerState(event.data) !== ENDED) return;
    if (doc.fullscreenElement) void doc.exitFullscreen();
    player.remove();
    player = undefined;
    overlay.style.display = 'flex';
  });
}
