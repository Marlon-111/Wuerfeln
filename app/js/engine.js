/*
 * ============================================================================
 * LIAR'S DICE – PHASE 1: SPIELLOGIK (REGEL-KERN)
 * ============================================================================
 * Diese Datei enthält ausschließlich die reinen Spielregeln und Daten.
 * Sie kennt KEINEN Bildschirm, KEIN HTML und KEIN Netzwerk.
 * Dadurch funktioniert sie jetzt direkt offline auf dem iPad und lässt sich
 * später genauso für eine Handy-Lobby mit Server nutzen.
 */

(function (globalScope) {
  "use strict";

  // ### BLOCK 1: Grundkonstanten & Aufbau des U-Spielfelds
  // Jeder Spieler startet mit 5 Würfeln. Die Zahlen 1-5 sind normale Augen,
  // die 6 steht intern für den Stern (★).
  const DICE_PER_PLAYER = 5;
  const STAR_VALUE = 6;
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 4;

  // Wir bauen die exakt 30 Felder des U-Spielfelds in ihrer festen Reihenfolge:
  // 1, 1★, 2, 3, 2★, 4, 5, 3★, 6, ..., 18, 19, 10★, 20
  // Gleichzeitig entsteht die Liste ALL_BIDS mit allen 110 möglichen Geboten
  // in streng aufsteigender Wertigkeit (Rang 0 bis 109).
  const BOARD_FIELDS = [];
  const ALL_BIDS = [];

  function addNumberField(count) {
    const fieldIndex = BOARD_FIELDS.length;
    const minRank = ALL_BIDS.length;

    for (let face = 1; face <= 5; face += 1) {
      ALL_BIDS.push({
        rank: ALL_BIDS.length,
        fieldIndex: fieldIndex,
        type: "number",
        count: count,
        face: face,
        label: count + "× die " + face,
        shortLabel: count + "×" + face,
      });
    }

    const maxRank = ALL_BIDS.length - 1;
    BOARD_FIELDS.push({
      fieldIndex: fieldIndex,
      type: "number",
      count: count,
      label: String(count),
      minRank: minRank,
      maxRank: maxRank,
    });
  }

  function addStarField(starCount) {
    const fieldIndex = BOARD_FIELDS.length;
    const rank = ALL_BIDS.length;

    ALL_BIDS.push({
      rank: rank,
      fieldIndex: fieldIndex,
      type: "star",
      count: starCount,
      face: STAR_VALUE,
      label: starCount + "× ★",
      shortLabel: starCount + "★",
    });

    BOARD_FIELDS.push({
      fieldIndex: fieldIndex,
      type: "star",
      count: starCount,
      label: starCount + "★",
      minRank: rank,
      maxRank: rank,
    });
  }

  for (let starStep = 1; starStep <= 10; starStep += 1) {
    addNumberField(starStep * 2 - 1); // 1, 3, 5, ..., 19
    addStarField(starStep);           // 1★, 2★, ..., 10★
    addNumberField(starStep * 2);     // 2, 4, 6, ..., 20
  }

  const MAX_BID_RANK = ALL_BIDS.length - 1; // Rang 109 = "20× die 5"

  // ### BLOCK 2: Hilfsfunktionen für Würfel & Zufall
  // rng ist standardmäßig Math.random, kann aber in Tests ersetzt werden,
  // damit Würfelergebnisse reproduzierbar geprüft werden können.
  function rollSingleDie(rng) {
    const randomFn = typeof rng === "function" ? rng : Math.random;
    return Math.floor(randomFn() * 6) + 1;
  }

  function rollDice(count, rng) {
    const result = [];
    for (let i = 0; i < count; i += 1) {
      result.push(rollSingleDie(rng));
    }
    return result;
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  // ### BLOCK 3: Gebote finden & prüfen ("höher wetten")
  // Sucht das passende Gebot-Objekt zu einem Feld (und einer Würfelzahl 1-5 bei Zahlenfeldern).
  function findBid(fieldIndex, face) {
    const field = BOARD_FIELDS[fieldIndex];
    if (!field) {
      return null;
    }

    if (field.type === "star") {
      return ALL_BIDS[field.minRank];
    }

    if (typeof face !== "number" || face < 1 || face > 5) {
      return null;
    }

    const rank = field.minRank + (face - 1);
    return ALL_BIDS[rank] || null;
  }

  // Prüft, ob ein Hauptfeld auf dem U-Brett noch mindestens ein höheres Gebot zulässt.
  // Ist das nicht der Fall, wird das Feld in der Oberfläche ausgegraut.
  function isFieldSelectable(state, fieldIndex) {
    if (!state || state.phase !== "PLAYING") {
      return false;
    }
    const field = BOARD_FIELDS[fieldIndex];
    if (!field) {
      return false;
    }
    const currentRank = state.currentBid ? state.currentBid.rank : -1;
    return field.maxRank > currentRank;
  }

  // Gibt alle erlaubten Unter-Gebote für ein angetipptes Feld zurück
  // (bei Zahlenfeldern die noch gültigen aus Z×1..Z×5, bei Sternfeldern das eine Stern-Gebot).
  function getAvailableBidsForField(state, fieldIndex) {
    if (!isFieldSelectable(state, fieldIndex)) {
      return [];
    }
    const field = BOARD_FIELDS[fieldIndex];
    const currentRank = state.currentBid ? state.currentBid.rank : -1;
    const bids = [];

    for (let rank = field.minRank; rank <= field.maxRank; rank += 1) {
      if (rank > currentRank) {
        bids.push(ALL_BIDS[rank]);
      }
    }
    return bids;
  }

  // "Lüge" ist erlaubt, sobald es in dieser Runde bereits mindestens ein Gebot gibt.
  function canCallLiar(state) {
    return Boolean(state && state.phase === "PLAYING" && state.currentBid !== null);
  }

  // Beim allerhöchsten Gebot (20× die 5) kann niemand mehr erhöhen – man MUSS "Lüge" drücken.
  function mustCallLiar(state) {
    return Boolean(
      state &&
      state.phase === "PLAYING" &&
      state.currentBid !== null &&
      state.currentBid.rank >= MAX_BID_RANK
    );
  }

  // ### BLOCK 4: Wahrheitsprüfung einer Aussage (inkl. Stern-Joker)
  // Bei einer Zahl (1-5) zählen alle Würfel mit dieser Zahl PLUS alle Sterne (6).
  // Bei einem Stern-Gebot zählen ausschließlich echte Sterne (6).
  function evaluateBid(players, bid) {
    let exactNumberCount = 0;
    let starCount = 0;
    const matchingPositions = [];

    for (let p = 0; p < players.length; p += 1) {
      const player = players[p];
      if (player.eliminated) {
        continue;
      }

      for (let d = 0; d < player.dice.length; d += 1) {
        const value = player.dice[d];
        const isStar = value === STAR_VALUE;

        if (bid.type === "star") {
          if (isStar) {
            starCount += 1;
            matchingPositions.push({
              playerId: player.id,
              dieIndex: d,
              value: value,
              isWildcard: false,
            });
          }
        } else {
          if (value === bid.face) {
            exactNumberCount += 1;
            matchingPositions.push({
              playerId: player.id,
              dieIndex: d,
              value: value,
              isWildcard: false,
            });
          } else if (isStar) {
            starCount += 1;
            matchingPositions.push({
              playerId: player.id,
              dieIndex: d,
              value: value,
              isWildcard: true,
            });
          }
        }
      }
    }

    const actualCount = bid.type === "star" ? starCount : exactNumberCount + starCount;

    return {
      actualCount: actualCount,
      exactNumberCount: exactNumberCount,
      starCount: starCount,
      isTruthful: actualCount >= bid.count,
      matchingPositions: matchingPositions,
    };
  }

  // ### BLOCK 5: Spieler-Reihenfolge (im Uhrzeigersinn, Ausgeschiedene überspringen)
  function getActivePlayers(players) {
    return players.filter(function (player) {
      return !player.eliminated && player.diceCount > 0;
    });
  }

  function getNextActivePlayerIndex(players, fromIndex) {
    const total = players.length;
    for (let step = 1; step <= total; step += 1) {
      const candidateIndex = (fromIndex + step) % total;
      const candidate = players[candidateIndex];
      if (!candidate.eliminated && candidate.diceCount > 0) {
        return candidateIndex;
      }
    }
    return -1;
  }

  function getTotalDiceInPlay(players) {
    return players.reduce(function (sum, player) {
      return sum + (player.eliminated ? 0 : player.diceCount);
    }, 0);
  }

  // ### BLOCK 6: Neues Spiel starten
  // Legt 2-4 Spieler an, wählt zufällig den Startspieler und würfelt Runde 1 aus.
  function createGame(playerNames, options) {
    const opts = options || {};
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;

    if (!Array.isArray(playerNames) || playerNames.length < MIN_PLAYERS || playerNames.length > MAX_PLAYERS) {
      throw new Error("Es müssen zwischen " + MIN_PLAYERS + " und " + MAX_PLAYERS + " Spieler teilnehmen.");
    }

    const players = playerNames.map(function (rawName, index) {
      const cleaned = typeof rawName === "string" ? rawName.trim() : "";
      return {
        id: "player-" + (index + 1),
        seatIndex: index,
        name: cleaned || "Spieler " + (index + 1),
        diceCount: DICE_PER_PLAYER,
        dice: rollDice(DICE_PER_PLAYER, rng),
        eliminated: false,
      };
    });

    const startIndex = Math.floor(rng() * players.length);

    return {
      phase: "PLAYING", // "PLAYING" | "REVEAL" | "GAME_OVER"
      roundNumber: 1,
      players: players,
      activePlayerIndex: startIndex,
      roundStarterIndex: startIndex,
      nextRoundStarterIndex: null,
      currentBid: null,
      lastBidderIndex: null,
      bidHistory: [],
      lastResolution: null,
      winnerId: null,
    };
  }

  // ### BLOCK 7: Spielzug – Gebot abgeben
  // Prüft, ob der richtige Spieler dran ist und das neue Gebot echt höher liegt.
  function placeBid(state, playerId, fieldIndex, face) {
    if (!state || state.phase !== "PLAYING") {
      return { ok: false, error: "Aktuell kann kein Gebot abgegeben werden." };
    }

    const activePlayer = state.players[state.activePlayerIndex];
    if (!activePlayer || activePlayer.id !== playerId) {
      return { ok: false, error: "Du bist gerade nicht am Zug." };
    }

    const bid = findBid(fieldIndex, face);
    if (!bid) {
      return { ok: false, error: "Ungültiges Spielfeld oder ungültige Würfelzahl." };
    }

    const currentRank = state.currentBid ? state.currentBid.rank : -1;
    if (bid.rank <= currentRank) {
      return { ok: false, error: "Dein Gebot muss höher sein als das aktuelle Gebot." };
    }

    const nextState = cloneState(state);
    nextState.currentBid = bid;
    nextState.lastBidderIndex = nextState.activePlayerIndex;
    nextState.bidHistory.push({
      playerId: activePlayer.id,
      playerName: activePlayer.name,
      bid: bid,
    });
    nextState.activePlayerIndex = getNextActivePlayerIndex(
      nextState.players,
      nextState.activePlayerIndex
    );

    return { ok: true, state: nextState };
  }

  // ### BLOCK 8: Spielzug – "Lüge!" drücken & Runde auflösen
  // Deckt alle Würfel auf, zieht dem Verlierer 1 Würfel ab und legt fest,
  // wer die nächste Runde beginnt (im Uhrzeigersinn nach dem Anzweifler).
  function callLiar(state, playerId) {
    if (!state || state.phase !== "PLAYING") {
      return { ok: false, error: "Aktuell kann keine Aussage angezweifelt werden." };
    }

    if (state.currentBid === null || state.lastBidderIndex === null) {
      return { ok: false, error: "Es gibt noch keine Aussage zum Anzweifeln." };
    }

    const challengerIndex = state.activePlayerIndex;
    const challenger = state.players[challengerIndex];
    if (!challenger || challenger.id !== playerId) {
      return { ok: false, error: "Nur der aktive Spieler darf auf Lüge drücken." };
    }

    const nextState = cloneState(state);
    const bidderIndex = nextState.lastBidderIndex;
    const evaluation = evaluateBid(nextState.players, nextState.currentBid);

    // Wahr -> Anzweifler verliert 1 Würfel. Falsch -> Bieter verliert 1 Würfel.
    const loserIndex = evaluation.isTruthful ? challengerIndex : bidderIndex;
    const winnerOfRoundIndex = evaluation.isTruthful ? bidderIndex : challengerIndex;
    const loser = nextState.players[loserIndex];

    loser.diceCount = Math.max(0, loser.diceCount - 1);
    const loserEliminated = loser.diceCount === 0;
    if (loserEliminated) {
      loser.eliminated = true;
    }

    // Wichtig: Die Würfel der gerade gespielten Runde bleiben in `player.dice`
    // erhalten, damit beim Aufdecken alle in Ruhe nachzählen können.
    nextState.lastResolution = {
      roundNumber: nextState.roundNumber,
      bid: nextState.currentBid,
      bidderIndex: bidderIndex,
      bidderId: nextState.players[bidderIndex].id,
      bidderName: nextState.players[bidderIndex].name,
      challengerIndex: challengerIndex,
      challengerId: nextState.players[challengerIndex].id,
      challengerName: nextState.players[challengerIndex].name,
      loserIndex: loserIndex,
      loserId: loser.id,
      loserName: loser.name,
      loserEliminated: loserEliminated,
      winnerOfRoundId: nextState.players[winnerOfRoundIndex].id,
      winnerOfRoundName: nextState.players[winnerOfRoundIndex].name,
      evaluation: evaluation,
    };

    const remainingPlayers = getActivePlayers(nextState.players);
    if (remainingPlayers.length <= 1) {
      nextState.phase = "GAME_OVER";
      nextState.winnerId = remainingPlayers.length === 1 ? remainingPlayers[0].id : null;
      nextState.nextRoundStarterIndex = null;
    } else {
      nextState.phase = "REVEAL";
      // Regel 1.1: Egal ob die Aussage wahr oder falsch war – im Uhrzeigersinn
      // startet der nächste noch aktive Spieler nach dem, der "Lüge" gedrückt hat.
      nextState.nextRoundStarterIndex = getNextActivePlayerIndex(
        nextState.players,
        challengerIndex
      );
    }

    return { ok: true, state: nextState };
  }

  // ### BLOCK 9: Nächste Runde starten (nach dem Aufdecken)
  // Alle noch aktiven Spieler würfeln simultan mit ihrer neuen Würfelanzahl.
  function startNextRound(state, options) {
    const opts = options || {};
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;

    if (!state || state.phase !== "REVEAL") {
      return { ok: false, error: "Die nächste Runde kann erst nach dem Aufdecken gestartet werden." };
    }

    const nextState = cloneState(state);
    nextState.roundNumber += 1;
    nextState.phase = "PLAYING";
    nextState.currentBid = null;
    nextState.lastBidderIndex = null;
    nextState.bidHistory = [];
    nextState.lastResolution = null;

    for (let i = 0; i < nextState.players.length; i += 1) {
      const player = nextState.players[i];
      if (player.eliminated || player.diceCount <= 0) {
        player.eliminated = true;
        player.diceCount = 0;
        player.dice = [];
      } else {
        player.dice = rollDice(player.diceCount, rng);
      }
    }

    nextState.activePlayerIndex = nextState.nextRoundStarterIndex;
    nextState.roundStarterIndex = nextState.nextRoundStarterIndex;
    nextState.nextRoundStarterIndex = null;

    return { ok: true, state: nextState };
  }

  // ### BLOCK 10: Ansichten für Tisch & einzelne Spieler (Vorbereitung für spätere Handy-Lobby!)
  // getPublicView gibt nur das zurück, was alle am Tisch sehen dürfen:
  // während "PLAYING" sind die Würfel verdeckt, bei "REVEAL"/"GAME_OVER" offen.
  function getPublicView(state) {
    if (!state) {
      return null;
    }
    const revealDice = state.phase === "REVEAL" || state.phase === "GAME_OVER";
    const copy = cloneState(state);

    copy.players = copy.players.map(function (player) {
      return {
        id: player.id,
        seatIndex: player.seatIndex,
        name: player.name,
        diceCount: player.diceCount,
        eliminated: player.eliminated,
        dice: revealDice ? player.dice : null,
      };
    });

    copy.totalDiceInPlay = getTotalDiceInPlay(state.players);
    copy.canCallLiar = canCallLiar(state);
    copy.mustCallLiar = mustCallLiar(state);
    return copy;
  }

  // getPlayerPrivateView liefert die geheimen eigenen Würfel eines Spielers
  // (jetzt beim Gedrückthalten am iPad – später direkt für sein eigenes Handy).
  function getPlayerPrivateView(state, playerId) {
    if (!state) {
      return null;
    }
    const player = state.players.find(function (p) {
      return p.id === playerId;
    });
    if (!player) {
      return null;
    }
    return {
      playerId: player.id,
      name: player.name,
      diceCount: player.diceCount,
      eliminated: player.eliminated,
      dice: player.dice.slice(),
    };
  }

  // ### BLOCK 11: Export für Browser UND automatische Tests
  const LiarsDiceEngine = {
    DICE_PER_PLAYER: DICE_PER_PLAYER,
    STAR_VALUE: STAR_VALUE,
    MIN_PLAYERS: MIN_PLAYERS,
    MAX_PLAYERS: MAX_PLAYERS,
    BOARD_FIELDS: BOARD_FIELDS,
    ALL_BIDS: ALL_BIDS,
    MAX_BID_RANK: MAX_BID_RANK,
    rollDice: rollDice,
    findBid: findBid,
    isFieldSelectable: isFieldSelectable,
    getAvailableBidsForField: getAvailableBidsForField,
    canCallLiar: canCallLiar,
    mustCallLiar: mustCallLiar,
    evaluateBid: evaluateBid,
    getActivePlayers: getActivePlayers,
    getNextActivePlayerIndex: getNextActivePlayerIndex,
    getTotalDiceInPlay: getTotalDiceInPlay,
    createGame: createGame,
    placeBid: placeBid,
    callLiar: callLiar,
    startNextRound: startNextRound,
    getPublicView: getPublicView,
    getPlayerPrivateView: getPlayerPrivateView,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = LiarsDiceEngine;
  }
  globalScope.LiarsDiceEngine = LiarsDiceEngine;
})(typeof globalThis !== "undefined" ? globalThis : window);
