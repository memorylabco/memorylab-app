export function setUpVideo(doc: Document) {
  const win = doc.defaultView!;
  const frame = doc.getElementById('video-frame');
  const overlay = doc.getElementById('video-overlay');
  const target = doc.getElementById('video-player');
  let player: any = null;

  function initPlayer() {
    const YT = (win as any).YT;
    player = new YT.Player(target, {
      videoId: frame?.dataset.videoId,
      playerVars: { controls: 1, rel: 0, modestbranding: 1, fs: 1 },
      events: {
        onStateChange: (event: any) => {
          if (event.data === YT.PlayerState.ENDED && overlay) {
            player.seekTo(0);
            player.pauseVideo();
            overlay.style.display = 'flex';
          }
        },
      },
    });
  }

  if (frame && overlay && target) {
    if ((win as any).YT && (win as any).YT.Player) {
      initPlayer();
    } else {
      if (!doc.getElementById('yt-iframe-api')) {
        const script = doc.createElement('script');
        script.id = 'yt-iframe-api';
        script.src = 'https://www.youtube.com/iframe_api';
        doc.head.appendChild(script);
      }
      (win as any).onYouTubeIframeAPIReady = initPlayer;
    }

    overlay.addEventListener('click', () => {
      overlay.style.display = 'none';
      player?.playVideo();

      if (win.matchMedia('(max-width: 768px)').matches) {
        const iframe = player?.getIframe();
        const requestFs = iframe?.requestFullscreen || iframe?.webkitRequestFullscreen;
        requestFs?.call(iframe);
      }
    });
  }
}
