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
      if (consentRecipient) {
        consentRecipient.textContent = `${CaptionPiPReporting.RECIPIENT_NAME} (${new URL(CaptionPiPReporting.DESTINATION_URL).hostname})`;
      }
      onBadge.hidden = true;
      return;
    }

    const active = Boolean(state.active);
    onBadge.textContent = 'ON';
    onBadge.hidden = !active;
    onBadge.classList.toggle('badge-error', Boolean(state.uploadError));

    if (notice) {
      sharingStatus.textContent = notice;
    } else if (state.uploadError) {
      sharingStatus.textContent = `Sharing is on. Last upload failed: ${state.uploadError}`;
    } else if (active) {
      sharingStatus.textContent = 'Sharing is on.';
    } else {
      sharingStatus.textContent = '';
    }
  };

  const refresh = async () => {
    state = await send({ type: 'reporting:state' });
    if (state?.hasConsented && !state?.active) {
      await send({ type: 'reporting:start' });
      state = await send({ type: 'reporting:state' });
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url && /https:\/\/([^/]*\.)?(youtube\.com|netflix\.com)\//i.test(tab.url)) {
        await send({ type: 'captionpip:open' }).catch(() => {});
      }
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

  refresh().catch((error) => {
    sharingPanel.hidden = false;
    sharingStatus.textContent = `Could not load sharing status: ${error.message}`;
  });
})();
