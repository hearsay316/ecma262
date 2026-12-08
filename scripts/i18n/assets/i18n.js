// Language switch for the bilingual edition of ECMA-262 (zh-CN).
// The visible language is a single attribute, <html data-lang="en|bi|zh">; i18n.css does the rest.
(function () {
  'use strict';
  var KEY = 'ecma262-i18n-lang';
  var LANGS = ['en', 'bi', 'zh'];

  function initial() {
    var m = /[?&]lang=(en|bi|zh)(?:&|$)/.exec(location.search);
    if (m) return m[1];
    try {
      var saved = localStorage.getItem(KEY);
      if (LANGS.indexOf(saved) >= 0) return saved;
    } catch (e) {
      /* storage unavailable */
    }
    // Chinese browsers start in Chinese, everyone else in bilingual mode
    return /^zh\b/i.test(navigator.language || '') ? 'zh' : 'bi';
  }

  function apply(lang) {
    document.documentElement.setAttribute('data-lang', lang);
    var buttons = document.querySelectorAll('#i18n-switch button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-pressed', String(buttons[i].getAttribute('data-lang') === lang));
    }
  }

  window.i18nSetLang = function (lang) {
    if (LANGS.indexOf(lang) < 0) return;
    apply(lang);
    try {
      localStorage.setItem(KEY, lang);
    } catch (e) {
      /* ignore */
    }
  };

  // runs in <head>, before first paint, so the page never flashes in the wrong language
  apply(initial());

  document.addEventListener('DOMContentLoaded', function () {
    apply(initial());
    var buttons = document.querySelectorAll('#i18n-switch button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function () {
        window.i18nSetLang(this.getAttribute('data-lang'));
      });
    }
  });
})();
