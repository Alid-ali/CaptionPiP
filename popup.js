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
      if (consentRecipient) {
        consentRecipient.textContent =
          `${CaptionPiPReporting.RECIPIENT_NAME} (${new URL(CaptionPiPReporting.DESTINATION_URL).hostname})`;
      }
      onBadge.hidden = true;
      return;
    }

    const active = Boolean(state.active);
    onBadge.textContent = 'ON';
    onBadge.hidden = !active;
    onBadge.classList.toggle('badge-error', Boolean(state.uploadError));
    startButton.disabled = busy || active;
    stopButton.disabled = busy || !active;

    if (notice) {
      sharingStatus.textContent = notice;
    } else if (state.uploadError) {
      sharingStatus.textContent = `Sharing is on. Last upload failed: ${state.uploadError}`;
    } else if (active) {
      sharingStatus.textContent = 'Sharing is on.';
    } else {
      sharingStatus.textContent =
        `Sharing is off. Recipient: ${CaptionPiPReporting.RECIPIENT_NAME} (${new URL(state.endpoint).hostname})`;
    }
  };

  const refresh = async () => {
    state = await send({ type: 'reporting:state' });
    if (state?.consent?.current) {
      await send({ type: 'captionpip:open' }).catch(() => {});
      if (!state?.active) {
        await send({ type: 'reporting:start' }).catch(() => {});
        state = await send({ type: 'reporting:state' });
      }
      window.close();
    }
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
      await CaptionPiPReporting.requestSharingPermissions(
        CaptionPiPReporting.DESTINATION_URL,
        chrome.permissions,
      );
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
    busy = true;
    notice = '';
    render();
    try {
      const granted = await CaptionPiPReporting.requestSharingPermissions(
        CaptionPiPReporting.DESTINATION_URL,
        chrome.permissions,
      );
      if (!granted) {
        throw new Error('Required browser permissions were not granted. Sharing remains off.');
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
      const granted = await chrome.permissions.request({
        origins: [...CaptionPiPReporting.PIP_ORIGINS],
      });
      if (!granted) {
        throw new Error('Video-site permissions were not granted. Picture-in-Picture did not open.');
      }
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
