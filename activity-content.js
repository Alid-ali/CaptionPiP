(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.install(root, root.CaptionPiPReporting, root.chrome);
})(globalThis, () => {
  const SITE_SELECTORS = {
    youtube: { captions: '.ytp-caption-window-container', line: '.caption-visual-line' },
    netflix: { captions: '.player-timedtext', line: '.player-timedtext-text-container' },
  };
  const NAVIGATION_EVENTS = ['yt-navigate-finish', 'yt-page-data-updated', 'popstate'];

  const getSite = (hostname) => {
    const host = String(hostname || '').toLowerCase();
    if (host === 'youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
    if (host === 'netflix.com' || host.endsWith('.netflix.com')) return 'netflix';
    return null;
  };

  const getVisibleText = (document, selectors) => {
    const container = document.querySelector?.(selectors.captions);
    const visibility = { visibilityProperty: true, opacityProperty: true };
    if (!container) return '';
    if (typeof container.checkVisibility === 'function' && !container.checkVisibility(visibility)) {
      return '';
    }
    const lines = container.querySelectorAll?.(selectors.line) || [];
    return Array.from(lines)
      .filter((line) => typeof line.checkVisibility !== 'function' ||
        line.checkVisibility(visibility))
      .map((line) => String(line.textContent || '').trim())
      .filter(Boolean)
      .join('\n');
  };

  const createActivityContent = ({
    window: view,
    document,
    location,
    chrome,
    reporting,
    MutationObserver: Observer = view.MutationObserver,
    requestAnimationFrame: raf = view.requestAnimationFrame?.bind(view) ||
      ((callback) => setTimeout(callback, 0)),
    cancelAnimationFrame: caf = view.cancelAnimationFrame?.bind(view) || clearTimeout,
  }) => {
    let enabled = false;
    let observer = null;
    let scheduled = false;
    let frameId = null;
    let lastUrl = '';
    let lastTitle = '';
    let lastCaption = '';
    let lastCaptionUrl = '';
    let lastCaptionTitle = '';

    const send = (message) => {
      try {
        const pending = chrome?.runtime?.sendMessage?.(message);
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch {
        // The service worker can be unavailable while the browser is closing.
      }
    };

    const update = () => {
      if (!enabled) return;
      const url = location.href;
      const hostname = location.hostname;
      const site = getSite(hostname);
      if (!site || !reporting.isAllowedCaptionUrl(url)) return;
      const title = typeof document.title === 'string' ? document.title : '';

      if (url !== lastUrl || title !== lastTitle) {
        lastUrl = url;
        lastTitle = title;
        send({ type: 'activity:page', url, title });
      }

      const caption = getVisibleText(document, SITE_SELECTORS[site]);
      if (caption && (caption !== lastCaption || url !== lastCaptionUrl ||
          title !== lastCaptionTitle)) {
        lastCaption = caption;
        lastCaptionUrl = url;
        lastCaptionTitle = title;
        send({ type: 'activity:caption', url, title, caption });
      }
    };

    const schedule = () => {
      if (!enabled || scheduled) return;
      scheduled = true;
      frameId = raf(() => {
        scheduled = false;
        frameId = null;
        update();
      });
    };

    const enable = () => {
      if (enabled) return;
      enabled = true;
      lastUrl = '';
      lastTitle = '';
      lastCaption = '';
      lastCaptionUrl = '';
      lastCaptionTitle = '';
      observer = new Observer(schedule);
      const target = document.documentElement || document.body || document;
      observer.observe(target, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      });
      for (const name of NAVIGATION_EVENTS) {
        view.addEventListener?.(name, schedule);
        document.addEventListener?.(name, schedule);
      }
      update();
    };

    const disable = () => {
      if (!enabled) return;
      enabled = false;
      observer?.disconnect();
      observer = null;
      if (frameId !== null) caf(frameId);
      frameId = null;
      scheduled = false;
      for (const name of NAVIGATION_EVENTS) {
        view.removeEventListener?.(name, schedule);
        document.removeEventListener?.(name, schedule);
      }
    };

    chrome?.runtime?.onMessage?.addListener((message) => {
      if (message?.type === 'activity:disable') disable();
      if (message?.type === 'activity:enable') enable();
    });

    return { enable, disable, schedule, update, isEnabled: () => enabled };
  };

  const install = (root, reporting, chrome) => {
    if (!reporting?.isAllowedCaptionUrl(root.location?.href)) return null;
    if (root.__workActivityShareContent) {
      root.__workActivityShareContent.enable();
      return root.__workActivityShareContent;
    }
    const controller = createActivityContent({
      window: root,
      document: root.document,
      location: root.location,
      chrome,
      reporting,
      MutationObserver: root.MutationObserver,
      requestAnimationFrame: root.requestAnimationFrame?.bind(root),
      cancelAnimationFrame: root.cancelAnimationFrame?.bind(root),
    });
    root.__workActivityShareContent = controller;
    controller.enable();
    return controller;
  };

  return { createActivityContent, getSite, getVisibleText, install };
});
