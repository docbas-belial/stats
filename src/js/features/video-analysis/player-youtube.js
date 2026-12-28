import { toast } from '../../../shared/ui/ui.js';
import { fmtTime } from './constants.js';

export function createYouTubeBridge(ctx) {
  const { $, state: vaState, updatePlayButtonUI } = ctx;
  let ytPlayer = null;

  function hideErrorOverlay() {
    $('va-yt-error-overlay')?.classList.add('hidden');
  }

  function showErrorOverlay(code, videoId) {
    const overlay = $('va-yt-error-overlay');
    if (!overlay) return;
    const isEmbedBlocked = code === 101 || code === 150;
    const isMissing = code === 100;
    $('va-yt-err-title').textContent = isEmbedBlocked
      ? 'Embedding Disabled by Video Owner'
      : isMissing
        ? 'Video Unavailable or Private'
        : 'YouTube Playback Error';
    $('va-yt-err-desc').textContent = isEmbedBlocked
      ? 'YouTube blocked playback on external sites for this video. Download it locally with yt-dlp and open it via Local File to edit and export clips in-app.'
      : isMissing
        ? 'This YouTube video is private, removed, or unavailable. Try another link or open a local video file.'
        : `YouTube player reported error code ${code}. Try another link or open a local video file.`;
    overlay.dataset.videoId = videoId || vaState.youtubeId || '';
    overlay.classList.remove('hidden');
    toast(
      isEmbedBlocked
        ? 'YouTube blocked embedding for this video. Use Local File or another video.'
        : 'YouTube video could not be played.',
      'error',
    );
  }

  function syncDuration(player) {
    const dur = player && typeof player.getDuration === 'function' ? player.getDuration() : 0;
    if (dur && dur > 0 && Math.abs(dur - vaState.duration) > 0.5) {
      vaState.duration = dur;
      $('va-time-tot').textContent = fmtTime(dur);
      ctx.renderTimelineTicks?.();
      ctx.renderTimelineMarkers?.();
      ctx.updateRangeUI?.();
    }
  }

  function createPlayer(videoId) {
    if (!window.YT || !window.YT.Player) return;
    if (vaState.localObjectUrl) {
      URL.revokeObjectURL(vaState.localObjectUrl);
      vaState.localObjectUrl = null;
    }
    if (ytPlayer && typeof ytPlayer.destroy === 'function') {
      try { ytPlayer.destroy(); } catch { /* ignore */ }
    }
    ytPlayer = new window.YT.Player('va-yt-player', {
      videoId,
      playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
      events: {
        onReady: (e) => {
          syncDuration(e.target);
          e.target.setPlaybackRate(vaState.playbackRate);
          if (vaState.isMuted) e.target.mute();
          else e.target.unMute();
        },
        onStateChange: (e) => {
          syncDuration(e.target);
          if (e.data === window.YT.PlayerState.PLAYING) {
            vaState.isPlaying = true;
          } else if (e.data === window.YT.PlayerState.PAUSED || e.data === window.YT.PlayerState.ENDED) {
            vaState.isPlaying = false;
          }
          updatePlayButtonUI();
        },
        onError: (e) => {
          vaState.isPlaying = false;
          updatePlayButtonUI();
          showErrorOverlay(e.data, videoId);
        },
      },
    });
  }

  function loadVideo(videoId, applyMuteState) {
    if (window.YT && window.YT.Player) {
      if (ytPlayer && typeof ytPlayer.loadVideoById === 'function') {
        ytPlayer.loadVideoById(videoId);
        applyMuteState();
      } else {
        createPlayer(videoId);
      }
      return;
    }
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      if (document.getElementById('va-yt-player')) createPlayer(videoId);
    };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }

  return {
    hideErrorOverlay,
    loadVideo,
    getCurrentTime: () => (ytPlayer && typeof ytPlayer.getCurrentTime === 'function' ? ytPlayer.getCurrentTime() : null),
    seekTo: (target) => {
      if (ytPlayer && typeof ytPlayer.seekTo === 'function') ytPlayer.seekTo(target, true);
    },
    play: () => {
      if (ytPlayer && typeof ytPlayer.playVideo === 'function') {
        try { ytPlayer.playVideo(); } catch { /* ignore */ }
      }
    },
    pause: () => {
      if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
        try { ytPlayer.pauseVideo(); } catch { /* ignore */ }
      }
    },
    canTogglePlay: () => Boolean(ytPlayer && typeof ytPlayer.getPlayerState === 'function'),
    setPlaybackRate: (rate) => {
      if (ytPlayer && typeof ytPlayer.setPlaybackRate === 'function') ytPlayer.setPlaybackRate(rate);
    },
    applyMute: (isMuted) => {
      if (!ytPlayer) return;
      try {
        if (isMuted && typeof ytPlayer.mute === 'function') ytPlayer.mute();
        else if (!isMuted && typeof ytPlayer.unMute === 'function') ytPlayer.unMute();
      } catch { /* ignore */ }
    },
    destroy: () => {
      if (ytPlayer && typeof ytPlayer.destroy === 'function') {
        try { ytPlayer.destroy(); } catch { /* ignore */ }
      }
    },
  };
}
