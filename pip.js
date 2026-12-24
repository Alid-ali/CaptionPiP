(() => {
  if (document.pictureInPictureElement) {
    document.exitPictureInPicture().catch((error) => {
      console.warn('CaptionPiP: could not close Picture-in-Picture:', error.message);
    });
    return;
  }

  const existing = document.getElementById('captionpip-launcher');
  if (existing) {
    existing.remove();
    return;
  }

  const video = document.querySelector('video');
  if (!video) {
    console.warn('CaptionPiP: no Dailymotion video was found in this player frame.');
    return;
  }

  const launcher = document.createElement('div');
  launcher.id = 'captionpip-launcher';
  const panel = launcher.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; position: fixed; z-index: 2147483647; inset: auto 16px 16px auto; }
    section { display: flex; align-items: center; gap: 8px; padding: 10px; border-radius: 10px; background: #171717; color: #fff; font: 13px Arial, sans-serif; box-shadow: 0 4px 20px #0008; }
    button { border: 0; border-radius: 6px; padding: 8px 12px; background: #6d5dfc; color: #fff; font: inherit; cursor: pointer; }
    button:last-child { background: #393939; }
    button:disabled { cursor: not-allowed; opacity: .6; }
    p { margin: 0; }
  `;
  const section = document.createElement('section');
  const openButton = document.createElement('button');
  openButton.textContent = 'Open PiP';
  const cancelButton = document.createElement('button');
  cancelButton.textContent = 'Cancel';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  if (typeof video.requestPictureInPicture !== 'function') {
    openButton.disabled = true;
    status.textContent = 'This player does not support native PiP.';
  }

  openButton.addEventListener('click', async () => {
    try {
      await video.requestPictureInPicture();
      launcher.remove();
    } catch (error) {
      status.textContent = `Could not open PiP: ${error.message}`;
      console.warn('CaptionPiP: could not open Picture-in-Picture:', error.message);
    }
  });
  cancelButton.addEventListener('click', () => launcher.remove());

  section.append(openButton, cancelButton, status);
  panel.append(style, section);
  document.documentElement.append(launcher);
})();
