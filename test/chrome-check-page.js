() => ({
  api: typeof window.documentPictureInPicture?.requestWindow,
  pipWindow: Boolean(window.documentPictureInPicture?.window),
  video: Boolean(document.querySelector('video.html5-main-video')),
  site: location.hostname,
})
