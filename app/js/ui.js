/*
 * ============================================================================
 * LIAR'S DICE – PHASE 2 & 3: OBERFLÄCHE, U-BRETT & TOUCH-BEDIENUNG
 * ============================================================================
 * Diese Datei kümmert sich ausschließlich um die Darstellung und Bedienung:
 * - Startmenü (2–4 Spieler & Namen)
 * - 30-Felder U-Spielfeld inkl. Unterauswahl & Ausgrauen
 * - 4 gedrehte Spieler-Stationen rund um das iPad
 * - Multitouch-sicheres "Gedrückthalten zum Spicken" (Hand-Mauer)
 * - Aufdeck-Ansicht mit leuchtenden Treffer-Würfeln
 */

(function () {
  "use strict";

  const Engine = window.LiarsDiceEngine;
  const ControllerFactory = window.LiarsDiceController;

  // ### BLOCK 1: Sitzordnung & Würfelaugen-Konfiguration
  // Im Uhrzeigersinn rund um das liegende iPad: Unten -> Links -> Oben -> Rechts
  const SEAT_LAYOUTS = {
    2: ["bottom", "top"],
    3: ["bottom", "left", "right"],
    4: ["bottom", "left", "top", "right"],
  };

  const SEAT_LABELS = {
    bottom: "Unten",
    left: "Links",
    top: "Oben",
    right: "Rechts",
  };

  // Klassische Würfelaugen im 3×3-Raster (Zellen 1 bis 9)
  const PIP_LAYOUTS = {
    1: [5],
    2: [3, 7],
    3: [3, 5, 7],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
  };

  // ### BLOCK 2: Zustand der Oberfläche & DOM-Referenzen
  const controller = ControllerFactory.createLocalController();

  let setupPlayerCount = 4;
  let savedNames = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4"];
  let selectedFieldIndex = null;
  let activeSeatMap = {}; // playerId -> "bottom" | "left" | "top" | "right"
  let stationRefs = {};   // playerId -> DOM-Referenzen (bleiben stabil für Multitouch!)

  // Speichert alle aktuell gedrückten Finger beim Spicken: pointerId -> playerId
  const activePeekPointers = new Map();

  const elSetupScreen = document.getElementById("setup-screen");
  const elGameScreen = document.getElementById("game-screen");
  const elPlayerInputs = document.getElementById("player-inputs");
  const elUBoard = document.getElementById("u-board");
  const elBoardHub = document.getElementById("board-hub");
  const elSeats = {
    top: document.getElementById("seat-top"),
    bottom: document.getElementById("seat-bottom"),
    left: document.getElementById("seat-left"),
    right: document.getElementById("seat-right"),
  };

  const fieldButtons = [];

  // ### BLOCK 3: Klassischen Würfel (Augen 1–5 oder Stern ★) erzeugen
  function createDieElement(value, sizeClass, matchState) {
    const die = document.createElement("span");
    die.className = "die " + (sizeClass || "die-sm");

    if (matchState === "exact") {
      die.classList.add("is-match");
    } else if (matchState === "wildcard") {
      die.classList.add("is-wildcard-match");
    } else if (matchState === "dimmed") {
      die.classList.add("is-dimmed");
    }

    if (value === Engine.STAR_VALUE) {
      die.classList.add("die-star");
      const star = document.createElement("span");
      star.className = "die-star-glyph";
      star.textContent = "★";
      die.appendChild(star);
      die.setAttribute("aria-label", "Stern");
      return die;
    }

    const activePips = PIP_LAYOUTS[value] || [];
    for (let cell = 1; cell <= 9; cell += 1) {
      const slot = document.createElement("span");
      if (activePips.indexOf(cell) !== -1) {
        slot.className = "pip";
      }
      die.appendChild(slot);
    }
    die.setAttribute("aria-label", "Würfel " + value);
    return die;
  }

  // ### BLOCK 4: Startmenü (Spielerzahl & Namen)
  function renderSetupInputs() {
    const seats = SEAT_LAYOUTS[setupPlayerCount];
    elPlayerInputs.innerHTML = "";

    for (let i = 0; i < setupPlayerCount; i += 1) {
      const row = document.createElement("div");
      row.className = "player-input-row";

      const badge = document.createElement("span");
      badge.className = "seat-badge";
      badge.textContent = SEAT_LABELS[seats[i]];

      const input = document.createElement("input");
      input.type = "text";
      input.className = "player-name-input";
      input.maxLength = 16;
      input.value = savedNames[i] || "Spieler " + (i + 1);
      input.placeholder = "Spieler " + (i + 1);
      input.dataset.index = String(i);
      input.addEventListener("input", function (e) {
        const idx = Number(e.target.dataset.index);
        savedNames[idx] = e.target.value;
      });

      row.appendChild(badge);
      row.appendChild(input);
      elPlayerInputs.appendChild(row);
    }
  }

  function initSetupScreen() {
    const countButtons = document.querySelectorAll(".count-btn");
    countButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        setupPlayerCount = Number(btn.dataset.count);
        countButtons.forEach(function (b) {
          b.classList.toggle("is-selected", b === btn);
        });
        renderSetupInputs();
      });
    });

    document.getElementById("btn-start-game").addEventListener("click", function () {
      const names = [];
      for (let i = 0; i < setupPlayerCount; i += 1) {
        const trimmed = (savedNames[i] || "").trim();
        names.push(trimmed || "Spieler " + (i + 1));
      }
      startNewMatch(names);
    });

    document.getElementById("btn-menu").addEventListener("click", function () {
      const state = controller.getPublicState();
      if (state && state.phase !== "GAME_OVER") {
        const ok = window.confirm("Aktuelle Partie beenden und zurück zum Startmenü?");
        if (!ok) {
          return;
        }
      }
      clearAllPeeks();
      selectedFieldIndex = null;
      controller.dispatch({ type: "RESET_GAME" });
      elGameScreen.classList.add("hidden");
      elSetupScreen.classList.remove("hidden");
    });

    renderSetupInputs();
  }

  // ### BLOCK 5: Das 30-Felder U-Spielfeld aufbauen
  // Berechnet für jedes der 30 Felder (0..29) die exakte Position im 14×9-Raster.
  function getUGridPosition(fieldIndex) {
    if (fieldIndex <= 7) {
      // Linker Arm: Spalte 1, von oben nach unten (Zeile 1..8)
      return { col: 1, row: fieldIndex + 1 };
    }
    if (fieldIndex <= 21) {
      // Unterer Balken: Zeile 9, von links nach rechts (Spalte 1..14)
      return { col: fieldIndex - 7, row: 9 };
    }
    // Rechter Arm: Spalte 14, von unten nach oben (Zeile 8..1)
    return { col: 14, row: 30 - fieldIndex };
  }

  function buildUBoardOnce() {
    if (fieldButtons.length > 0) {
      return;
    }

    for (let i = 0; i < Engine.BOARD_FIELDS.length; i += 1) {
      const field = Engine.BOARD_FIELDS[i];
      const pos = getUGridPosition(i);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "board-field" + (field.type === "star" ? " is-star" : "");
      btn.style.gridColumn = String(pos.col);
      btn.style.gridRow = String(pos.row);
      btn.dataset.fieldIndex = String(i);

      const mainLabel = document.createElement("span");
      mainLabel.className = "field-main-label";
      mainLabel.textContent = field.label;

      const subTag = document.createElement("span");
      subTag.className = "field-subtag hidden";

      btn.appendChild(mainLabel);
      btn.appendChild(subTag);

      btn.addEventListener("click", function () {
        handleBoardFieldClick(i);
      });

      elUBoard.appendChild(btn);
      fieldButtons.push({ button: btn, subTag: subTag });
    }
  }

  function handleBoardFieldClick(fieldIndex) {
    const state = controller.getPublicState();
    if (!state || state.phase !== "PLAYING") {
      return;
    }
    if (!Engine.isFieldSelectable(state, fieldIndex)) {
      return;
    }

    // Nochmaliges Tippen auf dasselbe Feld schließt die Unterauswahl wieder
    if (selectedFieldIndex === fieldIndex) {
      selectedFieldIndex = null;
    } else {
      selectedFieldIndex = fieldIndex;
    }
    updateBoardFields(state);
    renderBoardHub(state);
  }

  function updateBoardFields(state) {
    const currentBid = state.currentBid;

    for (let i = 0; i < Engine.BOARD_FIELDS.length; i += 1) {
      const entry = fieldButtons[i];
      const selectable = Engine.isFieldSelectable(state, i);
      const isCurrent = Boolean(currentBid && currentBid.fieldIndex === i);
      const isSelected = selectedFieldIndex === i && selectable;

      entry.button.disabled = !selectable;
      entry.button.classList.toggle("is-disabled", !selectable);
      entry.button.classList.toggle("is-current", isCurrent);
      entry.button.classList.toggle("is-selected", isSelected);

      if (isCurrent && currentBid.type === "number") {
        entry.subTag.textContent = "×" + currentBid.face;
        entry.subTag.classList.remove("hidden");
      } else {
        entry.subTag.textContent = "";
        entry.subTag.classList.add("hidden");
      }
    }
  }

  // ### BLOCK 6: Spieler-Stationen & Multitouch-sicheres Spicken ("Hand-Mauer")
  function isPlayerPeeking(playerId) {
    let peeking = false;
    activePeekPointers.forEach(function (pid) {
      if (pid === playerId) {
        peeking = true;
      }
    });
    return peeking;
  }

  function clearAllPeeks() {
    activePeekPointers.clear();
  }

  // Erstellt die 2–4 Spieler-Stationen einmalig zu Spielbeginn, damit
  // gedrückte Finger beim Spicken nicht durch DOM-Neuaufbau abreißen.
  function buildPlayerStations(state) {
    clearAllPeeks();
    stationRefs = {};
    activeSeatMap = {};

    elSeats.top.innerHTML = "";
    elSeats.bottom.innerHTML = "";
    elSeats.left.innerHTML = "";
    elSeats.right.innerHTML = "";

    elGameScreen.classList.remove("players-2", "players-3", "players-4");
    elGameScreen.classList.add("players-" + state.players.length);

    const seats = SEAT_LAYOUTS[state.players.length];

    state.players.forEach(function (player, idx) {
      const seatName = seats[idx];
      activeSeatMap[player.id] = seatName;

      const inner = document.createElement("div");
      inner.className = "station-inner";

      // Obere Zeile: Name, AM-ZUG-Badge, verbleibende Würfel
      const topRow = document.createElement("div");
      topRow.className = "station-top-row";

      const nameWrap = document.createElement("div");
      nameWrap.className = "station-name-wrap";

      const nameEl = document.createElement("span");
      nameEl.className = "station-name";
      nameEl.textContent = player.name;

      const statusPill = document.createElement("span");
      statusPill.className = "turn-pill hidden";

      nameWrap.appendChild(nameEl);
      nameWrap.appendChild(statusPill);

      const counterEl = document.createElement("div");
      counterEl.className = "dice-counter";

      topRow.appendChild(nameWrap);
      topRow.appendChild(counterEl);

      // Untere Zeile: Becher/Spick-Knopf (Gedrückthalten) + Lüge-Button
      const controlsRow = document.createElement("div");
      controlsRow.className = "station-controls-row";

      const peekBtn = document.createElement("button");
      peekBtn.type = "button";
      peekBtn.className = "peek-btn";
      peekBtn.setAttribute("aria-label", player.name + " Würfel ansehen (gedrückt halten)");

      const peekLabel = document.createElement("span");
      peekLabel.className = "peek-label";
      peekLabel.textContent = "Halten = Würfel";

      const peekTray = document.createElement("div");
      peekTray.className = "peek-dice-tray hidden";

      peekBtn.appendChild(peekLabel);
      peekBtn.appendChild(peekTray);

      // Touch- & Maus-Events für zuverlässiges Gedrückthalten (inkl. Multitouch)
      peekBtn.addEventListener("pointerdown", function (e) {
        const pub = controller.getPublicState();
        if (!pub || pub.phase !== "PLAYING") {
          return;
        }
        const currentPlayer = pub.players.find(function (p) {
          return p.id === player.id;
        });
        if (!currentPlayer || currentPlayer.eliminated) {
          return;
        }

        e.preventDefault();
        try {
          peekBtn.setPointerCapture(e.pointerId);
        } catch (_err) {}

        activePeekPointers.set(e.pointerId, player.id);
        renderStationDiceArea(player.id, pub);
      });

      function endPeekForPointer(e) {
        if (!activePeekPointers.has(e.pointerId)) {
          return;
        }
        const pid = activePeekPointers.get(e.pointerId);
        activePeekPointers.delete(e.pointerId);
        const pub = controller.getPublicState();
        if (pub) {
          renderStationDiceArea(pid, pub);
        }
      }

      peekBtn.addEventListener("pointerup", endPeekForPointer);
      peekBtn.addEventListener("pointercancel", endPeekForPointer);
      peekBtn.addEventListener("lostpointercapture", endPeekForPointer);
      peekBtn.addEventListener("contextmenu", function (e) {
        e.preventDefault();
      });

      // Der "Lüge!"-Button neben dem Würfelbecher
      const liarBtn = document.createElement("button");
      liarBtn.type = "button";
      liarBtn.className = "liar-btn";
      liarBtn.textContent = "Lüge!";
      liarBtn.addEventListener("click", function () {
        selectedFieldIndex = null;
        controller.dispatch({ type: "CALL_LIAR", playerId: player.id });
      });

      controlsRow.appendChild(peekBtn);
      controlsRow.appendChild(liarBtn);

      inner.appendChild(topRow);
      inner.appendChild(controlsRow);
      elSeats[seatName].appendChild(inner);

      stationRefs[player.id] = {
        inner: inner,
        statusPill: statusPill,
        counterEl: counterEl,
        peekBtn: peekBtn,
        peekLabel: peekLabel,
        peekTray: peekTray,
        liarBtn: liarBtn,
      };
    });
  }

  // Sicherheitsnetz: falls ein Finger außerhalb losgelassen oder die App gewechselt wird
  window.addEventListener("pointerup", function (e) {
    if (!activePeekPointers.has(e.pointerId)) {
      return;
    }
    const pid = activePeekPointers.get(e.pointerId);
    activePeekPointers.delete(e.pointerId);
    const pub = controller.getPublicState();
    if (pub) {
      renderStationDiceArea(pid, pub);
    }
  });

  window.addEventListener("blur", function () {
    if (activePeekPointers.size === 0) {
      return;
    }
    const affected = Array.from(new Set(activePeekPointers.values()));
    clearAllPeeks();
    const pub = controller.getPublicState();
    if (pub) {
      affected.forEach(function (pid) {
        renderStationDiceArea(pid, pub);
      });
    }
  });

  // Aktualisiert ausschließlich den Würfelbecher / die Würfel einer Station
  function renderStationDiceArea(playerId, publicState) {
    const ref = stationRefs[playerId];
    if (!ref) {
      return;
    }
    const player = publicState.players.find(function (p) {
      return p.id === playerId;
    });
    if (!player) {
      return;
    }

    const isRevealPhase = publicState.phase === "REVEAL" || publicState.phase === "GAME_OVER";

    if (isRevealPhase) {
      ref.peekBtn.classList.remove("is-peeking");
      ref.peekBtn.classList.add("is-revealed");
      ref.peekTray.innerHTML = "";

      if (!player.dice || player.dice.length === 0) {
        ref.peekLabel.textContent = "Ausgeschieden";
        ref.peekLabel.classList.remove("hidden");
        ref.peekTray.classList.add("hidden");
        return;
      }

      // Treffer-Positionen aus der Auflösung nachschlagen, damit passende Würfel leuchten
      const matches = (publicState.lastResolution && publicState.lastResolution.evaluation.matchingPositions) || [];
      ref.peekLabel.classList.add("hidden");
      ref.peekTray.classList.remove("hidden");

      player.dice.forEach(function (val, dieIdx) {
        const match = matches.find(function (m) {
          return m.playerId === player.id && m.dieIndex === dieIdx;
        });
        let matchState = "dimmed";
        if (match) {
          matchState = match.isWildcard ? "wildcard" : "exact";
        }
        ref.peekTray.appendChild(createDieElement(val, "die-sm", matchState));
      });
      return;
    }

    // Normale Spielphase (PLAYING): verdeckt – außer der Spieler hält gedrückt!
    ref.peekBtn.classList.remove("is-revealed");

    if (player.eliminated) {
      ref.peekBtn.classList.remove("is-peeking");
      ref.peekLabel.textContent = "Keine Würfel mehr";
      ref.peekLabel.classList.remove("hidden");
      ref.peekTray.classList.add("hidden");
      return;
    }

    if (isPlayerPeeking(player.id)) {
      const priv = controller.getPrivateDice(player.id);
      ref.peekBtn.classList.add("is-peeking");
      ref.peekLabel.classList.add("hidden");
      ref.peekTray.classList.remove("hidden");
      ref.peekTray.innerHTML = "";

      if (priv && Array.isArray(priv.dice)) {
        priv.dice.forEach(function (val) {
          ref.peekTray.appendChild(createDieElement(val, "die-sm", null));
        });
      }
    } else {
      ref.peekBtn.classList.remove("is-peeking");
      ref.peekLabel.textContent = "Halten = Würfel (" + player.diceCount + ")";
      ref.peekLabel.classList.remove("hidden");
      ref.peekTray.classList.add("hidden");
      ref.peekTray.innerHTML = "";
    }
  }

  function updateAllStations(publicState) {
    const isPlaying = publicState.phase === "PLAYING";

    publicState.players.forEach(function (player, idx) {
      const ref = stationRefs[player.id];
      if (!ref) {
        return;
      }

      const isActive = isPlaying && idx === publicState.activePlayerIndex;
      ref.inner.classList.toggle("is-active", isActive);
      ref.inner.classList.toggle("is-eliminated", player.eliminated && isPlaying);

      // Status-Badge (AM ZUG / Ausgeschieden)
      if (player.eliminated) {
        ref.statusPill.textContent = "Raus";
        ref.statusPill.className = "eliminated-pill";
      } else if (isActive) {
        ref.statusPill.textContent = "Am Zug";
        ref.statusPill.className = "turn-pill";
      } else {
        ref.statusPill.textContent = "";
        ref.statusPill.className = "turn-pill hidden";
      }

      // Visuelle Würfelanzeige (5 kleine Würfel-Punkte)
      ref.counterEl.innerHTML = "";
      for (let i = 0; i < Engine.DICE_PER_PLAYER; i += 1) {
        const cube = document.createElement("span");
        cube.className = "mini-cube" + (i >= player.diceCount ? " is-lost" : "");
        ref.counterEl.appendChild(cube);
      }

      // Lüge-Button: nur für den aktiven Spieler und nur wenn bereits ein Gebot vorliegt
      const canPressLiar = isActive && publicState.canCallLiar;
      ref.liarBtn.disabled = !canPressLiar;
      ref.liarBtn.classList.toggle("is-forced", canPressLiar && publicState.mustCallLiar);

      renderStationDiceArea(player.id, publicState);
    });
  }

  // ### BLOCK 7: Das Innenfeld des U-Bretts (Status, Unterauswahl & Auflösung)
  function renderBoardHub(state) {
    elBoardHub.innerHTML = "";

    // 1) Spielende (Sieger + finaler Aufdeck-Rückblick)
    if (state.phase === "GAME_OVER") {
      renderRevealOrGameOverHub(state);
      return;
    }

    // 2) Runden-Auflösung nach "Lüge!"
    if (state.phase === "REVEAL") {
      renderRevealOrGameOverHub(state);
      return;
    }

    // 3) Spieler hat ein Feld auf dem U angetippt -> Unterauswahl anzeigen!
    if (selectedFieldIndex !== null && Engine.isFieldSelectable(state, selectedFieldIndex)) {
      renderBidPickerHub(state, selectedFieldIndex);
      return;
    }

    // 4) Normaler Zug-Status & aktuelles Gebot
    const activePlayer = state.players[state.activePlayerIndex];
    const card = document.createElement("div");
    card.className = "hub-status-card";

    const meta = document.createElement("div");
    meta.className = "hub-meta";
    meta.innerHTML =
      "<span>Runde " +
      state.roundNumber +
      '</span><span class="hub-meta-dot">•</span><span>' +
      state.totalDiceInPlay +
      " Würfel im Spiel</span>";

    const turnBanner = document.createElement("div");
    turnBanner.className = "turn-banner";
    turnBanner.textContent = activePlayer.name + " ist am Zug";

    card.appendChild(meta);
    card.appendChild(turnBanner);

    if (state.currentBid) {
      const bidder = state.players[state.lastBidderIndex];
      const showcase = document.createElement("div");
      showcase.className = "current-bid-showcase";

      const countSpan = document.createElement("span");
      countSpan.className = "current-bid-count";
      countSpan.textContent = state.currentBid.count + "×";

      const dieFace = createDieElement(state.currentBid.face, "die-lg", null);

      showcase.appendChild(countSpan);
      showcase.appendChild(dieFace);
      card.appendChild(showcase);

      const byLine = document.createElement("div");
      byLine.className = "current-bid-by";
      byLine.textContent =
        "Aktuelle Aussage von " +
        bidder.name +
        (state.currentBid.type === "number" ? " (★ zählt als Joker)" : " (nur echte ★)");
      card.appendChild(byLine);

      const hint = document.createElement("div");
      if (state.mustCallLiar) {
        hint.className = "hub-hint is-urgent";
        hint.textContent = "Höchstgebot erreicht! " + activePlayer.name + " muss auf „Lüge!“ drücken.";
      } else {
        hint.className = "hub-hint";
        hint.textContent = "Wähle ein höheres Feld auf dem U-Brett oder drücke „Lüge!“.";
      }
      card.appendChild(hint);
    } else {
      const hint = document.createElement("div");
      hint.className = "hub-hint";
      hint.textContent =
        "Neue Runde! Tippe ein beliebiges Feld auf dem U-Brett an, um die erste Aussage zu machen.";
      card.appendChild(hint);
    }

    elBoardHub.appendChild(card);
  }

  function renderBidPickerHub(state, fieldIndex) {
    const field = Engine.BOARD_FIELDS[fieldIndex];
    const activePlayer = state.players[state.activePlayerIndex];
    const activeSeat = activeSeatMap[activePlayer.id] || "bottom";
    const availableBids = Engine.getAvailableBidsForField(state, fieldIndex);

    const card = document.createElement("div");
    card.className = "picker-card orient-" + activeSeat;

    const title = document.createElement("div");
    title.className = "picker-title";

    if (field.type === "star") {
      title.textContent = activePlayer.name + ": Stern-Aussage bestätigen";
      card.appendChild(title);

      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "star-confirm-btn";
      confirmBtn.appendChild(document.createTextNode(field.count + "×"));
      confirmBtn.appendChild(createDieElement(Engine.STAR_VALUE, "die-md", null));
      confirmBtn.appendChild(document.createTextNode("bieten"));

      confirmBtn.addEventListener("click", function () {
        selectedFieldIndex = null;
        controller.dispatch({
          type: "PLACE_BID",
          playerId: activePlayer.id,
          fieldIndex: fieldIndex,
        });
      });

      card.appendChild(confirmBtn);
    } else {
      title.textContent = activePlayer.name + ": " + field.count + "× welche Zahl?";
      card.appendChild(title);

      const subbidsWrap = document.createElement("div");
      subbidsWrap.className = "picker-subbids";

      const currentRank = state.currentBid ? state.currentBid.rank : -1;
      for (let face = 1; face <= 5; face += 1) {
        const bid = Engine.findBid(fieldIndex, face);
        const allowed = bid.rank > currentRank;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "subbid-btn";
        btn.disabled = !allowed;
        btn.appendChild(createDieElement(face, "die-md", null));

        const lbl = document.createElement("span");
        lbl.textContent = field.count + "×" + face;
        btn.appendChild(lbl);

        if (allowed) {
          btn.addEventListener("click", function () {
            selectedFieldIndex = null;
            controller.dispatch({
              type: "PLACE_BID",
              playerId: activePlayer.id,
              fieldIndex: fieldIndex,
              face: face,
            });
          });
        }
        subbidsWrap.appendChild(btn);
      }
      card.appendChild(subbidsWrap);

      if (availableBids.length === 0) {
        selectedFieldIndex = null;
      }
    }

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "picker-cancel-btn";
    cancelBtn.textContent = "Abbrechen";
    cancelBtn.addEventListener("click", function () {
      selectedFieldIndex = null;
      updateBoardFields(state);
      renderBoardHub(state);
    });
    card.appendChild(cancelBtn);

    elBoardHub.appendChild(card);
  }

  function renderRevealOrGameOverHub(state) {
    const res = state.lastResolution;
    const ev = res.evaluation;
    const isGameOver = state.phase === "GAME_OVER";
    const statusClass = ev.isTruthful ? "is-true" : "is-lie";

    const card = document.createElement("div");
    card.className = "reveal-card " + statusClass;

    if (isGameOver) {
      const winner = state.players.find(function (p) {
        return p.id === state.winnerId;
      });
      const winBanner = document.createElement("div");
      winBanner.className = "reveal-verdict is-winner";
      winBanner.textContent = "🏆 " + (winner ? winner.name : "Sieger") + " gewinnt!";
      card.appendChild(winBanner);
    }

    // Kompakte Ergebnis-Anzeige: Tatsächliche Anzahl + Würfelbild (grün = wahr, rot = falsch)
    const resultBox = document.createElement("div");
    resultBox.className = "reveal-result-box " + statusClass;

    const countEl = document.createElement("span");
    countEl.className = "reveal-result-count";
    countEl.textContent = ev.actualCount + "×";

    const dieEl = createDieElement(res.bid.face, "die-lg", null);

    resultBox.appendChild(countEl);
    resultBox.appendChild(dieEl);
    card.appendChild(resultBox);

    const penalty = document.createElement("div");
    penalty.className = "reveal-penalty";
    penalty.textContent = res.loserEliminated
      ? res.loserName + " ist raus"
      : res.loserName + " −1 Würfel";
    card.appendChild(penalty);

    const actions = document.createElement("div");
    actions.className = "reveal-actions";

    if (isGameOver) {
      const rematchBtn = document.createElement("button");
      rematchBtn.type = "button";
      rematchBtn.className = "btn-primary";
      rematchBtn.textContent = "Nochmal spielen";
      rematchBtn.addEventListener("click", function () {
        const names = state.players.map(function (p) {
          return p.name;
        });
        startNewMatch(names);
      });

      const menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.className = "btn-ghost";
      menuBtn.textContent = "Spieler ändern";
      menuBtn.addEventListener("click", function () {
        clearAllPeeks();
        controller.dispatch({ type: "RESET_GAME" });
        elGameScreen.classList.add("hidden");
        elSetupScreen.classList.remove("hidden");
      });

      actions.appendChild(rematchBtn);
      actions.appendChild(menuBtn);
    } else {
      const nextStarter = state.players[state.nextRoundStarterIndex];
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "btn-primary";
      nextBtn.textContent = "Nächste Runde (" + nextStarter.name + ")";
      nextBtn.addEventListener("click", function () {
        clearAllPeeks();
        selectedFieldIndex = null;
        controller.dispatch({ type: "NEXT_ROUND" });
      });
      actions.appendChild(nextBtn);
    }

    card.appendChild(actions);
    elBoardHub.appendChild(card);
  }

  // ### BLOCK 8: Gesamt-Render-Loop & Spielstart
  function renderGame(publicState) {
    if (!publicState) {
      return;
    }
    if (publicState.phase !== "PLAYING") {
      selectedFieldIndex = null;
      clearAllPeeks();
    }
    updateBoardFields(publicState);
    updateAllStations(publicState);
    renderBoardHub(publicState);
  }

  function startNewMatch(playerNames) {
    selectedFieldIndex = null;
    stationRefs = {};
    buildUBoardOnce();
    const res = controller.dispatch({ type: "START_GAME", playerNames: playerNames });
    if (!res.ok) {
      window.alert(res.error);
      return;
    }
    elSetupScreen.classList.add("hidden");
    elGameScreen.classList.remove("hidden");
    buildPlayerStations(res.state);
    renderGame(res.state);
  }

  // Auf jede Zustandsänderung aus dem Controller reagieren
  controller.subscribe(function (publicState) {
    if (publicState && Object.keys(stationRefs).length === publicState.players.length) {
      renderGame(publicState);
    }
  });

  // Startmenü initialisieren
  initSetupScreen();
})();
