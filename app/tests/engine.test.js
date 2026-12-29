/*
 * ============================================================================
 * LIAR'S DICE – PHASE 1: AUTOMATISCHE REGEL-TESTS
 * ============================================================================
 * Prüft alle Spielregeln, Randfälle und die Aktionen-Schnittstelle.
 * Ausführbar direkt mit macOS JavaScriptCore (jsc) oder Node.js.
 */

(function () {
  "use strict";

  // Lädt engine.js und controller.js je nach Laufzeitumgebung (jsc oder Node).
  if (typeof load === "function") {
    load("app/js/engine.js");
    load("app/js/controller.js");
  } else if (typeof require === "function") {
    require("../js/engine.js");
    require("../js/controller.js");
  }

  const Engine = globalThis.LiarsDiceEngine;
  const Controller = globalThis.LiarsDiceController;

  const log = typeof print === "function" ? print : console.log;

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (!condition) {
      throw new Error(message || "Assertion fehlgeschlagen");
    }
  }

  function assertEqual(actual, expected, message) {
    if (actual !== expected) {
      throw new Error(
        (message ? message + " – " : "") +
          "Erwartet: " +
          JSON.stringify(expected) +
          ", erhalten: " +
          JSON.stringify(actual)
      );
    }
  }

  function runTest(name, fn) {
    try {
      fn();
      passed += 1;
      log("  [OK] " + name);
    } catch (err) {
      failed += 1;
      log("  [FEHLER] " + name + "\n       -> " + err.message);
    }
  }

  // Hilfsfunktion: deterministischer Zufallszahlen-Generator für reproduzierbare Tests
  function makeSequenceRng(values) {
    let idx = 0;
    return function () {
      const val = values[idx % values.length];
      idx += 1;
      return val;
    };
  }

  log("=== Liar's Dice – Phase 1 Regel-Tests ===");

  // ### TEST 1: Exakte Reihenfolge der 30 U-Spielfelder & 110 Gebote
  runTest("U-Spielfeld hat exakt 30 Felder in der richtigen Reihenfolge", function () {
    const expectedLabels = [
      "1", "1★", "2",
      "3", "2★", "4",
      "5", "3★", "6",
      "7", "4★", "8",
      "9", "5★", "10",
      "11", "6★", "12",
      "13", "7★", "14",
      "15", "8★", "16",
      "17", "9★", "18",
      "19", "10★", "20",
    ];

    assertEqual(Engine.BOARD_FIELDS.length, 30, "Anzahl Felder");
    for (let i = 0; i < expectedLabels.length; i += 1) {
      assertEqual(Engine.BOARD_FIELDS[i].label, expectedLabels[i], "Feld " + i);
    }

    // 20 Zahlenfelder * 5 Untergebote + 10 Sternfelder * 1 Gebot = 110 Gebote
    assertEqual(Engine.ALL_BIDS.length, 110, "Gesamtanzahl Gebote");
    assertEqual(Engine.ALL_BIDS[0].label, "1× die 1", "Erstes Gebot");
    assertEqual(Engine.ALL_BIDS[4].label, "1× die 5", "Fünftes Gebot");
    assertEqual(Engine.ALL_BIDS[5].label, "1× ★", "Sechstes Gebot (erster Stern)");
    assertEqual(Engine.ALL_BIDS[6].label, "2× die 1", "Siebtes Gebot");
    assertEqual(Engine.ALL_BIDS[109].label, "20× die 5", "Letztes Gebot");
  });

  // ### TEST 2: Spielstart, Würfelzahl & zufälliger Startspieler
  runTest("Neues Spiel erstellt 3-4 Spieler mit je 5 Würfeln (1-6) und Startspieler", function () {
    const rng = makeSequenceRng([0.0, 0.2, 0.4, 0.6, 0.99]); // erzeugt 1,2,3,4,6
    const state = Engine.createGame(["Anna", "Ben", "Clara", "Dave"], { rng: rng });

    assertEqual(state.phase, "PLAYING");
    assertEqual(state.roundNumber, 1);
    assertEqual(state.players.length, 4);
    assertEqual(Engine.getTotalDiceInPlay(state.players), 20);
    assertEqual(Engine.canCallLiar(state), false, "Lüge am Rundenstart gesperrt");

    for (let i = 0; i < state.players.length; i += 1) {
      const p = state.players[i];
      assertEqual(p.diceCount, 5);
      assertEqual(p.dice.length, 5);
      for (let d = 0; d < p.dice.length; d += 1) {
        assert(p.dice[d] >= 1 && p.dice[d] <= 6, "Würfelwert zwischen 1 und 6");
      }
    }
  });

  // ### TEST 3: "Höher wetten" & Ausgrauen kleinerer Felder/Unterkategorien
  runTest("Höher wetten sperrt niedrigere Felder & Untergebote, erlaubt Überspringen", function () {
    const state0 = Engine.createGame(["Anna", "Ben", "Clara"], {
      rng: makeSequenceRng([0.0]), // Startspieler = Index 0 (Anna)
    });

    // Anna bietet "1× die 3" (Feld 0 = "1", face = 3)
    const r1 = Engine.placeBid(state0, "player-1", 0, 3);
    assert(r1.ok, "1× die 3 sollte gültig sein");
    const state1 = r1.state;

    // Feld 0 ("1") bleibt wählbar, aber nur noch mit 1×4 und 1×5!
    assertEqual(Engine.isFieldSelectable(state1, 0), true, "Feld 1 bleibt für 1×4/1×5 offen");
    const availField0 = Engine.getAvailableBidsForField(state1, 0);
    assertEqual(availField0.length, 2, "Nur 1×4 und 1×5 übrig");
    assertEqual(availField0[0].face, 4);
    assertEqual(availField0[1].face, 5);

    // Niedrigeres oder gleiches Gebot (1×3) muss abgelehnt werden
    const badBid = Engine.placeBid(state1, "player-2", 0, 3);
    assertEqual(badBid.ok, false, "Gleiches Gebot abgelehnt");

    // Falscher Spieler darf nicht bieten
    const wrongPlayer = Engine.placeBid(state1, "player-1", 0, 4);
    assertEqual(wrongPlayer.ok, false, "Nicht-aktiver Spieler abgelehnt");

    // Ben bietet "1× die 5" -> danach ist Feld 0 ("1") komplett gesperrt!
    const r2 = Engine.placeBid(state1, "player-2", 0, 5);
    assert(r2.ok, "1× die 5 gültig");
    assertEqual(Engine.isFieldSelectable(r2.state, 0), false, "Feld 1 nach 1×5 komplett gesperrt");
    assertEqual(Engine.isFieldSelectable(r2.state, 1), true, "Feld 1★ ist offen");

    // Clara überspringt beliebig viele Felder direkt auf "3★" (Feldindex 7)
    assertEqual(Engine.BOARD_FIELDS[7].label, "3★");
    const r3 = Engine.placeBid(r2.state, "player-3", 7);
    assert(r3.ok, "Überspringen auf 3★ gültig");
    assertEqual(Engine.isFieldSelectable(r3.state, 7), false, "3★ jetzt gesperrt");
    assertEqual(Engine.isFieldSelectable(r3.state, 6), false, "Feld 5 unter 3★ gesperrt");
    assertEqual(Engine.isFieldSelectable(r3.state, 8), true, "Feld 6 über 3★ offen");
  });

  // ### TEST 4: Wahrheitsprüfung mit Stern-Joker vs. reines Stern-Gebot
  runTest("Sterne zählen als Joker bei Zahlengeboten, bei Sterngeboten nur Sterne", function () {
    const players = [
      { id: "player-1", eliminated: false, dice: [4, 4, 1, 2, 3] }, // 2× die 4
      { id: "player-2", eliminated: false, dice: [6, 1, 2, 5, 3] }, // 1× Stern (6)
      { id: "player-3", eliminated: false, dice: [2, 2, 5, 5, 1] }, // keine 4, kein Stern
    ];

    // Aussage "3× die 4": 2× echte 4 + 1× Stern = 3 -> WAHR
    const bid3x4 = Engine.findBid(3, 4); // Feldindex 3 ist "3"
    assertEqual(bid3x4.label, "3× die 4");
    const eval3x4 = Engine.evaluateBid(players, bid3x4);
    assertEqual(eval3x4.exactNumberCount, 2);
    assertEqual(eval3x4.starCount, 1);
    assertEqual(eval3x4.actualCount, 3);
    assertEqual(eval3x4.isTruthful, true, "2×4 + 1×★ erfüllt 3×4");
    assertEqual(eval3x4.matchingPositions.length, 3);

    // Aussage "4× die 4": nur 3 vorhanden -> FALSCH
    const bid4x4 = Engine.findBid(5, 4); // Feldindex 5 ist "4"
    assertEqual(bid4x4.label, "4× die 4");
    const eval4x4 = Engine.evaluateBid(players, bid4x4);
    assertEqual(eval4x4.actualCount, 3);
    assertEqual(eval4x4.isTruthful, false, "Nur 3 vorhanden, 4×4 ist falsch");

    // Aussage "1× ★": 1 Stern vorhanden -> WAHR
    const bid1Star = Engine.findBid(1);
    assertEqual(bid1Star.label, "1× ★");
    const eval1Star = Engine.evaluateBid(players, bid1Star);
    assertEqual(eval1Star.actualCount, 1);
    assertEqual(eval1Star.isTruthful, true);

    // Aussage "2× ★": nur 1 Stern vorhanden -> FALSCH
    const bid2Star = Engine.findBid(4);
    assertEqual(bid2Star.label, "2× ★");
    const eval2Star = Engine.evaluateBid(players, bid2Star);
    assertEqual(eval2Star.actualCount, 1);
    assertEqual(eval2Star.isTruthful, false, "Bei Sterngebot zählen nur echte Sterne");
  });

  // ### TEST 5: "Lüge!" – richtiger Zweifel, falscher Zweifel & Regel 1.1 (nächster Starter)
  runTest("Lüge-Auflösung: richtiger Verlierer & nächste Runde startet immer nach Anzweifler", function () {
    const baseState = Engine.createGame(["Anna", "Ben", "Clara", "Dave"], {
      rng: makeSequenceRng([0.0]), // Start = Anna (Index 0)
    });

    // Feste Würfel setzen: insgesamt genau 2× die 3 (1× echte 3 + 1× Stern)
    baseState.players[0].dice = [3, 1, 1, 2, 2];
    baseState.players[1].dice = [6, 1, 2, 2, 5];
    baseState.players[2].dice = [1, 1, 2, 5, 5];
    baseState.players[3].dice = [1, 2, 2, 5, 5];

    // Fall A: Anna bietet "2× die 3" (WAHR), Ben drückt "Lüge" -> Ben verliert 1 Würfel!
    const bidA = Engine.placeBid(baseState, "player-1", 2, 3); // Feldindex 2 = "2"
    assert(bidA.ok);
    const revA = Engine.callLiar(bidA.state, "player-2");
    assert(revA.ok);
    assertEqual(revA.state.phase, "REVEAL");
    assertEqual(revA.state.lastResolution.evaluation.isTruthful, true);
    assertEqual(revA.state.lastResolution.loserId, "player-2", "Ben verliert bei falschem Zweifel");
    assertEqual(revA.state.players[1].diceCount, 4, "Ben hat noch 4 Würfel");
    assertEqual(revA.state.players[1].dice.length, 5, "Während REVEAL bleiben alle 5 Würfel sichtbar");
    // Regel 1.1: Nach Ben (Index 1) ist Clara (Index 2) dran!
    assertEqual(revA.state.nextRoundStarterIndex, 2, "Nach Ben startet Clara");

    const nextA = Engine.startNextRound(revA.state, { rng: makeSequenceRng([0.3]) });
    assert(nextA.ok);
    assertEqual(nextA.state.phase, "PLAYING");
    assertEqual(nextA.state.roundNumber, 2);
    assertEqual(nextA.state.activePlayerIndex, 2, "Clara beginnt Runde 2");
    assertEqual(nextA.state.players[1].dice.length, 4, "Ben würfelt in Runde 2 nur noch 4 Würfel");

    // Fall B: Anna bietet "3× die 3" (FALSCH), Ben drückt "Lüge" -> Anna verliert 1 Würfel!
    const bidB = Engine.placeBid(baseState, "player-1", 3, 3); // Feldindex 3 = "3"
    assert(bidB.ok);
    const revB = Engine.callLiar(bidB.state, "player-2");
    assert(revB.ok);
    assertEqual(revB.state.lastResolution.evaluation.isTruthful, false);
    assertEqual(revB.state.lastResolution.loserId, "player-1", "Anna verliert bei echter Lüge");
    assertEqual(revB.state.players[0].diceCount, 4, "Anna hat noch 4 Würfel");
    // Regel 1.1: Auch wenn Ben recht hatte, startet nach Ben (Index 1) im Uhrzeigersinn Clara (Index 2)!
    assertEqual(revB.state.nextRoundStarterIndex, 2, "Regel 1.1: Nach Ben startet immer Clara");
  });

  // ### TEST 6: Höchstgebot 20×5 & Gebot über Gesamtwürfelzahl (Regel 1.3)
  runTest("Gebote über aktueller Würfelzahl sind erlaubt; bei 20×5 muss Lüge gedrückt werden", function () {
    const state = Engine.createGame(["Anna", "Ben", "Clara"], {
      rng: makeSequenceRng([0.0]), // 3 Spieler = 15 Würfel
    });

    // Anna blufft 20× die 5 (Feldindex 29 = "20", face = 5) obwohl es nur 15 Würfel gibt
    assertEqual(Engine.BOARD_FIELDS[29].label, "20");
    const r1 = Engine.placeBid(state, "player-1", 29, 5);
    assert(r1.ok, "20×5 darf als Bluff geboten werden");
    assertEqual(Engine.mustCallLiar(r1.state), true, "Nach 20×5 ist nur noch Lüge möglich");
    assertEqual(Engine.isFieldSelectable(r1.state, 29), false, "Kein Feld mehr wählbar");

    // Ben deckt die offensichtliche Lüge auf
    const r2 = Engine.callLiar(r1.state, "player-2");
    assert(r2.ok);
    assertEqual(r2.state.lastResolution.evaluation.isTruthful, false);
    assertEqual(r2.state.lastResolution.loserId, "player-1");
  });

  // ### TEST 7: Ausscheiden, Überspringen & Spielende (Sieger)
  runTest("Spieler mit 0 Würfeln scheidet aus, wird übersprungen und letzter Spieler gewinnt", function () {
    const state = Engine.createGame(["Anna", "Ben", "Clara"], {
      rng: makeSequenceRng([0.0]), // Start = Anna
    });

    // Ben und Clara haben nur noch 1 Würfel
    state.players[0].diceCount = 2;
    state.players[0].dice = [1, 1];
    state.players[1].diceCount = 1;
    state.players[1].dice = [2];
    state.players[2].diceCount = 1;
    state.players[2].dice = [3];

    // Anna bietet "1× die 1" (WAHR, es gibt 2), Ben drückt Lüge -> Ben scheidet aus!
    const s1 = Engine.placeBid(state, "player-1", 0, 1).state;
    const s2 = Engine.callLiar(s1, "player-2").state;
    assertEqual(s2.phase, "REVEAL");
    assertEqual(s2.players[1].eliminated, true, "Ben ist ausgeschieden");
    assertEqual(s2.lastResolution.loserEliminated, true);
    assertEqual(s2.nextRoundStarterIndex, 2, "Nach Ben kommt Clara dran");

    const s3 = Engine.startNextRound(s2, { rng: makeSequenceRng([0.0]) }).state;
    assertEqual(s3.players[1].dice.length, 0, "Ausgeschiedener Ben bekommt keine Würfel");
    assertEqual(s3.activePlayerIndex, 2, "Clara ist dran");

    // Clara bietet "5× die 5" (FALSCH, alle Würfel sind 1), als Nächste ist Anna dran (Ben wird übersprungen!)
    const s4 = Engine.placeBid(s3, "player-3", 6, 5).state; // Feld 6 = "5"
    assertEqual(s4.activePlayerIndex, 0, "Ausgeschiedener Ben wurde übersprungen -> Anna dran");

    const s5 = Engine.callLiar(s4, "player-1").state;
    assertEqual(s5.phase, "GAME_OVER", "Nur noch Anna übrig -> GAME_OVER");
    assertEqual(s5.winnerId, "player-1", "Anna gewinnt das Spiel");
  });

  // ### TEST 8: Sichtschutz (Public vs. Private View) & LocalGameController
  runTest("Controller & Sichtschutz: öffentliche Ansicht versteckt Würfel bis REVEAL", function () {
    const ctrl = Controller.createLocalController({ rng: makeSequenceRng([0.0, 0.2, 0.4, 0.6, 0.99]) });
    let notificationCount = 0;
    ctrl.subscribe(function () {
      notificationCount += 1;
    });

    const startRes = ctrl.dispatch({ type: "START_GAME", playerNames: ["Max", "Lisa", "Tom"] });
    assert(startRes.ok);
    assertEqual(notificationCount, 1);

    const pub = ctrl.getPublicState();
    assertEqual(pub.players[0].dice, null, "Öffentliche Ansicht versteckt Würfel während PLAYING");
    assertEqual(pub.players[1].dice, null);

    // Privates Spicken liefert nur die eigenen 5 Würfel
    const priv = ctrl.getPrivateDice("player-1");
    assertEqual(priv.dice.length, 5, "Private Ansicht zeigt eigene 5 Würfel");

    // Zug + Lüge über Controller
    const activeId = pub.players[pub.activePlayerIndex].id;
    const bidRes = ctrl.dispatch({ type: "PLACE_BID", playerId: activeId, fieldIndex: 0, face: 1 });
    assert(bidRes.ok);

    const pubAfterBid = ctrl.getPublicState();
    const nextId = pubAfterBid.players[pubAfterBid.activePlayerIndex].id;
    const liarRes = ctrl.dispatch({ type: "CALL_LIAR", playerId: nextId });
    assert(liarRes.ok);

    const pubReveal = ctrl.getPublicState();
    assertEqual(pubReveal.phase, "REVEAL");
    assert(Array.isArray(pubReveal.players[0].dice), "Bei REVEAL sind alle Würfel öffentlich sichtbar");
    assertEqual(pubReveal.players[0].dice.length, 5);
  });

  log("=== Ergebnis: " + passed + " bestanden, " + failed + " fehlgeschlagen ===");
  if (failed > 0) {
    throw new Error(failed + " Test(s) fehlgeschlagen.");
  }
})();
