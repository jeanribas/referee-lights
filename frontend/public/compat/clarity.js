/*
 * Microsoft Clarity: regra ÚNICA de carga e de consentimento (ES5).
 *
 * Embutido no <head> de toda página (o build copia este arquivo para o _document.tsx),
 * antes de qualquer tela.
 * Marcação de sala e tela não mora aqui: fica em lib/session-tags.ts (telas
 * React) e em rl.js (telas universais), que chamam window.clarity direto.
 *
 * Regra de carga: só no host de produção (refereelights.app). Em localhost,
 * *.vercel.app, IP de rede local (inclusive o pacote offline) e testes nada é
 * carregado e nenhum stub é criado; por isso as tags viram no-op.
 *
 * Consentimento v2 vem da escolha do banner, em localStorage.aa_consent.
 * Sem escolha gravada, não manda nada. A gravação continua nos três casos.
 */
(function (window, document) {
  'use strict';

  var CLARITY_ID = 'w1gy8xnf5m';
  var PROD_HOST = 'refereelights.app';
  var CONSENT_KEY = 'aa_consent';
  var C = {};
  window.RLClarity = C;

  /** A regra: só o host de produção. */
  C.allowed = function (hostname) {
    return String(hostname || '').toLowerCase() === PROD_HOST;
  };

  function installStub() {
    if (typeof window.clarity === 'function') return;
    window.clarity = function () {
      (window.clarity.q = window.clarity.q || []).push(arguments);
    };
  }

  function loadScript() {
    if (document.getElementById('microsoft-clarity')) return;
    installStub();
    var s = document.createElement('script');
    s.id = 'microsoft-clarity';
    s.async = true;
    s.src = 'https://www.clarity.ms/tag/' + CLARITY_ID;
    (document.head || document.getElementsByTagName('head')[0] || document.body).appendChild(s);
  }

  /** Consentimento v2: aceite só libera analytics; recusa nega os dois. */
  C.consent = function (choice) {
    try {
      if (typeof window.clarity !== 'function') return;
      if (choice !== 'granted' && choice !== 'denied') return;
      window.clarity('consentv2', {
        ad_Storage: 'denied',
        analytics_Storage: choice === 'granted' ? 'granted' : 'denied'
      });
    } catch (e) {
      /* consentimento nunca quebra a tela */
    }
  };

  C.readStored = function () {
    try {
      return window.localStorage.getItem(CONSENT_KEY);
    } catch (e) {
      // Safari em modo privado lança aqui: sem escolha lida, não manda nada
      return null;
    }
  };

  C.applyStored = function () {
    C.consent(C.readStored());
  };

  /** Uma vez por página: carrega (se a regra manda), marca o alvo web e aplica a escolha. */
  C.start = function () {
    if (C.allowed(window.location.hostname)) loadScript();
    try {
      if (typeof window.clarity === 'function') window.clarity('set', 'target', 'web');
    } catch (e) {
      /* marcação nunca quebra a tela */
    }
    C.applyStored();
  };

  C.start();
})(window, document);
