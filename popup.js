(() => {
  const element = (id) => document.getElementById(id);
  const consentPanel = element('consent-panel');
  const sharingPanel = element('sharing-panel');
  const consentCheckbox = element('consent-checkbox');
  const consentAgree = element('consent-agree');
  const consentStatus = element('consent-status');
  const consentRecipient = element('consent-recipient');
  const onBadge = element('on-badge');
  const sharingStatus = element('sharing-status');
  const startButton = element('start-sharing');
  const stopButton = element('stop-sharing');
  const openOptions = element('open-options');
  const openPip = element('open-pip');
  const firefoxPermissions = typeof browser === 'undefined' ? null : browser.permissions;

  let state = null;
  let busy = false;
  let notice = '';

  const send = async (message) => {
    const response = await chrome.runtime.sendMessage(message);
    if (response?.error) throw new Error(response.error);
    return response;
  };

  const render = () => {
    const agreed = Boolean(state?.consent?.current);
    consentPanel.hidden = agreed;
    sharingPanel.hidden = !agreed;
    if (!agreed) {
      consentRecipient.textContent = state?.endpoint ||
        'the manager endpoint you configure in Settings';
      onBadge.hidden = true;
      return;
    }

    const active = Boolean(state.active);
    onBadge.textContent = 'ON';
    onBadge.hidden = !active;
    onBadge.classList.toggle('badge-error', Boolean(state.uploadError));
    startButton.disabled = busy || active || !state.endpoint;
    stopButton.disabled = busy || !active;

    if (notice) {
      sharingStatus.textContent = notice;
    } else if (state.uploadError) {
      sharingStatus.textContent = `Sharing is on. Last upload failed: ${state.uploadError}`;
    } else if (active) {
      sharingStatus.textContent = 'Sharing is on.';
    } else if (!state.endpoint) {
      sharingStatus.textContent = 'Set an HTTPS endpoint in Settings before starting.';
    } else {
      sharingStatus.textContent = 'Sharing is off.';
    }
  };

  const refresh = async () => {
    state = await send({ type: 'reporting:state' });
    render();
  };

  consentAgree.addEventListener('click', async () => {
    if (!consentCheckbox.checked) {
      consentStatus.textContent = 'Check the box to agree before continuing.';
      return;
    }
    consentAgree.disabled = true;
    consentStatus.textContent = 'Saving your choice…';
    try {
      await send({
        type: 'reporting:consent-agree',
        version: CaptionPiPReporting.CONSENT_VERSION,
      });
      notice = '';
      await refresh();
    } catch (error) {
      consentStatus.textContent = error.message;
    } finally {
      consentAgree.disabled = false;
    }
  });

  consentCheckbox.addEventListener('change', () => {
    if (consentCheckbox.checked) consentStatus.textContent = '';
  });

  startButton.addEventListener('click', async () => {
    if (!state?.endpoint) {
      notice = 'Set an HTTPS endpoint in Settings before starting.';
      render();
      return;
    }
    busy = true;
    notice = '';
    render();
    // Request permissions directly in this click so the browser keeps the user gesture.
    const permissionRequest = CaptionPiPReporting.requestSharingPermissions(
      state.endpoint,
      chrome.permissions,
      firefoxPermissions,
    );
    try {
      const granted = await permissionRequest;
      if (!granted) {
        notice = 'Sharing did not start because permission was denied.';
        return;
      }
      await send({ type: 'reporting:start' });
      state = await send({ type: 'reporting:state' });
    } catch (error) {
      notice = error.message;
    } finally {
      busy = false;
      render();
    }
  });

  stopButton.addEventListener('click', async () => {
    busy = true;
    notice = '';
    render();
    try {
      await send({ type: 'reporting:stop' });
      state = await send({ type: 'reporting:state' });
    } catch (error) {
      notice = error.message;
    } finally {
      busy = false;
      render();
    }
  });

  openOptions.addEventListener('click', async () => {
    try {
      await chrome.runtime.openOptionsPage();
    } catch (error) {
      notice = error.message;
      render();
    }
  });

  openPip.addEventListener('click', async () => {
    try {
      await send({ type: 'captionpip:open' });
      window.close();
    } catch (error) {
      notice = error.message;
      render();
    }
  });

  refresh().catch((error) => {
    sharingPanel.hidden = false;
    sharingStatus.textContent = `Could not load sharing status: ${error.message}`;
  });
})();
