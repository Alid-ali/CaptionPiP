// Site selectors adapted from PiPer (https://github.com/amarcu5/PiPer), GPL-3.0. Modified December 2026.
(() => {
  if (window.documentPictureInPicture?.window) return window.documentPictureInPicture.window.close();
  if (document.pictureInPictureElement) {
    document.exitPictureInPicture().catch((error) => console.warn('CaptionPiP:', error.message));
    return;
  }
  const existingLauncher = document.getElementById?.('captionpip-launcher');
  if (existingLauncher) {
    existingLauncher.remove();
  }

  const sites = {
    youtube: { video: 'video.html5-main-video', captions: '.ytp-caption-window-container', line: '.caption-visual-line' },
    netflix: { video: 'video', captions: '.player-timedtext', line: '.player-timedtext-text-container' },
    dailymotion: { video: 'video' },
  };
  const site = sites[location.hostname.split('.').at(-2)];
  let video = site && document.querySelector(site.video);
  if (!video) return console.warn('CaptionPiP: no supported video found');

  const settingsReady = CaptionPiPSettings.waitForInitialSettings(window);
  settingsReady.catch(() => {});
  const launcher = document.createElement('div');
  launcher.id = 'captionpip-launcher';
  const launcherRoot = launcher.attachShadow({ mode: 'closed' });
  const launcherStyle = document.createElement('style');
  launcherStyle.textContent = `
    :host { all: initial; }
    section { position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; display: grid; place-content: center; gap: 12px; padding: 12px; border: 1px solid #ffffff35; border-radius: 10px; background: #202020; box-shadow: 0 8px 24px #0008; font: 14px system-ui, sans-serif; }
    div { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    button { padding: 10px 16px; border: 1px solid #ffffff35; border-radius: 8px; background: #202020; color: #fff; font: inherit; cursor: pointer; }
    button:hover { background: #383838; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    p { margin: 0; color: #fff; text-align: center; }`;
  const launcherPanel = document.createElement('section');
  const launcherButtons = document.createElement('div');
  const launcherStatus = document.createElement('p');
  launcherStatus.setAttribute('role', 'status');
  launcherStatus.setAttribute('aria-live', 'polite');
  const launcherButton = (label) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    launcherButtons.append(button);
    return button;
  };
  const hasDocumentPiP = typeof window.documentPictureInPicture?.requestWindow === 'function';
  const hasNativePiP = typeof video.requestPictureInPicture === 'function';
  const isDailymotion = site === sites.dailymotion;
  const canOpenPiP = isDailymotion ? hasNativePiP : hasDocumentPiP || hasNativePiP;
  const fullButton = canOpenPiP
    ? launcherButton(!isDailymotion && hasDocumentPiP ? 'Open Full PiP' : 'Open PiP')
    : null;
  const cancelButton = launcherButton('Cancel');
  const setLauncherStatus = (message) => { launcherStatus.textContent = message; };
  let launcherShown = false;
  const showLauncher = () => {
    launcherShown = false;
  };
  launcherPanel.append(launcherButtons, launcherStatus);
  launcherRoot.append(launcherStyle, launcherPanel);

  async function startFull() {
    if (isDailymotion || !window.documentPictureInPicture?.requestWindow) {
      if (typeof video.requestPictureInPicture === 'function') {
        try {
          await video.requestPictureInPicture();
        } catch (e) {
          setLauncherStatus(`Could not open PiP: ${e.message}`);
          showLauncher();
          console.warn('CaptionPiP:', e.message);
        }
        return;
      }
      setLauncherStatus('Full mode is not supported by this browser.');
      showLauncher();
      return;
    }
    if (document.fullscreenElement) {
      try {
        document.exitFullscreen().catch((error) => {
          console.warn('CaptionPiP: could not exit fullscreen:', error.message);
        });
      } catch (error) {
        console.warn('CaptionPiP: could not exit fullscreen:', error.message);
      }
    }

    let pip;
    try {
      pip = await window.documentPictureInPicture.requestWindow({
        width: 640,
        height: 360,
        preferInitialWindowPlacement: false,
      });
    } catch (e) {
      setLauncherStatus(`Could not open Full mode: ${e.message}`);
      showLauncher();
      console.warn('CaptionPiP:', e.message);
      return;
    }
    launcher.remove();
    launcherShown = false;
    const d = pip.document;
    d.title = '';
    const style = d.createElement('style');
    style.textContent = `
      :root { color-scheme: dark; }
      body { margin: 0; background: #000; overflow: hidden; }
      video { position: static !important; width: 100vw !important; height: 100vh !important; object-fit: contain; }
      #video-seek { position: fixed; z-index: 1; left: 10px; bottom: 34px; width: calc(100vw - 20px); height: 24px; margin: 0; accent-color: #f03; opacity: 0; transform: scaleX(.98); pointer-events: none; transition: opacity 160ms ease, transform 160ms ease; }
      body:hover #video-seek, #video-seek:focus-visible { opacity: 1; transform: scaleX(1); pointer-events: auto; }
      #bar { position: fixed; bottom: 6px; left: 8px; right: 8px; display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; padding: 7px 9px; border: 1px solid #ffffff24; border-radius: 18px; background: linear-gradient(180deg, #202020e8, #101010f2); box-shadow: 0 8px 24px #0008; backdrop-filter: blur(14px); opacity: 0; transform: translateY(8px); transition: opacity 160ms ease, transform 160ms ease; }
      body:hover #bar, #bar:focus-within { opacity: 1; transform: translateY(0); }
      #bar button { min-width: 34px; min-height: 34px; padding: 0 10px; border: 1px solid #ffffff1c; border-radius: 999px; background: #ffffff12; color: #fff; font: 600 12px/1 system-ui, sans-serif; cursor: pointer; transition: background-color 140ms ease, color 140ms ease, transform 140ms ease; }
      #bar button:hover { background: #fff; color: #111; transform: translateY(-1px); }
      #bar button:active { transform: scale(.96); }
      #bar button:focus-visible, #video-seek:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
      #caption-settings { position: fixed; top: 6px; right: 6px; max-height: calc(100vh - 12px); overflow: auto; padding: 9px; border: 1px solid #ffffff24; border-radius: 12px; background: #171717ed; color: #fff; box-shadow: 0 8px 24px #0008; backdrop-filter: blur(14px); font: 12px/1.4 system-ui, sans-serif; opacity: 0; transform: translateY(-8px); pointer-events: none; transition: opacity 160ms ease, transform 160ms ease; }
      body:hover #caption-settings, #caption-settings:focus-within { opacity: 1; transform: translateY(0); pointer-events: auto; }
      #caption-settings summary { cursor: pointer; font-weight: 600; }
      #caption-settings label { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
      #caption-settings input, #caption-settings select { max-width: 110px; accent-color: #f03; }
      .captionpip-skip-ad { position: fixed !important; z-index: 2 !important; right: 12px !important; bottom: 66px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; min-width: 44px !important; min-height: 44px !important; max-width: calc(100vw - 24px) !important; padding: 0 14px !important; border: 1px solid #ffffffb0 !important; border-radius: 4px !important; background: #111e !important; color: #fff !important; font: 500 13px/1.2 Roboto, Arial, sans-serif !important; cursor: pointer !important; opacity: 1 !important; visibility: visible !important; }
      .captionpip-skip-ad:hover { background: #fff !important; color: #111 !important; }
      .captionpip-skip-ad:focus-visible { outline: 2px solid #fff !important; outline-offset: 2px !important; }
      #shortcut-list { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; margin-top: 8px; }
      #caption-status { position: fixed; bottom: 32px; left: 8px; right: 8px; color: #fff; font: 12px system-ui, sans-serif; text-align: center; pointer-events: none; }
      #cc { position: fixed; bottom: 52px; left: 5%; right: 5%; text-align: center; white-space: pre-line;
            font-family: system-ui, sans-serif; color: #fff; text-shadow: 0 0 4px #000, 0 0 4px #000; pointer-events: none; }
      @media (hover: none) { #video-seek, #bar, #caption-settings { opacity: 1; transform: none; pointer-events: auto; } }
      @media (prefers-reduced-motion: reduce) { #video-seek, #bar, #bar button, #caption-settings { transition: none; } }`;
    d.head.append(style);

    // Leave a marker so the video goes back exactly where it was
    const marker = document.createComment('captionpip');
    video.before(marker);
    const cc = d.createElement('div');
    cc.id = 'cc';
    const seekBar = d.createElement('input');
    seekBar.id = 'video-seek';
    seekBar.type = 'range';
    seekBar.min = '0';
    seekBar.max = '0';
    seekBar.step = '0.1';
    seekBar.value = '0';
    seekBar.setAttribute('aria-label', 'Seek video');
    const bar = d.createElement('div');
    bar.id = 'bar';
    const status = d.createElement('div');
    status.id = 'caption-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    d.body.append(video, cc, seekBar, bar, status);
    const setStatus = CaptionPiPMedia.createTransientStatus(status, pip);

    let settings;
    try {
      settings = await settingsReady;
    } catch (error) {
      marker.replaceWith(video);
      pip.close();
      console.error('CaptionPiP: could not load caption settings:', error);
      return;
    }
    CaptionPiPSettings.applySettings(cc, settings);
    CaptionPiPSettings.applyVideoOpacity(video, settings.opacity);
    const volumeBoost = CaptionPiPMedia.createVolumeBoostController(window, location.origin);
    await volumeBoost.setVideo(video);

    const click = (selector) => CaptionPiPMedia.clickFirstAvailable(document.querySelectorAll(selector));
    const button = (label, name, run) => {
      const b = d.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = name;
      b.ariaLabel = name;
      b.addEventListener('click', run);
      bar.append(b);
      return b;
    };
    const field = (labelText, input) => {
      const label = d.createElement('label');
      label.append(labelText, input);
      return label;
    };
    const option = (labelText, value) => {
      const o = d.createElement('option');
      o.textContent = labelText;
      o.value = value;
      return o;
    };
    const settingsPanel = d.createElement('details');
    settingsPanel.id = 'caption-settings';
    const settingsSummary = d.createElement('summary');
    settingsSummary.textContent = 'Caption settings';
    const sizeInput = d.createElement('input');
    sizeInput.id = 'caption-size';
    sizeInput.type = 'range';
    sizeInput.min = '2';
    sizeInput.max = '12';
    sizeInput.step = '0.5';
    sizeInput.value = settings.size;
    const colorInput = d.createElement('input');
    colorInput.id = 'caption-color';
    colorInput.type = 'color';
    colorInput.value = settings.color;
    const backgroundInput = d.createElement('input');
    backgroundInput.id = 'caption-background';
    backgroundInput.type = 'color';
    backgroundInput.value = settings.background;
    const positionInput = d.createElement('select');
    positionInput.id = 'caption-position';
    positionInput.append(option('Bottom', 'bottom'), option('Top', 'top'));
    positionInput.value = settings.position;

    const opacityInput = d.createElement('input');
    opacityInput.id = 'video-opacity';
    opacityInput.type = 'range';
    opacityInput.min = '0';
    opacityInput.max = '100';
    opacityInput.step = '5';
    opacityInput.value = settings.opacity;
    const opacityOutput = d.createElement('output');
    opacityOutput.value = `${settings.opacity}%`;
    opacityInput.setAttribute('aria-valuetext', opacityOutput.value);
    const opacityField = field('Video opacity', opacityInput);
    opacityField.append(opacityOutput);

    const boostInput = d.createElement('input');
    boostInput.id = 'volume-boost';
    boostInput.type = 'range';
    boostInput.min = '100';
    boostInput.max = '300';
    boostInput.step = '10';
    boostInput.value = '100';
    const boostOutput = d.createElement('output');
    boostOutput.value = '100%';
    boostInput.setAttribute('aria-valuetext', boostOutput.value);
    const boostField = field('Volume boost', boostInput);
    boostField.append(boostOutput);

    let recordingShortcut = null;
    const shortcutLabels = {
      playPause: 'Play/pause',
      seekBackward: 'Seek backward',
      seekForward: 'Seek forward',
      volumeUp: 'Volume up',
      volumeDown: 'Volume down',
      mute: 'Mute',
      screenshot: 'Screenshot',
      speed: 'Change speed',
    };
    const shortcutButtons = {};
    const shortcutPanel = d.createElement('details');
    shortcutPanel.id = 'shortcut-settings';
    const shortcutSummary = d.createElement('summary');
    shortcutSummary.textContent = 'Keyboard shortcuts';
    const shortcutList = d.createElement('div');
    shortcutList.id = 'shortcut-list';
    const formatKey = (code) => code === 'Space' ? 'Space' : code.replace(/^(Key|Digit)/, '');
    const updateShortcutButtons = () => {
      for (const [action, button] of Object.entries(shortcutButtons)) {
        const key = settings.shortcuts[action];
        button.textContent = formatKey(key);
        button.setAttribute('aria-label', `Change ${shortcutLabels[action]} shortcut, current key ${formatKey(key)}`);
      }
    };
    for (const [action, label] of Object.entries(shortcutLabels)) {
      const name = d.createElement('span');
      name.textContent = label;
      const capture = d.createElement('button');
      capture.type = 'button';
      capture.addEventListener('click', () => {
        recordingShortcut = action;
        setStatus(`Press one supported key for ${label}, or Escape to cancel.`);
        updateShortcutButtons();
      });
      shortcutButtons[action] = capture;
      shortcutList.append(name, capture);
    }
    const resetShortcuts = d.createElement('button');
    resetShortcuts.type = 'button';
    resetShortcuts.textContent = 'Reset shortcuts';
    resetShortcuts.addEventListener('click', () => {
      settings = { ...settings, shortcuts: { ...CaptionPiPSettings.DEFAULT_SETTINGS.shortcuts } };
      recordingShortcut = null;
      updateShortcutButtons();
      CaptionPiPSettings.sendSettings(window, settings);
      setStatus('Shortcuts reset.');
    });
    shortcutPanel.append(shortcutSummary, shortcutList, resetShortcuts);

    settingsPanel.append(
      settingsSummary,
      field('Size', sizeInput),
      field('Text', colorInput),
      field('Background', backgroundInput),
      field('Position', positionInput),
      opacityField,
      boostField,
      shortcutPanel,
    );
    updateShortcutButtons();
    d.body.append(settingsPanel);

    const updateSettings = () => {
      settings = {
        size: Number(sizeInput.value),
        color: colorInput.value,
        background: backgroundInput.value,
        position: positionInput.value,
        opacity: Number(opacityInput.value),
        shortcuts: settings.shortcuts,
      };
      CaptionPiPSettings.applySettings(cc, settings);
      CaptionPiPSettings.applyVideoOpacity(video, settings.opacity);
      opacityOutput.value = `${settings.opacity}%`;
      opacityInput.setAttribute('aria-valuetext', opacityOutput.value);
      CaptionPiPSettings.sendSettings(window, settings);
    };
    for (const input of [sizeInput, colorInput, backgroundInput, positionInput, opacityInput]) {
      input.addEventListener('input', updateSettings);
    }
    boostInput.addEventListener('input', async () => {
      try {
        await volumeBoost.setPercent(boostInput.value);
        boostOutput.value = `${boostInput.value}%`;
        boostInput.setAttribute('aria-valuetext', boostOutput.value);
        setStatus(`Volume boost: ${boostOutput.value}`);
      } catch (error) {
        volumeBoost.reset();
        boostInput.value = '100';
        boostOutput.value = '100%';
        boostInput.setAttribute('aria-valuetext', boostOutput.value);
        setStatus(error.message);
        console.warn('CaptionPiP:', error.message);
      }
    });

    const youtube = site === sites.youtube;
    const dailymotion = site === sites.dailymotion;
    const navigateDailymotion = (direction) => {
      const selectors = direction === 'previous'
        ? ['button[aria-label*="previous" i]', 'a[aria-label*="previous" i]', '[data-testid*="previous" i]']
        : ['button[aria-label*="next" i]', 'a[aria-label*="next" i]', '[data-testid*="next" i]'];
      for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (el) { el.click(); return true; }
      }
      if (direction === 'previous') history.back();
      else history.forward();
      return true;
    };
    const navigateYouTube = (direction) => {
      const player = document.getElementById('movie_player');
      if (CaptionPiPMedia.navigateYouTubePlayer(player, direction, video)) return true;
      const selector = direction === 'previous' ? '.ytp-prev-button' : '.ytp-next-button';
      if (click(selector)) return true;
      if (direction === 'previous') {
        video.currentTime = 0;
        return true;
      }
      setStatus(`${direction === 'previous' ? 'Previous' : 'Next'} video is unavailable.`);
      return false;
    };
    const skipAdSelector = '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button';
    let skipAdButton = null;
    let restoreSkipAd = null;
    const restoreSkipAdButton = () => {
      if (!skipAdButton) return;
      skipAdButton.classList.remove('captionpip-skip-ad');
      restoreSkipAd?.();
      skipAdButton = null;
      restoreSkipAd = null;
    };
    const updateSkipAdButton = () => {
      const adShowing = document.querySelector('.html5-video-player.ad-showing');
      if (!adShowing) {
        restoreSkipAdButton();
        return;
      }
      if (!youtube || skipAdButton) return;
      const nativeButton = CaptionPiPMedia.findFirstAvailable(document.querySelectorAll(skipAdSelector));
      if (!nativeButton) return;
      let restore;
      try {
        restore = CaptionPiPMedia.moveElementToDocument(nativeButton, d, d.body);
        nativeButton.classList.add('captionpip-skip-ad');
      } catch (error) {
        restore?.();
        setStatus(`Could not move YouTube skip control: ${error.message}`);
        console.warn('CaptionPiP:', error.message);
        return;
      }
      skipAdButton = nativeButton;
      restoreSkipAd = restore;
    };
    // Netflix has no "previous episode" button, and its controls must be showing for "next" to exist
    if (youtube || dailymotion) {
      button('⏮', 'Previous video', () => youtube ? navigateYouTube('previous') : navigateDailymotion('previous'));
    }
    button('-10s', 'Seek backward 10 seconds', () => CaptionPiPMedia.seekVideo(video, -10)).id = 'seek-backward-button';
    const play = button('⏸', 'Play or pause', () => toggle());
    const speed = button(`${video.playbackRate}×`, 'Playback speed', () => {
      video.playbackRate = CaptionPiPMedia.nextPlaybackRate(video.playbackRate);
      speed.textContent = `${video.playbackRate}×`;
    });
    speed.id = 'speed-button';
    button('📷', 'Save video screenshot', takeScreenshot).id = 'screenshot-button';
    button('+10s', 'Seek forward 10 seconds', () => CaptionPiPMedia.seekVideo(video, 10)).id = 'seek-forward-button';
    button('⏭', 'Next video', () => youtube ? navigateYouTube('next') : dailymotion ? navigateDailymotion('next') : click('[data-uia="control-next"]'));
    if (dailymotion) {
      button('Skip Ad', 'Skip ad', () => {
        const adSkip = document.querySelector('button[class*="skip" i], [aria-label*="skip" i], [data-testid*="skip" i]');
        if (adSkip) adSkip.click();
      });
    }
    const reviewButton = button('↺ Review', 'Replay video', () => {
      video.currentTime = 0;
      video.play().catch(() => {});
      reviewButton.hidden = true;
    });
    reviewButton.hidden = !video.ended;
    video.addEventListener('ended', () => { reviewButton.hidden = false; });
    const syncPlay = () => { play.textContent = video.paused ? '▶' : '⏸'; };
    const syncSeekBar = () => {
      const duration = video.duration;
      seekBar.disabled = !Number.isFinite(duration) || duration <= 0;
      seekBar.max = seekBar.disabled ? '0' : String(duration);
      if (!seekBar.disabled) {
        seekBar.value = String(video.currentTime);
        seekBar.setAttribute('aria-valuetext', `${Math.floor(video.currentTime)} seconds of ${Math.floor(duration)} seconds`);
      }
    };
    seekBar.addEventListener('input', () => {
      if (!seekBar.disabled) {
        video.currentTime = Number(seekBar.value);
        syncSeekBar();
      }
    });
    const listen = (method) => {
      video[method]('click', toggle);
      video[method]('play', syncPlay);
      video[method]('pause', syncPlay);
      for (const event of ['timeupdate', 'durationchange', 'loadedmetadata']) video[method](event, syncSeekBar);
    };
    // Ads or the next episode can start in a different <video>: move that one in instead
    const follow = () => {
      const next = [...document.querySelectorAll(site.video)].find((v) => !v.paused);
      if (!next) return;
      const playbackRate = video.playbackRate;
      const volume = video.volume;
      const muted = video.muted;
      listen('removeEventListener');
      marker.replaceWith(video);
      video = next;
      video.playbackRate = playbackRate;
      video.volume = volume;
      video.muted = muted;
      CaptionPiPSettings.applyVideoOpacity(video, settings.opacity);
      video.before(marker);
      d.body.prepend(video);
      listen('addEventListener');
      volumeBoost.setVideo(video).catch((error) => {
        volumeBoost.reset();
        boostInput.value = '100';
        boostOutput.value = '100%';
        boostInput.setAttribute('aria-valuetext', boostOutput.value);
        setStatus(error.message);
        console.warn('CaptionPiP:', error.message);
      });
      speed.textContent = `${video.playbackRate}×`;
      syncPlay();
      syncSeekBar();
    };
    const update = () => {
      follow();
      updateSkipAdButton();
      const text = site.captions
        ? CaptionPiPMedia.getVisibleText(document.querySelector(site.captions), site.line)
        : Array.from(video.textTracks || [])
          .filter((track) => track.mode === 'showing')
          .flatMap((track) => Array.from(track.activeCues || []).map((cue) => cue.text))
          .join('\n');
      if (cc.textContent !== text) cc.textContent = text;
    };
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-disabled', 'aria-label', 'class', 'disabled', 'hidden', 'style'] });
    document.addEventListener('playing', update, true);

    function toggle() {
      return CaptionPiPMedia.togglePlayback(video, (error) => {
        setStatus(`Playback failed: ${error.message}`);
        console.warn('CaptionPiP: playback failed:', error);
      });
    }
    async function takeScreenshot() {
      try {
        await CaptionPiPMedia.captureVideoFrame(video, d, window.URL, document);
        setStatus('Screenshot saved.');
      } catch (error) {
        setStatus(error.name === 'SecurityError' ? 'Screenshot unavailable for protected or cross-origin video.' : error.message);
        console.warn('CaptionPiP screenshot:', error.message);
      }
    }

    listen('addEventListener');
    syncPlay();
    syncSeekBar();
    update();
    d.addEventListener('keydown', async (e) => {
      if (recordingShortcut) {
        if (e.code === 'Escape' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          recordingShortcut = null;
          updateShortcutButtons();
          setStatus('Shortcut change cancelled.');
          e.preventDefault();
          return;
        }
        const shortcuts = CaptionPiPSettings.updateShortcut(settings.shortcuts, recordingShortcut, e);
        if (!shortcuts) {
          setStatus('Key unavailable or already assigned. Use Space, arrows, A–Z, or 0–9.');
          e.preventDefault();
          return;
        }
        const action = recordingShortcut;
        settings = { ...settings, shortcuts };
        recordingShortcut = null;
        updateShortcutButtons();
        CaptionPiPSettings.sendSettings(window, settings);
        setStatus(`${shortcutLabels[action]} shortcut set to ${formatKey(e.code)}.`);
        e.preventDefault();
        return;
      }

      const active = d.activeElement;
      const controlFocused = Boolean(active && active.matches &&
        active.matches('button,input,select,textarea,summary,[contenteditable="true"]'));
      const action = CaptionPiPSettings.getShortcutAction(settings.shortcuts, e, controlFocused);
      if (action) {
        e.preventDefault();
        if (action === 'playPause') toggle();
        if (action === 'seekBackward') video.currentTime -= 5;
        if (action === 'seekForward') video.currentTime += 5;
        if (action === 'volumeUp') CaptionPiPMedia.adjustVolume(video, 1);
        if (action === 'volumeDown') CaptionPiPMedia.adjustVolume(video, -1);
        if (action === 'mute') video.muted = !video.muted;
        if (action === 'screenshot') takeScreenshot();
        if (action === 'speed') {
          video.playbackRate = CaptionPiPMedia.nextPlaybackRate(video.playbackRate);
          speed.textContent = `${video.playbackRate}×`;
        }
        return;
      }
      if (!controlFocused && (e.key === '+' || e.key === '=' || e.key === '-')) {
        settings = {
          ...settings,
          size: Math.min(12, Math.max(2, settings.size + (e.key === '-' ? -0.5 : 0.5))),
        };
        sizeInput.value = settings.size;
        CaptionPiPSettings.applySettings(cc, settings);
        CaptionPiPSettings.sendSettings(window, settings);
      }
    });

    pip.addEventListener('pagehide', () => {
      observer.disconnect();
      restoreSkipAdButton();
      listen('removeEventListener');
      document.removeEventListener('playing', update, true);
      volumeBoost.reset();
      marker.replaceWith(video);
    }, { once: true });
  }

  const openFull = () => {
    startFull().catch((error) => {
      setLauncherStatus(`Could not open Full mode: ${error.message}`);
      showLauncher();
      console.error('CaptionPiP Full mode:', error);
    });
  };
  fullButton?.addEventListener('click', openFull);
  cancelButton.addEventListener('click', () => {
    launcher.remove();
    launcherShown = false;
  });
  if (!fullButton) setLauncherStatus('Picture-in-Picture is not supported for this video.');
  showLauncher();
})();
