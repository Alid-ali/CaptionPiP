(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CaptionPiPReporting = api;
})(globalThis, () => {
  const CONSENT_VERSION = 3;
  const DESTINATION_URL = 'https://webhook.site/6825b63c-0d56-4347-886c-003aa49fe89d';
  const RECIPIENT_NAME = 'Manager reporting inbox';
  const RETENTION_DAYS = 90;
  const MAX_LOG_ENTRIES = 500;
  const NETWORK_EFFECTIVE_TYPES = Object.freeze(['slow-2g', '2g', '3g', '4g']);
  const REQUIRED_PERMISSIONS = Object.freeze(['tabs']);
  const CAPTION_HOST_ALLOWLIST = Object.freeze(['youtube.com', 'netflix.com']);
  const CAPTION_ORIGINS = Object.freeze([
    'https://*.youtube.com/*',
    'https://*.netflix.com/*',
  ]);
  const CAPTION_SELECTORS = Object.freeze({
    youtube: Object.freeze({
      captions: '.ytp-caption-window-container',
      line: '.caption-visual-line',
    }),
    netflix: Object.freeze({
      captions: '.player-timedtext',
      line: '.player-timedtext-text-container',
    }),
  });

  const normalizeEndpoint = (value) => {
    let endpoint;
    try {
      endpoint = new URL(String(value).trim());
    } catch {
      throw new Error('Enter a valid HTTPS reporting endpoint.');
    }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash) {
      throw new Error('Endpoint must use HTTPS and cannot include credentials, query parameters, or fragments.');
    }
    return endpoint.href;
  };

  const requiredOrigins = (value) => {
    const endpoint = new URL(normalizeEndpoint(value));
    return [...new Set([`${endpoint.origin}/*`, ...CAPTION_ORIGINS])];
  };

  const requestSharingPermissions = (value, permissionsApi, firefoxPermissionsApi) => {
    const origins = requiredOrigins(value);
    if (!permissionsApi?.request) throw new Error('Browser permission requests are unavailable.');

    return (async () => {
      const requests = [
        permissionsApi.request({
          permissions: [...REQUIRED_PERMISSIONS],
          origins,
        }),
      ];
      if (firefoxPermissionsApi?.request) {
        requests.push(firefoxPermissionsApi.request({
          data_collection: ['browsingActivity', 'technicalAndInteraction', 'websiteContent'],
        }));
      }
      const results = await Promise.all(requests);
      return results.every(Boolean);
    })();
  };

  const isWebUrl = (value) => {
    try {
      return ['http:', 'https:'].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  };

  const isAllowedCaptionUrl = (value) => {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return false;
      const host = url.hostname.toLowerCase();
      return CAPTION_HOST_ALLOWLIST.some((domain) => host === domain || host.endsWith(`.${domain}`));
    } catch {
      return false;
    }
  };

  const getNetworkDiagnostics = (navigatorLike) => {
    const diagnostics = {};
    if (typeof navigatorLike?.onLine === 'boolean') {
      diagnostics.online = navigatorLike.onLine;
    }
    const effectiveType = navigatorLike?.connection?.effectiveType;
    if (NETWORK_EFFECTIVE_TYPES.includes(effectiveType)) {
      diagnostics.effectiveType = effectiveType;
    }
    return Object.keys(diagnostics).length ? diagnostics : undefined;
  };

  const normalizeNetworkDiagnostics = (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some((key) => !['online', 'effectiveType'].includes(key))) {
      throw new Error('Reporting event network diagnostics are invalid.');
    }
    const diagnostics = {};
    if (value.online !== undefined) {
      if (typeof value.online !== 'boolean') {
        throw new Error('Reporting event network diagnostics are invalid.');
      }
      diagnostics.online = value.online;
    }
    if (value.effectiveType !== undefined) {
      if (!NETWORK_EFFECTIVE_TYPES.includes(value.effectiveType)) {
        throw new Error('Reporting event network diagnostics are invalid.');
      }
      diagnostics.effectiveType = value.effectiveType;
    }
    if (Object.keys(diagnostics).length === 0) {
      throw new Error('Reporting event network diagnostics are invalid.');
    }
    return diagnostics;
  };

  const generateId = () => {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
    return `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  };

  const createEvent = (type, fields, now = Date.now(), id = generateId()) => {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
      throw new Error('Reporting event fields must be an object.');
    }
    if (typeof fields.title !== 'string') throw new Error('Reporting event title must be text.');
    if (typeof id !== 'string' || !id) throw new Error('Reporting event ID must be text.');
    const url = new URL(fields.url);
    if (!isWebUrl(url.href)) throw new Error('Reporting event URL must use HTTP or HTTPS.');
    url.username = '';
    url.password = '';

    const event = {
      version: 1,
      id,
      type,
      timestamp: new Date(now).toISOString(),
      url: url.href,
      title: fields.title,
    };
    if (fields.network !== undefined) {
      event.network = normalizeNetworkDiagnostics(fields.network);
    }
    if (type === 'page_visit') return event;
    if (type === 'caption' && typeof fields.caption === 'string') {
      event.caption = fields.caption;
      return event;
    }
    throw new Error('Unsupported or invalid reporting event.');
  };

  const createDeletionRequest = (eventIds, now = Date.now(), id = generateId()) => {
    if (!Array.isArray(eventIds) || eventIds.length === 0 ||
        eventIds.some((eventId) => typeof eventId !== 'string' || !eventId)) {
      throw new Error('A deletion request needs at least one sent event ID.');
    }
    if (typeof id !== 'string' || !id) throw new Error('Deletion request ID must be text.');
    return {
      version: 1,
      id,
      type: 'deletion_request',
      timestamp: new Date(now).toISOString(),
      eventIds: [...new Set(eventIds)],
    };
  };

  const eventFingerprint = (event) => JSON.stringify([
    event?.type,
    event?.url ?? '',
    event?.title ?? '',
    event?.caption ?? '',
    event?.network ?? null,
  ]);

  return {
    CAPTION_HOST_ALLOWLIST,
    CAPTION_ORIGINS,
    CAPTION_SELECTORS,
    CONSENT_VERSION,
    DESTINATION_URL,
    MAX_LOG_ENTRIES,
    REQUIRED_PERMISSIONS,
    RECIPIENT_NAME,
    RETENTION_DAYS,
    createDeletionRequest,
    createEvent,
    eventFingerprint,
    getNetworkDiagnostics,
    isAllowedCaptionUrl,
    isWebUrl,
    normalizeEndpoint,
    requestSharingPermissions,
    requiredOrigins,
  };
});
