(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CaptionPiPMedia = api;
})(globalThis, () => {
  const PLAYBACK_RATES = Object.freeze([1, 1.25, 1.5, 2, 2.5, 3, 5]);

  const nextPlaybackRate = (currentRate) => {
    const index = PLAYBACK_RATES.indexOf(Number(currentRate));
    return PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length];
  };

  const adjustVolume = (video, direction) => {
    const next = Math.min(1, Math.max(0, video.volume + Math.sign(direction) * 0.05));
    video.volume = Math.round(next * 100) / 100;
    return video.volume;
  };

  const seekVideo = (video, seconds) => {
    const target = Math.max(0, video.currentTime + seconds);
    video.currentTime = Number.isFinite(video.duration) ? Math.min(target, video.duration) : target;
    return video.currentTime;
  };

  const getVisibleText = (root, selector) => {
    const visibility = { visibilityProperty: true, opacityProperty: true };
    if (!root?.checkVisibility(visibility)) return '';
    return Array.from(root.querySelectorAll(selector))
      .filter((line) => line.checkVisibility(visibility))
      .map((line) => line.textContent.trim())
      .join('\n');
  };

  const createTransientStatus = (status, view) => {
    let timer;
    return (message) => {
      if (timer !== undefined) view.clearTimeout(timer);
      status.textContent = message;
      if (!message) {
        timer = undefined;
        return;
      }
      timer = view.setTimeout(() => {
        status.textContent = '';
        timer = undefined;
      }, 2500);
    };
  };

  const togglePlayback = async (video, onError) => {
    try {
      if (video.paused) await video.play();
      else video.pause();
    } catch (error) {
      onError(error);
    }
  };

  const findFirstAvailable = (elements) => {
    const candidates = Array.from(elements).filter((element) =>
      element.isConnected && !element.disabled && element.getAttribute?.('aria-disabled') !== 'true');
    return candidates.find((element) =>
      element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) ??
      candidates.find((element) => element.checkVisibility({ visibilityProperty: true }));
  };

  const moveElementToDocument = (element, targetDocument, target) => {
    const marker = element.ownerDocument.createComment('captionpip-control');
    element.before(marker);
    try {
      target.append(targetDocument.adoptNode(element));
    } catch (error) {
      if (marker.isConnected) marker.replaceWith(element);
      throw error;
    }

    let restored = false;
    return () => {
      if (restored) return;
      restored = true;
      if (marker.isConnected) marker.replaceWith(element);
      else element.remove();
    };
  };

  const clickFirstAvailable = (elements) => {
    const target = findFirstAvailable(elements);
    if (!target) return false;
    target.click();
    return true;
  };

  const navigateYouTubePlayer = (player, direction, video) => {
    const method = direction === 'previous' ? 'previousVideo' : direction === 'next' ? 'nextVideo' : null;
    if (!method || !player || typeof player[method] !== 'function') return false;
    if (direction === 'previous' && typeof player.getPlaylist === 'function') {
      const playlist = player.getPlaylist();
      if (!Array.isArray(playlist) || playlist.length < 2) {
        if (!video) return false;
        video.currentTime = 0;
        return true;
      }
    }
    player[method]();
    return true;
  };

  const createVolumeBoostController = (window, pageOrigin) => {
    const sources = new WeakSet();
    let context;
    let gain;
    let video;
    let percent = 100;

    const connect = async (target) => {
      if (!target?.currentSrc || target.mediaKeys != null ||
          new window.URL(target.currentSrc, pageOrigin).origin !== pageOrigin ||
          typeof window.AudioContext !== 'function') {
        throw new Error('Volume boost is unavailable for this video.');
      }

      context ||= new window.AudioContext();
      if (context.state !== 'running') await context.resume();
      if (!gain) {
        gain = context.createGain();
        gain.connect(context.destination);
      }
      if (!sources.has(target)) {
        context.createMediaElementSource(target).connect(gain);
        sources.add(target);
      }
    };

    return {
      async setVideo(nextVideo) {
        video = nextVideo;
        if (percent > 100) await connect(video);
      },
      async setPercent(value) {
        const nextPercent = Number(value);
        if (!Number.isFinite(nextPercent)) throw new TypeError('Volume boost must be a number.');
        percent = Math.min(300, Math.max(100, nextPercent));
        if (percent > 100) await connect(video);
        if (gain) gain.gain.value = percent / 100;
      },
      reset() {
        percent = 100;
        if (gain) gain.gain.value = 1;
      },
    };
  };

  const captureVideoFrame = async (video, captureDocument, URL, downloadDocument = captureDocument) => {
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      throw new Error('Video frame is not ready.');
    }
    const canvas = captureDocument.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create a screenshot canvas.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Could not encode the video frame.'));
      }, 'image/png');
    });
    const url = URL.createObjectURL(blob);
    const anchor = downloadDocument.createElement('a');
    anchor.href = url;
    anchor.download = `captionpip-${Date.now()}.png`;
    anchor.target = '_blank';
    anchor.rel = 'noopener';
    downloadDocument.body.append(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
      downloadDocument.defaultView.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  return { adjustVolume, captureVideoFrame, clickFirstAvailable, createTransientStatus, createVolumeBoostController, findFirstAvailable, getVisibleText, moveElementToDocument, navigateYouTubePlayer, nextPlaybackRate, PLAYBACK_RATES, seekVideo, togglePlayback };
});
