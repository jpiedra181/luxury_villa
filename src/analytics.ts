/**
 * Umami, written into the <head> of every page at build time (vite.config.ts, `analytics`): the visit, the making-of pages, the phone's
 * remote and the 404. Same pattern as jpiedra.com: the page view is counted on the first human gesture (no gesture, no visit), robots and
 * measuring tools are dropped, and the owner leaves himself out with `?sin-estadisticas` (`?con-estadisticas` counts him again).
 * Only on luxuryvilla.jpiedra.com (`data-domains`): development and previews send nothing.
 * Plain inline scripts: they run while the head is parsed, before the page's own module.
 */
const UMAMI = `<script>
  ;(function () {
    try {
      var q = location.search
      if (/[?&]sin-estadisticas\\b/.test(q)) localStorage.setItem("umami.disabled", "1")
      if (/[?&]con-estadisticas\\b/.test(q)) localStorage.removeItem("umami.disabled")
    } catch (e) {}
  })()
  window.umamiBeforeSend = function (type, payload) {
    if (navigator.webdriver) return false
    if (/HeadlessChrome|Lighthouse|PageSpeed|PTST|GTmetrix|Pingdom|Speedcurve|Chrome-Lighthouse/i.test(navigator.userAgent)) return false
    return payload
  }
  ;(function () {
    var gestures = ["pointermove", "pointerdown", "touchstart", "wheel", "scroll", "keydown"]
    var counted = false
    function count() {
      if (counted) return
      if (!window.umami) return void setTimeout(count, 250)
      counted = true
      window.umami.track()
      window.__jpHuman = true
      document.dispatchEvent(new Event("jp:human"))
    }
    function onGesture() {
      gestures.forEach(function (t) { removeEventListener(t, onGesture, true) })
      count()
    }
    gestures.forEach(function (t) { addEventListener(t, onGesture, { capture: true, passive: true }) })
  })()
</script>
<script async src="https://cloud.umami.is/script.js" data-website-id="463d0611-811c-458b-89dc-66cc132f5038" data-domains="luxuryvilla.jpiedra.com" data-tag="demo" data-auto-pageview="false" data-before-send="umamiBeforeSend"></script>`;

/** the event of a link to the author's page (landing.ts, `data-landing` = where it sits). Listens on the document, so it also sees the
 *  links of dialogs written later; it never stops the click nor throws, and a middle click (new tab) counts too. */
export const LANDING_EVENT = 'demo_a_landing';
const LANDING_CLICKS = `<script>
  ;(function () {
    function onClick(e) {
      if (e.type === "auxclick" && e.button !== 1) return
      try {
        var a = e.target && e.target.closest && e.target.closest("a[data-landing]")
        if (!a) return
        window.umami?.track("${LANDING_EVENT}", { demo: "luxury-villa", posicion: a.getAttribute("data-landing"), idioma: document.documentElement.lang.slice(0, 2) })
      } catch (err) {}
    }
    document.addEventListener("click", onClick, true)
    document.addEventListener("auxclick", onClick, true)
  })()
</script>`;

export const ANALYTICS_HEAD = `${UMAMI}\n${LANDING_CLICKS}`;
