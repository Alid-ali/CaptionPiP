// MAIN world: Document PiP is a page API
chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['settings.js', 'media-controls.js', 'pip.js'],
      world: 'MAIN',
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['settings.js', 'content.js'],
      world: 'ISOLATED',
    });

    let payload;
    try {
      const { captionpipSettings } = await chrome.storage.local.get('captionpipSettings');
      payload = { settings: captionpipSettings ?? null, error: null };
    } catch (error) {
      payload = { settings: null, error: error.message };
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (initialSettings) => window.dispatchEvent(new CustomEvent('captionpip:initial-settings', {
        detail: initialSettings,
      })),
      args: [payload],
      world: 'MAIN',
    });
    if (payload.error) console.warn('CaptionPiP: could not load caption settings:', payload.error);
  } catch (e) {
    console.warn('CaptionPiP:', e.message);
  }
});
