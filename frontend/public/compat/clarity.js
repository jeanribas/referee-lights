/*
 * Microsoft Clarity: regra ÚNICA de carga, marcação e consentimento.
 *
 * Carregado no <head> de toda página (_document.tsx), antes de qualquer tela:
 * as telas React (_app, useRoomSocket) e as universais (rl.js) usam este mesmo
 * arquivo. ES5, escrito à mão: o teste `es-check`/check-compat reprova sintaxe nova.
 *
 * Regra de carga (só aqui):
 *  - grava no host de produção (refereelights.app) ou no pacote offline
 *    (data-bundle="1" no <script id="rl-clarity">, roda em IP de rede local);
 *  - em localhost, *.vercel.app e testes automatizados nada é carregado.
 *
 * Marcação (sala, papel, alvo) e consentimento valem sempre que existe
 * window.clarity: em produção, no pacote, ou num falso injetado pelos testes.
 * Consentimento v2 vem da escolha do banner, em localStorage.aa_consent.
 * Sem escolha gravada, não manda nada. Gravação continua nos três casos.
 */
(function (window, document) {
  'use strict';

  var CLARITY_ID = 'w1gy8xnf5m';
  var PROD_HOST = 'refereelights.app';
  var CONSENT_KEY = 'aa_consent';
  var C = {};
  window.RLClarity = C;

  /** A regra: pacote (rede local) ou host de produção. */
  C.allowed = function (hostname, bundle) {
    return !!bundle || String(hostname || '').toLowerCase() === PROD_HOST;
  };

  C.target = function (bundle) {
    return bundle ? 'bundle' : 'web';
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

  /** Sala, papel e alvo da gravação. Sem window.clarity, não faz nada. */
  C.tag = function (roomId, role) {
    try {
      var c = window.clarity;
      if (typeof c !== 'function') return;
      c('set', 'room', String(roomId));
      c('set', 'role', String(role));
      c('set', 'target', C.target(C.bundle));
    } catch (e) {
      /* tags nunca quebram a tela */
    }
  };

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

  /** Chamado uma vez por página: carrega (se a regra manda), marca o alvo e aplica a escolha. */
  C.start = function (bundle) {
    C.bundle = !!bundle;
    if (C.allowed(window.location.hostname, C.bundle)) loadScript();
    try {
      if (typeof window.clarity === 'function') window.clarity('set', 'target', C.target(C.bundle));
    } catch (e) {
      /* marcação nunca quebra a tela */
    }
    C.applyStored();
  };

  var self = document.getElementById('rl-clarity');
  C.start(!!self && self.getAttribute('data-bundle') === '1');
})(window, document);
