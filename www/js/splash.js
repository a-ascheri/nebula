// =====================================================================
// Nebula — intro / splash web
//
// Secuencia (estilo Tunerix):
//   1. Negro puro durante BLACK_MS.
//   2. Aparecen la nebulosa, la marca "Nebula" y el spinner (fade-in).
//   3. Se espera MIN_VISIBLE_MS y que la app avise que está lista.
//   4. Fade out (.splash-hide) y se oculta el contenedor.
//
// app.js avisa con window.NebulaSplash.hide() cuando terminó de cargar.
// No se usa el splash nativo de Android: el tema arranca en negro.
// =====================================================================
(function () {
  'use strict';

  var BLACK_MS = 300;         // negro puro antes de revelar
  var MIN_VISIBLE_MS = 1700;  // tiempo mínimo con la nebulosa visible
  var FADE_MS = 700;          // debe coincidir con la transición de splash.css

  var el = document.getElementById('app-splash');
  if (!el) return;

  var minElapsed = false;
  var appReady = false;
  var hiding = false;
  var revealTimer = null;
  var minTimer = null;
  var hideTimer = null;

  document.documentElement.classList.add('splash-open');

  function reveal() {
    el.classList.add('splash-reveal');
  }

  function clearTimers() {
    clearTimeout(revealTimer);
    clearTimeout(minTimer);
    clearTimeout(hideTimer);
  }

  function maybeHide() {
    if (hiding || !minElapsed || !appReady) return;
    hiding = true;
    clearTimers();
    el.classList.add('splash-hide');
    el.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('splash-open');
    // No se borra del DOM: "Reintentar" vuelve a mostrar la misma intro.
    hideTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, FADE_MS);
  }

  function schedule() {
    revealTimer = setTimeout(reveal, BLACK_MS);
    minTimer = setTimeout(function () {
      minElapsed = true;
      maybeHide();
    }, BLACK_MS + MIN_VISIBLE_MS);
  }

  schedule();

  window.NebulaSplash = {
    /** Vuelve a mostrar la intro (por ejemplo, al tocar "Reintentar"). */
    show: function () {
      clearTimers();
      hiding = false;
      appReady = false;
      minElapsed = false;
      el.classList.remove('hidden', 'splash-hide');
      el.removeAttribute('aria-hidden');
      document.documentElement.classList.add('splash-open');
      // Si ya se había revelado antes, no repetimos el negro inicial.
      revealTimer = setTimeout(reveal, el.classList.contains('splash-reveal') ? 0 : BLACK_MS);
      minTimer = setTimeout(function () {
        minElapsed = true;
        maybeHide();
      }, BLACK_MS + MIN_VISIBLE_MS);
    },

    /**
     * La app terminó de cargar. Con force=true se salta el tiempo mínimo
     * (se usa cuando hay un error y conviene mostrar el mensaje ya).
     */
    hide: function (force) {
      appReady = true;
      if (force) minElapsed = true;
      maybeHide();
    },

    isVisible: function () {
      return !hiding;
    }
  };
})();
