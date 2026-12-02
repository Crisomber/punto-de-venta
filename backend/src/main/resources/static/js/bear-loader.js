/* =========================================================
   Bear Wings — loader animado
   Uso:
     BearLoader.show();            // aparece en medio de la pantalla
     await BearLoader.hide();      // desaparece (espera a que termine la intro)
     BearLoader.wrap(promesa);     // muestra, espera la promesa y oculta
   ========================================================= */
(function (global) {
  "use strict";

  var INTRO_MS = 3300;   // tiempo para que el logo se arme completo
  var LEAVE_MS = 650;    // duración de la salida

  var el = null;
  var shownAt = 0;
  var hideTimer = null;
  var leaveTimer = null;

  var MARKUP =
    '<div class="bl-box"><div class="bl-stage"><div class="bl-logo">' +
      '<div class="bl-circle bl-fill">' +
        '<div class="bl-ring bl-img bl-circle-img">' +
          '<svg class="bl-hot" viewBox="0 0 319 341" aria-hidden="true">' +
            '<g text-anchor="middle" dominant-baseline="central">' +
              '<text transform="translate(87.5 240.8) rotate(35.5)">H</text>' +
              '<text transform="translate(107.7 252.5) rotate(24.5)">O</text>' +
              '<text transform="translate(128.6 259.8) rotate(14)">T</text>' +
            '</g>' +
          '</svg>' +
        '</div>' +
        '<div class="bl-inner bl-fill"><div class="bl-bear bl-img bl-circle-img"></div></div>' +
      '</div>' +
      '<div class="bl-word-bear bl-img bl-text-img"></div>' +
      '<div class="bl-word-wings bl-img bl-text-img"></div>' +
    '</div></div></div>' +
    '<div class="bl-ui">' +
      '<div class="bl-track"><div class="bl-fillbar"></div></div>' +
      '<div class="bl-label"><span class="bl-text">Cargando</span>' +
        '<span class="bl-dot">.</span><span class="bl-dot">.</span><span class="bl-dot">.</span>' +
      '</div>' +
    '</div>';

  function ensure() {
    if (el) return el;
    el = document.createElement("div");
    el.className = "bear-loader";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.setAttribute("aria-label", "Cargando");
    el.innerHTML = MARKUP;
    document.body.appendChild(el);
    return el;
  }

  function show(options) {
    var node = ensure();
    var label = options && options.label;
    if (label) {
      node.querySelector(".bl-text").textContent = label;
      node.setAttribute("aria-label", label);
    }
    clearTimeout(hideTimer);
    clearTimeout(leaveTimer);
    // Reinicia la animación desde cero en cada apertura
    node.classList.remove("is-active", "is-leaving");
    void node.offsetWidth;
    node.classList.add("is-active");
    document.documentElement.style.overflow = "hidden";
    shownAt = Date.now();
  }

  function hide() {
    if (!el || !el.classList.contains("is-active")) return Promise.resolve();
    var wait = Math.max(0, INTRO_MS - (Date.now() - shownAt));
    return new Promise(function (resolve) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        el.classList.add("is-leaving");
        leaveTimer = setTimeout(function () {
          el.classList.remove("is-active", "is-leaving");
          document.documentElement.style.overflow = "";
          resolve();
        }, LEAVE_MS);
      }, wait);
    });
  }

  function wrap(promise, options) {
    show(options);
    return Promise.resolve(promise).then(
      function (v) { return hide().then(function () { return v; }); },
      function (e) { return hide().then(function () { throw e; }); }
    );
  }

  global.BearLoader = { show: show, hide: hide, wrap: wrap };
})(window);
