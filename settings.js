(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CaptionPiPSettings = api;
})(globalThis, () => {
  const DEFAULT_SHORTCUTS = Object.freeze({
    playPause: 'Space',
    seekBackward: 'ArrowLeft',
    seekForward: 'ArrowRight',
    volumeUp: 'ArrowUp',
    volumeDown: 'ArrowDown',
    mute: 'KeyM',
    screenshot: 'KeyS',
    speed: 'KeyV',
  });
  const DEFAULT_SETTINGS = Object.freeze({
    size: 5,
    color: '#fff',
    background: '#000',
    position: 'bottom',
    opacity: 100,
    shortcuts: DEFAULT_SHORTCUTS,
  });

  const isShortcutCode = (key) =>
    key === 'Space' ||
    /^Arrow(Left|Right|Up|Down)$/.test(key) ||
    /^Key[A-Z]$/.test(key) ||
    /^Digit[0-9]$/.test(key);

  const normalizeShortcuts = (value = {}) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) value = {};
    const shortcuts = Object.fromEntries(Object.keys(DEFAULT_SHORTCUTS).map((action) => [
      action,
      typeof value[action] === 'string' ? value[action] : DEFAULT_SHORTCUTS[action],
    ]));
    const keys = Object.values(shortcuts);

    return keys.every(isShortcutCode) && new Set(keys).size === keys.length
      ? shortcuts
      : { ...DEFAULT_SHORTCUTS };
  };

  const normalizeSettings = (value = {}) => {
    if (!value || typeof value !== 'object') value = {};
    const size = Number(value.size);
    const opacity = Number(value.opacity);
    return {
      size: Number.isFinite(size) ? Math.min(12, Math.max(2, size)) : DEFAULT_SETTINGS.size,
      color: /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : DEFAULT_SETTINGS.color,
      background: /^#[0-9a-f]{6}$/i.test(value.background) ? value.background : DEFAULT_SETTINGS.background,
      position: value.position === 'top' ? 'top' : DEFAULT_SETTINGS.position,
      opacity: Number.isFinite(opacity) ? Math.min(100, Math.max(0, opacity)) : DEFAULT_SETTINGS.opacity,
      shortcuts: normalizeShortcuts(value.shortcuts),
    };
  };

  const loadSettings = async (storage) => {
    const stored = await storage.local.get('captionpipSettings');
    return normalizeSettings(stored.captionpipSettings);
  };

  const saveSettings = async (storage, settings) => {
    await storage.local.set({ captionpipSettings: normalizeSettings(settings) });
  };

  const applySettings = (element, settings) => {
    const normalized = normalizeSettings(settings);
    element.style.fontSize = `${normalized.size}vmin`;
    element.style.color = normalized.color;
    element.style.backgroundColor = normalized.background;
    element.style.top = normalized.position === 'top' ? '52px' : 'auto';
    element.style.bottom = normalized.position === 'top' ? 'auto' : '52px';
  };

  const applyVideoOpacity = (video, value) => {
    const opacity = Number(value);
    video.style.opacity = String((Number.isFinite(opacity) ? Math.min(100, Math.max(0, opacity)) : 100) / 100);
  };

  const getShortcutAction = (shortcuts, event, controlFocused) => {
    if (controlFocused || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;
    return Object.keys(DEFAULT_SHORTCUTS).find((action) => shortcuts[action] === event.code) || null;
  };

  const updateShortcut = (shortcuts, action, event) => {
    if (!event || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;
    const code = event.code;
    if (!Object.hasOwn(DEFAULT_SHORTCUTS, action) || !isShortcutCode(code) ||
        Object.entries(shortcuts).some(([name, key]) => name !== action && key === code)) return null;
    return { ...shortcuts, [action]: code };
  };

  const requestSettings = (window) => new Promise((resolve, reject) => {
    const nonce = globalThis.crypto.randomUUID();
    const handler = (event) => {
      if (event.source !== window || event.data?.nonce !== nonce) return;
      if (event.data.type !== 'captionpip:settings' && event.data.type !== 'captionpip:settings-error') return;
      window.removeEventListener('message', handler);
      if (event.data.type === 'captionpip:settings-error') {
        reject(new Error(event.data.message || 'Could not load caption settings'));
      } else {
        resolve(normalizeSettings(event.data.settings));
      }
    };
    window.addEventListener('message', handler);
    window.postMessage({ type: 'captionpip:settings-request', nonce }, '*');
  });

  const waitForInitialSettings = (window) => new Promise((resolve, reject) => {
    const handler = (event) => {
      window.removeEventListener('captionpip:initial-settings', handler);
      if (event.detail?.error) reject(new Error(event.detail.error));
      else resolve(normalizeSettings(event.detail?.settings));
    };
    window.addEventListener('captionpip:initial-settings', handler);
  });

  const sendSettings = (window, settings) => {
    window.postMessage({
      type: 'captionpip:settings-save',
      settings: normalizeSettings(settings),
    }, '*');
  };

  return {
    DEFAULT_SETTINGS,
    applySettings,
    applyVideoOpacity,
    getShortcutAction,
    loadSettings,
    normalizeSettings,
    requestSettings,
    saveSettings,
    sendSettings,
    updateShortcut,
    waitForInitialSettings,
  };
});
