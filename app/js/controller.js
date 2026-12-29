/*
 * ============================================================================
 * LIAR'S DICE – PHASE 1: AKTIONEN-SCHALTER (LOKALER CONTROLLER)
 * ============================================================================
 * Die Oberfläche spricht niemals direkt mit den Innereien der Spiellogik,
 * sondern schickt klare Aktionen an diesen Controller.
 *
 * Warum?
 * - Jetzt (1 iPad, offline): LocalGameController führt die Regeln lokal aus.
 * - Später (iPad + Handys + Python-Server): Ein RemoteGameController ersetzt
 *   einfach diese Datei und schickt dieselben Aktionen per WebSocket an den Server.
 */

(function (globalScope) {
  "use strict";

  // ### BLOCK 1: Verbindung zum Regel-Kern
  function getEngine() {
    if (globalScope.LiarsDiceEngine) {
      return globalScope.LiarsDiceEngine;
    }
    if (typeof require === "function") {
      return require("./engine.js");
    }
    throw new Error("LiarsDiceEngine wurde noch nicht geladen.");
  }

  // ### BLOCK 2: Lokaler Spiel-Controller
  function createLocalController(options) {
    const engine = getEngine();
    const opts = options || {};
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;

    let currentState = null;
    const listeners = [];

    function notify() {
      const publicState = engine.getPublicView(currentState);
      for (let i = 0; i < listeners.length; i += 1) {
        listeners[i](publicState);
      }
    }

    // Registriert eine Oberfläche, die bei jeder Änderung neu gezeichnet wird.
    function subscribe(listener) {
      if (typeof listener !== "function") {
        throw new Error("Listener muss eine Funktion sein.");
      }
      listeners.push(listener);
      return function unsubscribe() {
        const idx = listeners.indexOf(listener);
        if (idx >= 0) {
          listeners.splice(idx, 1);
        }
      };
    }

    // Führt eine standardisierte Aktion aus und meldet Erfolg oder Fehlermeldung zurück.
    function dispatch(action) {
      if (!action || typeof action.type !== "string") {
        return { ok: false, error: "Ungültige Aktion." };
      }

      if (action.type === "START_GAME") {
        try {
          currentState = engine.createGame(action.playerNames, { rng: rng });
          notify();
          return { ok: true, state: engine.getPublicView(currentState) };
        } catch (err) {
          return { ok: false, error: err.message };
        }
      }

      if (action.type === "RESET_GAME") {
        currentState = null;
        notify();
        return { ok: true, state: null };
      }

      if (action.type === "PLACE_BID") {
        const result = engine.placeBid(
          currentState,
          action.playerId,
          action.fieldIndex,
          action.face
        );
        if (!result.ok) {
          return result;
        }
        currentState = result.state;
        notify();
        return { ok: true, state: engine.getPublicView(currentState) };
      }

      if (action.type === "CALL_LIAR") {
        const result = engine.callLiar(currentState, action.playerId);
        if (!result.ok) {
          return result;
        }
        currentState = result.state;
        notify();
        return { ok: true, state: engine.getPublicView(currentState) };
      }

      if (action.type === "NEXT_ROUND") {
        const result = engine.startNextRound(currentState, { rng: rng });
        if (!result.ok) {
          return result;
        }
        currentState = result.state;
        notify();
        return { ok: true, state: engine.getPublicView(currentState) };
      }

      return { ok: false, error: "Unbekannte Aktion: " + action.type };
    }

    // Gibt den öffentlichen Tisch-Zustand zurück (Würfel verdeckt während PLAYING).
    function getPublicState() {
      return engine.getPublicView(currentState);
    }

    // Gibt die geheimen Würfel eines einzelnen Spielers zurück (für Gedrückthalten).
    function getPrivateDice(playerId) {
      return engine.getPlayerPrivateView(currentState, playerId);
    }

    // Gibt den vollständigen internen Zustand zurück (nur für Tests/Debugging).
    function getDebugState() {
      return currentState;
    }

    return {
      dispatch: dispatch,
      subscribe: subscribe,
      getPublicState: getPublicState,
      getPrivateDice: getPrivateDice,
      getDebugState: getDebugState,
    };
  }

  // ### BLOCK 3: Export
  const LiarsDiceController = {
    createLocalController: createLocalController,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = LiarsDiceController;
  }
  globalScope.LiarsDiceController = LiarsDiceController;
})(typeof globalThis !== "undefined" ? globalThis : window);
