(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.install(root, root.chrome, root.CaptionPiPSettings);
})(globalThis, () => {
  const install = (window, chrome, settingsApi) => {
    window.addEventListener('message', async (event) => {
      if (event.source !== window) return;

      if (event.data?.type === 'captionpip:settings-request') {
        try {
          const settings = await settingsApi.loadSettings(chrome.storage);
          window.postMessage({
            type: 'captionpip:settings',
            nonce: event.data.nonce,
            settings,
          }, '*');
        } catch (error) {
          window.postMessage({
            type: 'captionpip:settings-error',
            nonce: event.data.nonce,
            message: error.message,
          }, '*');
        }
      } else if (event.data?.type === 'captionpip:settings-save') {
        try {
          await settingsApi.saveSettings(chrome.storage, event.data.settings);
        } catch (error) {
          console.error('CaptionPiP: settings save failed:', error);
        }
      }
    });
  };

  return { install };
});
