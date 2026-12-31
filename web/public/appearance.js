// Light or dark before the first paint. A file of its own, as the policy forbids inline scripts.
;(function () {
  var mode = null
  try {
    mode = localStorage.getItem('otf.mode')
  } catch {
    /* no storage: as the system */
  }
  if (mode === 'light' || mode === 'dark') document.documentElement.setAttribute('data-theme', mode)
})()
