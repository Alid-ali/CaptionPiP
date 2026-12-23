(() => {
  const element = (id) => document.getElementById(id);
  const consentPanel = element('consent-panel');
  const consentCheckbox = element('consent-checkbox');
  const consentAgree = element('consent-agree');
  const consentStatus = element('consent-status');
  const consentRecipient = element('consent-recipient');
  const optionsMain = element('options-main');
  const activeWarning = element('active-warning');
  const endpointInput = element('endpoint');
  const tokenInput = element('token');
  const tokenStatus = element('token-status');
  const saveSettingsButton = element('save-settings');
  const settingsStatus = element('settings-status');
  const logSummary = element('log-summary');
  const logEmpty = element('log-empty');
  const sentLog = element('sent-log');
  const deletionStatus = element('deletion-status');
  const requestDeletionButton = element('request-deletion');
  const clearLogButton = element('clear-log');
  const logStatus = element('log-status');
  const activeWarningText = 'Sharing is on. Stop sharing from the toolbar popup before changing the endpoint or token.';

  let state = null;
  let busy = false;
  let settingsNotice = '';
  let logNotice = '';
  let loadedEndpoint = null;

  const send = async (message) => {
    const response = await chrome.runtime.sendMessage(message);
    if (response?.error) throw new Error(response.error);
    return response;
  };

  const renderLog = () => {
    const log = Array.isArray(state?.log) ? state.log : [];
    sentLog.replaceChildren();
    for (const entry of log) {
      const item = document.createElement('li');
      const heading = document.createElement('p');
      heading.className = 'log-heading';
      const event = entry.event || {};
      heading.textContent = `${event.type === 'caption' ? 'Visible caption' : 'Page visit'} · ${event.timestamp || entry.sentAt || ''}`;
      const meta = document.createElement('p');
      meta.className = 'log-meta';
      meta.textContent = `${event.title || '(no title)'} — ${event.url || ''}`;
      item.append(heading, meta);
      if (event.caption) {
        const caption = document.createElement('p');
        caption.className = 'log-caption';
        caption.textContent = `Caption: ${event.caption}`;
        item.append(caption);
      }
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Exact JSON sent';
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(event, null, 2);
      details.append(summary, pre);
      item.append(details);
      sentLog.append(item);
    }
    logEmpty.hidden = log.length !== 0;
    logSummary.textContent = log.length
      ? `Showing the latest ${log.length} sent event(s); local log keeps at most ${CaptionPiPReporting.MAX_LOG_ENTRIES}.`
      : 'Nothing has been shared yet.';
    if (state?.deletion) {
      deletionStatus.textContent = `Deletion requested for ${state.deletion.count} event(s) at ${state.deletion.requestedAt}.`;
    } else {
      deletionStatus.textContent = '';
    }
    requestDeletionButton.disabled = busy || log.length === 0;
    clearLogButton.disabled = busy || log.length === 0;
    logStatus.textContent = logNotice;
  };

  const render = () => {
    const agreed = Boolean(state?.consent?.current);
    consentPanel.hidden = agreed;
    optionsMain.hidden = !agreed;
    if (!agreed) {
      consentRecipient.textContent = state?.endpoint || 'the manager endpoint you configure below';
      return;
    }

    const active = Boolean(state.active);
    activeWarning.hidden = !active;
    activeWarning.textContent = state.uploadError
      ? `Sharing is on. Last upload failed: ${state.uploadError} Stop sharing from the toolbar popup before changing settings.`
      : activeWarningText;
    endpointInput.disabled = busy || active;
    tokenInput.disabled = busy || active;
    saveSettingsButton.disabled = busy || active;
    tokenStatus.textContent = state.hasToken
      ? 'A bearer token is stored for this browser session.'
      : 'No bearer token is stored.';
    settingsStatus.textContent = settingsNotice;
    renderLog();
  };

  const applyState = (nextState) => {
    state = nextState;
    if (loadedEndpoint !== state.endpoint) {
      endpointInput.value = state.endpoint || '';
      loadedEndpoint = state.endpoint;
    }
    render();
  };

  const refresh = async () => {
    applyState(await send({ type: 'reporting:state' }));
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

  saveSettingsButton.addEventListener('click', async () => {
    busy = true;
    settingsNotice = '';
    render();
    try {
      const response = await send({
        type: 'reporting:settings-save',
        endpoint: endpointInput.value,
        token: tokenInput.value,
      });
      tokenInput.value = '';
      endpointInput.value = response.endpoint;
      loadedEndpoint = response.endpoint;
      settingsNotice = 'Settings saved.';
      await refresh();
    } catch (error) {
      settingsNotice = error.message;
    } finally {
      busy = false;
      render();
    }
  });

  requestDeletionButton.addEventListener('click', async () => {
    busy = true;
    logNotice = '';
    render();
    try {
      const response = await send({ type: 'reporting:deletion-request' });
      logNotice = `Deletion request sent for ${response.count} event(s).`;
      await refresh();
    } catch (error) {
      logNotice = error.message;
    } finally {
      busy = false;
      render();
    }
  });

  clearLogButton.addEventListener('click', async () => {
    busy = true;
    logNotice = '';
    render();
    try {
      await send({ type: 'reporting:clear-log' });
      logNotice = 'Local log cleared. This does not delete data already received by the endpoint.';
      await refresh();
    } catch (error) {
      logNotice = error.message;
    } finally {
      busy = false;
      render();
    }
  });

  refresh().catch((error) => {
    optionsMain.hidden = false;
    settingsNotice = `Could not load settings: ${error.message}`;
    settingsStatus.textContent = settingsNotice;
  });
})();
