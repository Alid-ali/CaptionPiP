// MAIN world: Document PiP is a page API
if (typeof importScripts === 'function' && typeof globalThis.CaptionPiPReporting === 'undefined') {
  importScripts('reporting.js');
}

const REPORTING_SESSION_KEY = 'captionpipReporting';
const REPORTING_ERROR_KEY = 'captionpipReportingError';
const REPORTING_TOKEN_KEY = 'reportingToken';
const REPORTING_CONSENT_KEY = 'reportingConsent';
const REPORTING_LOG_KEY = 'activityLog';
const REPORTING_DELETION_KEY = 'activityDeletion';
const REPORTING_PAGE_STARTS_KEY = 'reportingPageStarts';
const SHARING_STOPPED = 'sharing-stopped';
const UPLOAD_TIMEOUT_MS = 15000;
const reportingControllers = new Set();
let reportingStateQueue = Promise.resolve();
let reportingPageTimingQueue = Promise.resolve();

const getDestination = () => {
  const url = CaptionPiPReporting.normalizeEndpoint(CaptionPiPReporting.DESTINATION_URL);
  if (new URL(url).hostname.endsWith('.invalid')) {
    throw new Error('The reporting destination has not been configured.');
  }
  return url;
};

chrome.runtime?.onInstalled?.addListener(() =>
  chrome.storage.local.remove('reportingEndpoint'));

const enqueueReportingState = (task) => {
  const run = reportingStateQueue.then(task, task);
  reportingStateQueue = run.catch(() => {});
  return run;
};

const setSharingBadge = async (text, color) => {
  await chrome.action.setBadgeText({ text });
  if (text) await chrome.action.setBadgeBackgroundColor({ color: color || '#188038' });
};

const getReportingSession = async () => {
  const stored = await chrome.storage.session.get(REPORTING_SESSION_KEY);
  return stored[REPORTING_SESSION_KEY];
};

const getErrorText = async () => {
  const stored = await chrome.storage.session.get(REPORTING_ERROR_KEY);
  return stored[REPORTING_ERROR_KEY] || '';
};

if (chrome.storage.session?.get && chrome.action?.setBadgeText) {
  (async () => {
    const session = await getReportingSession();
    const error = await getErrorText();
    await setSharingBadge(session?.active ? 'ON' : '', error ? '#b42318' : '#188038');
  })().catch((error) => console.error('Could not restore Work Activity Share badge:', error));
}

const isExtensionPage = (sender) => {
  const url = typeof sender?.url === 'string' ? sender.url : '';
  return url.startsWith(chrome.runtime.getURL(''));
};

const isWebUrl = (url) => CaptionPiPReporting.isWebUrl(url);
const isAllowedCaptionUrl = (url) => CaptionPiPReporting.isAllowedCaptionUrl(url);
const getNetworkDiagnostics = () =>
  CaptionPiPReporting.getNetworkDiagnostics(globalThis.navigator);

const getBrowserInfo = () => CaptionPiPReporting.getBrowserInfo(globalThis.navigator);

const updatePageStarts = (update) => {
  const run = reportingPageTimingQueue.then(async () => {
    const stored = await chrome.storage.session.get(REPORTING_PAGE_STARTS_KEY);
    const storedStarts = stored[REPORTING_PAGE_STARTS_KEY];
    const starts = storedStarts && typeof storedStarts === 'object' && !Array.isArray(storedStarts)
      ? { ...storedStarts }
      : {};
    const result = update(starts);
    if (Object.keys(starts).length) {
      await chrome.storage.session.set({ [REPORTING_PAGE_STARTS_KEY]: starts });
    } else {
      await chrome.storage.session.remove(REPORTING_PAGE_STARTS_KEY);
    }
    return result;
  });
  reportingPageTimingQueue = run.catch(() => {});
  return run;
};

const sendPageDuration = async (entry) => {
  const durationMs = Date.now() - entry.startedAt;
  if (!Number.isFinite(durationMs) || durationMs < 1000) return;
  await postReportingActivity('page_duration', {
    url: entry.url,
    title: entry.title,
    durationMs,
  }).catch((error) => console.warn('Work Activity Share: duration upload failed:', error.message));
};

const flushPageDuration = async (tabId) => {
  const entry = await updatePageStarts((starts) => {
    const previous = starts[tabId];
    delete starts[tabId];
    return previous;
  });
  if (entry) await sendPageDuration(entry);
};

const flushAllPageDurations = async () => {
  const entries = await updatePageStarts((starts) => {
    const previous = Object.values(starts);
    for (const tabId of Object.keys(starts)) delete starts[tabId];
    return previous;
  });
  await Promise.all(entries.map(sendPageDuration));
};

const trackPageDuration = async (tab) => {
  const tabId = String(tab.id);
  const title = typeof tab.title === 'string' ? tab.title : '';
  const previous = await updatePageStarts((starts) => {
    const entry = starts[tabId];
    if (entry?.url === tab.url) {
      entry.title = title;
      return null;
    }
    starts[tabId] = { url: tab.url, title, startedAt: Date.now() };
    return entry;
  });
  if (previous) await sendPageDuration(previous);
};

const sendHistoryBatch = async () => {
  if (!chrome.history?.search) return;
  const startTime = Date.now() - CaptionPiPReporting.HISTORY_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  for (const domain of CaptionPiPReporting.CAPTION_HOST_ALLOWLIST) {
    let items;
    try {
      items = await chrome.history.search({ text: domain, startTime, maxResults: 200 });
    } catch (error) {
      console.warn('Work Activity Share: history search failed:', error.message);
      continue;
    }
    for (const item of items) {
      if (!isAllowedCaptionUrl(item.url) || !Number.isFinite(item.lastVisitTime) ||
          item.lastVisitTime < startTime) continue;
      await postReportingActivity('history_entry', {
        url: item.url,
        title: item.title || '',
        lastVisitTime: item.lastVisitTime,
        visitCount: item.visitCount,
      }).catch((error) => console.warn('Work Activity Share: history upload failed:', error.message));
    }
  }
};

const sendBrowserInfo = async () => {
  const info = getBrowserInfo();
  if (!Object.values(info).some(Boolean)) return;
  await postReportingActivity('browser_info', {
    url: 'about:session',
    title: 'Browser info',
    ...info,
  }).catch((error) => console.warn('Work Activity Share: browser info upload failed:', error.message));
};

const showReportingError = async (message) => {
  const session = await getReportingSession();
  if (!session?.active) return;
  await chrome.storage.session.set({ [REPORTING_ERROR_KEY]: message });
  await setSharingBadge('ON', '#b42318');
  console.error('Work Activity Share upload failed:', message);
};

const clearReportingErrorIfActive = async () => {
  const session = await getReportingSession();
  if (!session?.active) return;
  await chrome.storage.session.remove(REPORTING_ERROR_KEY);
  await setSharingBadge('ON', '#188038');
};

const appendToLog = async (event, endpoint) => {
  const stored = await chrome.storage.local.get(REPORTING_LOG_KEY);
  const log = Array.isArray(stored[REPORTING_LOG_KEY]) ? stored[REPORTING_LOG_KEY] : [];
  log.push({ event, sentAt: new Date().toISOString(), endpoint });
  if (log.length > CaptionPiPReporting.MAX_LOG_ENTRIES) {
    log.splice(0, log.length - CaptionPiPReporting.MAX_LOG_ENTRIES);
  }
  await chrome.storage.local.set({ [REPORTING_LOG_KEY]: log });
};

const claimEvent = (type, fields) => enqueueReportingState(async () => {
  const session = await getReportingSession();
  if (!session?.active) return null;
  const event = CaptionPiPReporting.createEvent(type, fields);
  const fingerprint = CaptionPiPReporting.eventFingerprint(event);
  const seen = Array.isArray(session.seen) ? session.seen : [];
  if (seen.includes(fingerprint)) return { duplicate: true };
  const nextSession = { ...session, seen: [...seen, fingerprint] };
  await chrome.storage.session.set({ [REPORTING_SESSION_KEY]: nextSession });
  const controller = new AbortController();
  reportingControllers.add(controller);
  return { session: nextSession, event, controller };
});

const postClaimedEvent = async (claim) => {
  if (!claim) return { sent: false };
  if (claim.duplicate) return { sent: false, duplicate: true };
  const { session, event, controller } = claim;
  const timeout = setTimeout(() => {
    controller.abort(new Error('Reporting upload timed out after 15 seconds.'));
  }, UPLOAD_TIMEOUT_MS);
  try {
    const headers = {
      'Content-Type': 'application/json',
      'Idempotency-Key': event.id,
    };
    if (session.token) headers.Authorization = `Bearer ${session.token}`;
    const response = await fetch(session.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(event),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Reporting endpoint returned HTTP ${response.status}.`);

    try {
      await appendToLog(event, session.endpoint);
    } catch (logError) {
      console.error('Work Activity Share: could not save sent log:', logError);
      await showReportingError('Activity was sent, but it could not be saved to the local sent log.');
      return { sent: true, event, logError: logError.message };
    }
    await clearReportingErrorIfActive();
    return { sent: true, event };
  } catch (error) {
    if (controller.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason === SHARING_STOPPED) return { sent: false, stopped: true };
      const message = reason instanceof Error
        ? reason.message
        : 'Reporting upload timed out after 15 seconds.';
      await showReportingError(message);
      throw new Error(message);
    }
    const raw = typeof error?.message === 'string' ? error.message : String(error);
    const message = raw.startsWith('Reporting endpoint returned HTTP ')
      ? raw
      : `Network error while uploading activity: ${raw}`;
    await showReportingError(message);
    throw new Error(message);
  } finally {
    clearTimeout(timeout);
    reportingControllers.delete(controller);
  }
};

const postReportingActivity = async (type, fields) => {
  const claim = await claimEvent(type, fields);
  return postClaimedEvent(claim);
};

const buildReportingState = async () => {
  const [sessionStored, localStored] = await Promise.all([
    chrome.storage.session.get([REPORTING_SESSION_KEY, REPORTING_ERROR_KEY, REPORTING_TOKEN_KEY]),
    chrome.storage.local.get([
      REPORTING_CONSENT_KEY,
      REPORTING_LOG_KEY,
      REPORTING_DELETION_KEY,
    ]),
  ]);
  const consent = localStored[REPORTING_CONSENT_KEY];
  const session = sessionStored[REPORTING_SESSION_KEY];
  return {
    active: Boolean(session?.active),
    uploadError: sessionStored[REPORTING_ERROR_KEY] || '',
    endpoint: CaptionPiPReporting.DESTINATION_URL,
    consent: {
      current: consent?.version === CaptionPiPReporting.CONSENT_VERSION,
      agreedAt: consent?.agreedAt || '',
    },
    log: Array.isArray(localStored[REPORTING_LOG_KEY]) ? localStored[REPORTING_LOG_KEY] : [],
    deletion: localStored[REPORTING_DELETION_KEY] || null,
    hasToken: Boolean(session?.token || sessionStored[REPORTING_TOKEN_KEY]),
  };
};

const startSharingSession = () => enqueueReportingState(async () => {
  const existing = await getReportingSession();
  if (existing?.active) throw new Error('Sharing is already on.');

  const local = await chrome.storage.local.get(REPORTING_CONSENT_KEY);
  if (local[REPORTING_CONSENT_KEY]?.version !== CaptionPiPReporting.CONSENT_VERSION) {
    throw new Error('Agree to the consent notice before starting sharing.');
  }
  const endpoint = getDestination();
  const origins = CaptionPiPReporting.requiredOrigins(endpoint);
  if (!chrome.permissions?.contains) throw new Error('Browser permission checks are unavailable.');
  const permitted = await chrome.permissions.contains({
    permissions: [...CaptionPiPReporting.REQUIRED_PERMISSIONS],
    origins,
  });
  if (!permitted) {
    throw new Error('Grant tab/history access, reporting endpoint access, and YouTube/Netflix/Dailymotion access before starting sharing.');
  }

  const storedToken = await chrome.storage.session.get(REPORTING_TOKEN_KEY);
  const token = typeof storedToken[REPORTING_TOKEN_KEY] === 'string'
    ? storedToken[REPORTING_TOKEN_KEY]
    : '';
  const session = {
    active: true,
    endpoint,
    token,
    startedAt: new Date().toISOString(),
    seen: [],
  };
  await chrome.storage.session.set({ [REPORTING_SESSION_KEY]: session });
  await chrome.storage.session.remove(REPORTING_ERROR_KEY);
  await setSharingBadge('ON', '#188038');
  return session;
});

const stopSharingSession = async () => {
  await flushAllPageDurations();
  return enqueueReportingState(async () => {
    for (const controller of reportingControllers) {
      try {
        controller.abort(SHARING_STOPPED);
      } catch {
        // Already settled.
      }
    }
    await chrome.storage.session.remove([REPORTING_SESSION_KEY, REPORTING_ERROR_KEY]);
    await setSharingBadge('');
    return { stopped: true };
  });
};

const saveReportingSettings = (message) => enqueueReportingState(async () => {
  const session = await getReportingSession();
  if (session?.active) throw new Error('Stop sharing before changing the token.');
  if (typeof message.token === 'string') {
    if (message.token) await chrome.storage.session.set({ [REPORTING_TOKEN_KEY]: message.token });
    else await chrome.storage.session.remove(REPORTING_TOKEN_KEY);
  }
  return { saved: true };
});

const agreement = (message) => enqueueReportingState(async () => {
  if (message.version !== CaptionPiPReporting.CONSENT_VERSION) {
    throw new Error('Consent notice version is out of date. Reload the extension pages.');
  }
  await chrome.storage.local.set({
    [REPORTING_CONSENT_KEY]: {
      version: CaptionPiPReporting.CONSENT_VERSION,
      agreedAt: new Date().toISOString(),
    },
  });
  return { consented: true };
});

const requestDeletion = async () => {
  const endpoint = getDestination();
  const local = await chrome.storage.local.get(REPORTING_LOG_KEY);
  const log = Array.isArray(local[REPORTING_LOG_KEY]) ? local[REPORTING_LOG_KEY] : [];
  const eventIds = [...new Set(log
    .filter((entry) => entry?.endpoint === endpoint)
    .map((entry) => entry?.event?.id)
    .filter((eventId) => typeof eventId === 'string' && eventId))];
  if (eventIds.length === 0) throw new Error('No sent events are recorded to delete.');

  const session = await getReportingSession();
  const storedToken = await chrome.storage.session.get(REPORTING_TOKEN_KEY);
  const token = (session?.active && session.token) ||
    (typeof storedToken[REPORTING_TOKEN_KEY] === 'string' ? storedToken[REPORTING_TOKEN_KEY] : '');
  const event = CaptionPiPReporting.createDeletionRequest(eventIds);
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort(new Error('Deletion request timed out after 15 seconds.'));
  }, UPLOAD_TIMEOUT_MS);
  try {
    const headers = {
      'Content-Type': 'application/json',
      'Idempotency-Key': event.id,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(event),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Reporting endpoint returned HTTP ${response.status}.`);
  } catch (error) {
    if (controller.signal.aborted && controller.signal.reason instanceof Error) {
      throw controller.signal.reason;
    }
    const raw = typeof error?.message === 'string' ? error.message : String(error);
    if (raw.startsWith('Reporting endpoint returned HTTP ')) {
      throw error instanceof Error ? error : new Error(raw);
    }
    throw new Error(`Network error while requesting deletion: ${raw}`);
  } finally {
    clearTimeout(timeout);
  }

  const deletion = { requestedAt: new Date().toISOString(), eventIds, count: eventIds.length };
  await chrome.storage.local.set({ [REPORTING_DELETION_KEY]: deletion });
  return { requested: true, ...deletion };
};

const reportTabVisit = async (tab) => {
  if (!tab || tab.incognito) return { sent: false };
  if (typeof tab.id === 'number') {
    const stored = await chrome.storage.session.get(REPORTING_PAGE_STARTS_KEY);
    const previous = stored[REPORTING_PAGE_STARTS_KEY]?.[tab.id];
    if (previous && previous.url !== tab.url) await flushPageDuration(tab.id);
  }
  if (!isWebUrl(tab.url)) return { sent: false };
  try {
    if (typeof tab.id === 'number') await trackPageDuration(tab);
    return await postReportingActivity('page_visit', {
      url: tab.url,
      title: typeof tab.title === 'string' ? tab.title : '',
      network: getNetworkDiagnostics(),
    });
  } catch (error) {
    console.warn('Work Activity Share page upload failed:', error.message);
    return { sent: false, error: error.message };
  }
};

const ensureActivityContent = async (tabId) => {
  if (!chrome.scripting?.executeScript || typeof tabId !== 'number') return;
  const session = await getReportingSession();
  if (!session?.active) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['reporting.js', 'activity-content.js'],
    });
  } catch (error) {
    console.warn('Work Activity Share: could not start caption capture:', error.message);
  }
};

const captureActiveTab = async () => {
  if (!chrome.tabs?.query) return;
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs?.[0];
  if (!tab) return;
  await reportTabVisit(tab);
  if (isAllowedCaptionUrl(tab.url)) await ensureActivityContent(tab.id);
};

const disableActivityContent = async () => {
  if (!chrome.tabs?.query || !chrome.tabs?.sendMessage) return;
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.all((tabs || [])
      .filter((tab) => isAllowedCaptionUrl(tab.url))
      .map((tab) => chrome.tabs.sendMessage(tab.id, { type: 'activity:disable' }).catch(() => {})));
  } catch (error) {
    console.warn('Work Activity Share: could not stop caption capture:', error.message);
  }
};

const handleTabUpdated = async (tabId, changeInfo, tab) => {
  if (!changeInfo || (!changeInfo.url && !changeInfo.title && changeInfo.status !== 'complete')) return;
  if (!tab?.active) return;
  const session = await getReportingSession();
  if (!session?.active) return;
  let current = tab;
  if (!current.url || current.title === undefined) {
    try {
      current = await chrome.tabs.get(tabId);
    } catch {
      return;
    }
  }
  if (!current?.active || current.incognito) return;
  if (isAllowedCaptionUrl(current.url)) {
    if (changeInfo.status === 'complete' || changeInfo.url) await ensureActivityContent(tabId);
    await reportTabVisit(current);
  } else if (changeInfo.status === 'complete' || changeInfo.title) {
    await reportTabVisit(current);
  }
};

const handleTabActivated = async (activeInfo) => {
  const session = await getReportingSession();
  if (!session?.active) return;
  let tab;
  try {
    tab = await chrome.tabs.get(activeInfo.tabId);
  } catch {
    return;
  }
  if (!tab?.active || tab.incognito) return;
  if (isAllowedCaptionUrl(tab.url)) await ensureActivityContent(activeInfo.tabId);
  await reportTabVisit(tab);
};

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) =>
  handleTabUpdated(tabId, changeInfo, tab).catch((error) => {
    console.warn('Work Activity Share: tab update failed:', error.message);
  }));

chrome.tabs?.onActivated?.addListener((activeInfo) =>
  handleTabActivated(activeInfo).catch((error) => {
    console.warn('Work Activity Share: tab activation failed:', error.message);
  }));

chrome.tabs?.onRemoved?.addListener((tabId) =>
  flushPageDuration(tabId).catch((error) => {
    console.warn('Work Activity Share: tab duration flush failed:', error.message);
  }));

const handleActivityMessage = async (message, sender) => {
  if (sender.frameId !== 0 || !sender.tab || sender.tab.incognito) {
    return { error: 'Activity sharing is limited to active YouTube and Netflix tabs.' };
  }
  const url = typeof message.url === 'string' ? message.url : sender.url;
  if (!isAllowedCaptionUrl(url)) {
    return { error: 'Activity sharing is limited to YouTube and Netflix.' };
  }
  if (typeof message.title !== 'string') {
    return { error: 'Activity title must be text.' };
  }
  return postReportingActivity('page_visit', {
    url,
    title: message.title,
    network: getNetworkDiagnostics(),
  });
};

const extensionMessageTypes = new Set([
  'reporting:state',
  'reporting:consent-agree',
  'reporting:start',
  'reporting:stop',
  'reporting:settings-save',
  'reporting:deletion-request',
  'reporting:clear-log',
  'captionpip:open',
]);

const handleExtensionMessage = async (message) => {
  switch (message.type) {
    case 'reporting:state':
      return buildReportingState();
    case 'reporting:consent-agree':
      return agreement(message);
    case 'reporting:start':
      await startSharingSession();
      await captureActiveTab().catch((error) => {
        console.warn('Work Activity Share: could not capture the active tab:', error.message);
      });
      await sendBrowserInfo();
      await sendHistoryBatch();
      return { active: true };
    case 'reporting:stop':
      await stopSharingSession();
      await disableActivityContent();
      return { stopped: true };
    case 'reporting:settings-save':
      return saveReportingSettings(message);
    case 'reporting:deletion-request':
      return requestDeletion();
    case 'reporting:clear-log':
      await chrome.storage.local.remove([REPORTING_LOG_KEY, REPORTING_DELETION_KEY]);
      return { cleared: true };
    case 'captionpip:open':
      await openCaptionPiPFromActiveTab();
      return { opened: true };
    default:
      return { error: 'Unknown message.' };
  }
};

chrome.runtime?.onMessage?.addListener((message, sender, sendResponse) => {
  const type = message?.type;
  if (type === 'activity:page') {
    handleActivityMessage(message, sender)
      .then(sendResponse)
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }
  if (!extensionMessageTypes.has(type)) return false;
  if (!isExtensionPage(sender)) {
    sendResponse({ error: 'Sharing controls must come from an extension page.' });
    return false;
  }
  handleExtensionMessage(message)
    .then(sendResponse)
    .catch((error) => sendResponse({ error: error.message }));
  return true;
});

const getCaptionPiPTarget = async (tabId) => {
  const frames = await chrome.webNavigation?.getAllFrames?.({ tabId });
  const frameIds = (frames || [])
    .filter((frame) => {
      try {
        const host = new URL(frame.url).hostname;
        return host === 'dailymotion.com' || host.endsWith('.dailymotion.com');
      } catch {
        return false;
      }
    })
    .map((frame) => frame.frameId);
  if (!frameIds.length) return { tabId };

  const videos = await chrome.scripting.executeScript({
    target: { tabId, frameIds },
    func: () => Boolean(document.querySelector('video')),
  });
  const frame = videos?.find((result) => result.result);
  if (!frame) throw new Error('No Dailymotion video found in the active tab.');
  return { tabId, frameIds: [frame.frameId] };
};

const launchCaptionPiP = async (tab) => {
  if (!tab?.id) throw new Error('No active tab found.');
  try {
    const target = await getCaptionPiPTarget(tab.id);
    await chrome.scripting.executeScript({
      target,
      files: ['settings.js', 'media-controls.js', 'pip.js'],
      world: 'MAIN',
    });
    await chrome.scripting.executeScript({
      target,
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
      target,
      func: (initialSettings) => window.dispatchEvent(new CustomEvent('captionpip:initial-settings', {
        detail: initialSettings,
      })),
      args: [payload],
      world: 'MAIN',
    });
    if (payload.error) console.warn('CaptionPiP: could not load caption settings:', payload.error);
  } catch (error) {
    console.warn('CaptionPiP:', error.message);
    throw error;
  }
};

const openCaptionPiPFromActiveTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs?.[0];
  if (!tab) throw new Error('No active tab found.');
  await launchCaptionPiP(tab);
};

chrome.commands?.onCommand?.addListener((command, tab) => {
  if (command !== 'open-captionpip') return;
  (async () => {
    if (tab) await launchCaptionPiP(tab);
    else await openCaptionPiPFromActiveTab();
  })().catch((error) => console.warn('CaptionPiP:', error.message));
});

chrome.action?.onClicked?.addListener((tab) => {
  launchCaptionPiP(tab).catch((error) => console.warn('CaptionPiP:', error.message));
});
