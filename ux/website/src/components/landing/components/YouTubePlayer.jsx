import { useEffect, useRef, useState } from 'react';
import { Box, Typography } from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';

const VIDEO_ID = 'L_0RcpdQBa4';

const YouTubePlayer = () => {
  const containerRef = useRef(null);
  const playerRef = useRef(null);
  const [showOverlay, setShowOverlay] = useState(true);

  useEffect(() => {
    const initPlayer = () => {
      playerRef.current = new window.YT.Player(containerRef.current, {
        videoId: VIDEO_ID,
        playerVars: {
          controls: 0,
          rel: 0,
          modestbranding: 1,
          fs: 1,
        },
        events: {
          onStateChange: (event) => {
            if (event.data === window.YT.PlayerState.ENDED) {
              playerRef.current.seekTo(0);
              playerRef.current.pauseVideo();
              setShowOverlay(true);
            }
          },
        },
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      if (!document.getElementById('yt-iframe-api')) {
        const script = document.createElement('script');
        script.id = 'yt-iframe-api';
        script.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(script);
      }
      window.onYouTubeIframeAPIReady = initPlayer;
    }

    return () => {
      if (playerRef.current) {
        playerRef.current.destroy();
        playerRef.current = null;
      }
    };
  }, []);

  const handlePlay = () => {
    setShowOverlay(false);
    playerRef.current?.playVideo();

    if (window.matchMedia('(max-width: 768px)').matches) {
      const iframe = playerRef.current?.getIframe();
      const requestFs = iframe?.requestFullscreen || iframe?.webkitRequestFullscreen;
      requestFs?.call(iframe);
    }
  };

  return (
    <Box sx={{
      borderRadius: '16px',
      overflow: 'hidden',
      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.2)',
      position: 'relative',
      paddingTop: '56.25%',
    }}>
      {/* YouTube player target */}
      <Box
        ref={containerRef}
        sx={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
        }}
      />

      {/* Overlay */}
      {showOverlay && (
        <Box
          onClick={handlePlay}
          sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            backgroundImage: `url(https://img.youtube.com/vi/${VIDEO_ID}/maxresdefault.jpg)`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            '&::before': {
              content: '""',
              position: 'absolute',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.45)',
            },
            '&:hover .play-btn': {
              transform: 'scale(1.08)',
            },
          }}
        >
          {/* Play button */}
          <Box
            className="play-btn"
            sx={{
              position: 'relative',
              width: 72,
              height: 72,
              borderRadius: '50%',
              backgroundColor: 'primary.main',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              mb: 2,
              transition: 'transform 0.2s ease',
              boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
            }}
          >
            <PlayArrowIcon sx={{ fontSize: '2.5rem', color: 'white' }} />
          </Box>

          {/* Text */}
          <Typography
            variant="h6"
            sx={{
              position: 'relative',
              color: 'white',
              fontWeight: 600,
              letterSpacing: '0.02em',
              textShadow: '0 2px 8px rgba(0,0,0,0.5)',
            }}
          >
            See how it works
          </Typography>
        </Box>
      )}
    </Box>
  );
};

export default YouTubePlayer;
