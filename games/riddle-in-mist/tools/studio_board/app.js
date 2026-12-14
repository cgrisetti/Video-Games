(() => {
  "use strict";

  const VERDICTS = ["UNDECIDED", "APPROVE", "ITERATE", "KILL"];
  const STATUSES = ["done", "in_progress", "next", "blocked", "planned"];

  const state = {
    view: "roadmap",
    roadmap: null,
    evalLog: [],
    boards: [],
    assets: { concepts: [], captures: [], mockups: [] },
    playtestPins: [],
    handoffs: [],
    audioManifest: null,
    glbModels: [],
    activeBoardId: null,
    board: null,
    tool: "select", // select | hand | arrow | pen
    penColor: "#e09a4b",
    selected: null, // { kind: 'card'|'frame'|'arrow', id }
    arrowFromId: null,
    liveMockupIds: new Set(),
    undoStack: [],
    redoStack: [],
    saveTimer: null,
    spaceHeld: false,
  };

  // DOM helpers
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function uid(prefix) {
    return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function setSaveBadge(status, label) {
    const el = $("#save-indicator");
    el.className = `pill ${status}`;
    el.textContent = label;
  }

  function repoUrl(relPath) {
    if (!relPath) return "";
    return `/repo/${relPath.replace(/^\/+/, "")}`;
  }

  function allImageAssets() {
    return [...(state.assets.concepts || []), ...(state.assets.captures || [])];
  }

  async function apiGet(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return res.json();
  }

  async function apiPost(url, body) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return res.json();
  }

  // ==================== BOOTSTRAP ====================
  async function loadAllState(preferredBoardId = null) {
    try {
      const data = await apiGet("/api/state");
      state.roadmap = data.roadmap;
      state.evalLog = data.eval_log || [];
      state.boards = data.boards || [];
      state.assets = data.assets || { concepts: [], captures: [], mockups: [] };
      state.playtestPins = data.playtest_pins || [];
      state.handoffs = data.handoffs || [];
      state.audioManifest = data.audio_manifest || null;
      state.glbModels = data.glb_models || [];
      renderRoadmap();
      populateBoardSelect();
      const nextBoard =
        preferredBoardId ||
        state.activeBoardId ||
        (state.boards[0] ? state.boards[0].id : null);
      if (nextBoard) {
        await loadBoard(nextBoard);
      }
      setSaveBadge("ok", "Synced");
    } catch (err) {
      console.error(err);
      setSaveBadge("warn", "Load Error");
      toast(`Failed to load studio state: ${err.message}`);
    }
  }

  function switchView(viewName) {
    state.view = viewName;
    $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
    $("#view-roadmap").classList.toggle("hidden", viewName !== "roadmap");
    $("#view-canvas").classList.toggle("hidden", viewName !== "canvas");
    $("#canvas-bar-controls").classList.toggle("hidden", viewName !== "canvas");
    if (viewName === "canvas" && state.board) {
      applyViewport();
      renderCanvas();
    }
  }

  // ==================== ROADMAP VIEW ====================
  async function persistRoadmap() {
    state.roadmap.updated_at = todayIso();
    setSaveBadge("warn", "Saving roadmap...");
    try {
      await apiPost("/api/roadmap", state.roadmap);
      setSaveBadge("ok", "Saved docs/ROADMAP.json");
    } catch (err) {
      setSaveBadge("warn", "Save failed");
      toast(`Roadmap save error: ${err.message}`);
    }
  }

  function renderRoadmap() {
    const rm = state.roadmap;
    if (!rm) return;

    const evalMap = {};
    for (const r of state.evalLog) evalMap[r.milestone] = r;
    const latest = state.evalLog[state.evalLog.length - 1];

    $("#rm-vision").textContent = rm.vision_one_liner || rm.project;

    let totalItems = 0;
    let doneItems = 0;
    for (const ms of rm.milestones || []) {
      for (const it of ms.items || []) {
        totalItems += 1;
        if (it.status === "done") doneItems += 1;
      }
    }

    const metricsEl = $("#rm-metrics");
    metricsEl.innerHTML = "";
    const pills = [
      { cls: "warn", text: `Current Focus: ${rm.current_focus_id || "—"}` },
      { cls: "ok", text: `Progress: ${doneItems} / ${totalItems} Sub-Milestones` },
      latest
        ? {
            cls: "ok",
            text: `Layer 1: ${latest.gut_tests} GUT Tests (${latest.gut_assertions.toLocaleString()} Assertions)`,
          }
        : null,
      {
        cls: "muted",
        text: `Boards: ${state.boards.length} · Mockups: ${(state.assets.mockups || []).length} · Concepts: ${(state.assets.concepts || []).length} · .glb: ${state.glbModels.length} · Audio Cues: ${(state.audioManifest?.cues || []).length}`,
      },
    ].filter(Boolean);

    for (const p of pills) {
      const s = document.createElement("span");
      s.className = `pill ${p.cls}`;
      s.textContent = p.text;
      metricsEl.appendChild(s);
    }

    // Disciplines
    const discGrid = $("#disciplines-grid");
    discGrid.innerHTML = "";
    for (const d of rm.disciplines || []) {
      const card = document.createElement("div");
      card.className = "disc-card";
      card.innerHTML = `
        <div class="disc-top">
          <span>${escapeHtml(d.label)}</span>
          <span class="badge ${d.status === "strong" ? "done" : d.status === "missing" ? "blocked" : "next"}">${d.score}%</span>
        </div>
        <div class="disc-bar"><div class="disc-fill ${escapeHtml(d.status)}" style="width:${Math.max(4, d.score)}%"></div></div>
        <div class="disc-summary">${escapeHtml(d.summary)}</div>
      `;
      discGrid.appendChild(card);
    }

    // Milestones Swimlanes
    const msGrid = $("#milestones-grid");
    msGrid.innerHTML = "";
    for (const ms of rm.milestones || []) {
      const doneInMs = (ms.items || []).filter((i) => i.status === "done").length;
      const col = document.createElement("div");
      col.className = "ms-col";
      col.innerHTML = `
        <div class="ms-col-head">
          <div class="ms-col-title">
            <h3>${escapeHtml(ms.title)}</h3>
            <span class="badge ${escapeHtml(ms.status)}">${doneInMs}/${(ms.items || []).length}</span>
          </div>
          <div class="ms-col-sub">${escapeHtml(ms.subtitle || "")}</div>
        </div>
      `;

      for (const item of ms.items || []) {
        const ev = evalMap[item.id];
        const isFocus = rm.current_focus_id === item.id;
        const sub = document.createElement("div");
        sub.className = `sub-card${isFocus ? " is-focus" : ""}`;

        const top = document.createElement("div");
        top.className = "sub-top";
        top.innerHTML = `<span class="sub-id">${escapeHtml(item.id)}${isFocus ? " · FOCUS" : ""}</span>`;

        const sel = document.createElement("select");
        sel.className = "status-select";
        for (const st of STATUSES) {
          const opt = document.createElement("option");
          opt.value = st;
          opt.textContent = st;
          if (item.status === st) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener("change", () => {
          item.status = sel.value;
          // Auto-recompute parent milestone status
          const sts = ms.items.map((x) => x.status);
          if (sts.every((s) => s === "done")) ms.status = "done";
          else if (sts.some((s) => s === "done" || s === "in_progress" || s === "next")) ms.status = "in_progress";
          else ms.status = "planned";
          renderRoadmap();
          persistRoadmap();
        });
        top.appendChild(sel);
        sub.appendChild(top);

        const titleEl = document.createElement("div");
        titleEl.className = "sub-title";
        titleEl.textContent = item.title;
        sub.appendChild(titleEl);

        const badges = document.createElement("div");
        badges.className = "sub-badges";
        badges.innerHTML = `
          <span class="badge topo">${escapeHtml(item.topology || "TBD")}</span>
          <span class="badge">${escapeHtml(item.model_tier || "high")}</span>
          ${ev ? `<span class="badge done">${ev.gut_tests} GUT · ${ev.final_verdict}</span>` : ""}
          ${(item.depends_on || []).length ? `<span class="badge">← ${escapeHtml(item.depends_on.join(", "))}</span>` : ""}
        `;
        const focusBtn = document.createElement("button");
        focusBtn.className = "focus-btn";
        focusBtn.textContent = isFocus ? "★ Focus" : "Set Focus";
        focusBtn.addEventListener("click", () => {
          rm.current_focus_id = item.id;
          renderRoadmap();
          persistRoadmap();
        });
        badges.appendChild(focusBtn);
        sub.appendChild(badges);

        const sumEl = document.createElement("div");
        sumEl.className = "sub-summary";
        sumEl.textContent = item.summary || "";
        sub.appendChild(sumEl);

        if ((item.acceptance || []).length) {
          const ul = document.createElement("ul");
          ul.className = "acc-list";
          for (const acc of item.acceptance) {
            const li = document.createElement("li");
            if (acc.done) li.classList.add("checked");
            const lbl = document.createElement("label");
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = !!acc.done;
            cb.addEventListener("change", () => {
              acc.done = cb.checked;
              li.classList.toggle("checked", acc.done);
              persistRoadmap();
            });
            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(acc.text));
            li.appendChild(lbl);
            ul.appendChild(li);
          }
          sub.appendChild(ul);
        }

        if ((item.artifacts || []).length) {
          const chips = document.createElement("div");
          chips.className = "artifact-chips";
          for (const art of item.artifacts) {
            const btn = document.createElement("button");
            btn.className = "chip";
            const base = art.split("/").pop();
            btn.title = art;
            btn.textContent = art.endsWith(".png") ? `🖼 ${base}` : art.endsWith(".html") ? `🖥 ${base}` : `📄 ${base}`;
            btn.addEventListener("click", () => openArtifactPreview(art));
            chips.appendChild(btn);
          }
          sub.appendChild(chips);
        }

        col.appendChild(sub);
      }
      msGrid.appendChild(col);
    }

    renderPinsAndHandoffs();
  }

  function renderPinsAndHandoffs() {
    const grid = $("#pins-handoffs-grid");
    if (!grid) return;
    grid.innerHTML = "";

    const hasPins = state.playtestPins.length > 0;
    const hasHandoffs = state.handoffs.length > 0;

    if (!hasPins && !hasHandoffs) {
      const empty = document.createElement("div");
      empty.className = "disc-card";
      empty.innerHTML = `
        <div class="disc-top"><span>Ready for Playtest Pins &amp; Handoffs</span><span class="badge done">Active</span></div>
        <div class="disc-summary">
          • Press <code>F9</code> in Godot while playtesting to drop spatial pins (screenshot + position + surface + camera + FSM events) into <code>docs/playtest_pins/</code>.<br/>
          • Designer briefs &amp; Builder reports in <code>.agents/handoffs/</code> appear here automatically.
        </div>
      `;
      grid.appendChild(empty);
      return;
    }

    for (const h of state.handoffs) {
      const card = document.createElement("div");
      card.className = "disc-card";
      card.innerHTML = `
        <div class="disc-top">
          <span>📄 ${escapeHtml(h.name)}</span>
          <span class="badge ${h.verdict === "PASS" ? "done" : "next"}">${escapeHtml(h.verdict || h.status || "handoff")}</span>
        </div>
        <div class="disc-summary">${escapeHtml(h.milestone || "")} · ${escapeHtml(h.role || "")} · <code>${escapeHtml(h.file)}</code></div>
      `;
      const btn = document.createElement("button");
      btn.className = "chip";
      btn.style.marginTop = "8px";
      btn.textContent = "Preview Handoff";
      btn.addEventListener("click", () => openArtifactPreview(h.file));
      card.appendChild(btn);
      grid.appendChild(card);
    }

    for (const pin of state.playtestPins.slice(0, 8)) {
      const pos = pin.player_pos || [0, 0, 0];
      const card = document.createElement("div");
      card.className = "disc-card";
      card.innerHTML = `
        <div class="disc-top">
          <span>📍 ${escapeHtml(pin.pin_id || "pin")}</span>
          <span class="badge topo">${escapeHtml(pin.domain_id || "?")}</span>
        </div>
        <div class="disc-summary">
          Pos (${pos[0]}, ${pos[1]}, ${pos[2]}) · ${escapeHtml(pin.surface_id || "")} · ${escapeHtml(pin.camera_state || "")}
          ${pin.myth_state ? ` · Myth: ${escapeHtml(pin.myth_state)}` : ""}
        </div>
      `;
      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;";
      if (pin.image_rel) {
        const viewBtn = document.createElement("button");
        viewBtn.className = "chip";
        viewBtn.textContent = "🖼 View PNG";
        viewBtn.addEventListener("click", () => openArtifactPreview(pin.image_rel));
        row.appendChild(viewBtn);
      }
      const sendBtn = document.createElement("button");
      sendBtn.className = "chip";
      sendBtn.textContent = "Pin to Canvas →";
      sendBtn.addEventListener("click", () => sendPlaytestPinToCanvas(pin));
      row.appendChild(sendBtn);
      card.appendChild(row);
      grid.appendChild(card);
    }
  }

  function sendPlaytestPinToCanvas(pin) {
    switchView("canvas");
    if (!state.board) return;
    snapshotForUndo();
    const pos = pin.player_pos || [0, 0, 0];
    const events = (pin.recent_events || []).slice(-5).join("\n• ");
    const card = {
      id: uid("pin"),
      type: "beat",
      x: 120,
      y: 120,
      w: 360,
      h: 350,
      beat_num: "F9 PIN",
      title: `${pin.pin_id} (${pin.domain_id || "world"})`,
      camera_state: `${pin.camera_state || "?"} · ${pin.surface_id || "?"}`,
      audio_cue: `Pos (${pos[0]}, ${pos[1]}, ${pos[2]})`,
      image: pin.image_rel || "",
      body: `${pin.note || "Playtest observation"}\n\nRecent events:\n• ${events || "(none)"}`,
      verdict: "ITERATE",
    };
    state.board.cards.push(card);
    state.selected = { kind: "card", id: card.id };
    renderCanvas();
    renderInspector();
    scheduleBoardSave();
    toast(`Dropped ${pin.pin_id} onto ${state.board.id} canvas`);
  }

  function openArtifactPreview(relPath) {
    const modal = $("#modal-overlay");
    const content = $("#modal-content");
    $("#modal-title").textContent = relPath;
    const url = repoUrl(relPath);
    $("#modal-popout").href = url;
    content.innerHTML = "";
    if (relPath.endsWith(".png") || relPath.endsWith(".jpg") || relPath.endsWith(".webp")) {
      const img = document.createElement("img");
      img.src = url;
      content.appendChild(img);
    } else if (relPath.endsWith(".html")) {
      const iframe = document.createElement("iframe");
      iframe.src = url;
      content.appendChild(iframe);
    } else {
      fetch(url)
        .then((r) => r.text())
        .then((txt) => {
          const pre = document.createElement("pre");
          pre.style.cssText =
            "margin:0;padding:18px;width:100%;height:100%;overflow:auto;color:#d6dde7;font-size:12px;line-height:1.5;";
          pre.textContent = txt;
          content.appendChild(pre);
        });
    }
    modal.classList.remove("hidden");
  }

  // ==================== CANVAS & BOARD PERSISTENCE ====================
  function populateBoardSelect() {
    const sel = $("#board-select");
    sel.innerHTML = "";
    for (const b of state.boards) {
      const opt = document.createElement("option");
      opt.value = b.id;
      opt.textContent = `${b.title} (${b.card_count})`;
      if (b.id === state.activeBoardId) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  async function loadBoard(boardId) {
    try {
      const b = await apiGet(`/api/boards/${encodeURIComponent(boardId)}`);
      state.activeBoardId = boardId;
      state.board = b;
      state.board.viewport = b.viewport || { x: 80, y: 60, zoom: 0.85 };
      state.board.frames = b.frames || [];
      state.board.cards = b.cards || [];
      state.board.arrows = b.arrows || [];
      state.board.strokes = b.strokes || [];
      state.selected = null;
      state.arrowFromId = null;
      state.undoStack = [];
      state.redoStack = [];
      populateBoardSelect();
      applyViewport();
      renderCanvas();
      renderInspector();
    } catch (err) {
      toast(`Could not load board ${boardId}: ${err.message}`);
    }
  }

  function snapshotForUndo() {
    if (!state.board) return;
    state.undoStack.push(JSON.stringify(state.board));
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack = [];
  }

  function undo() {
    if (!state.undoStack.length) return;
    state.redoStack.push(JSON.stringify(state.board));
    state.board = JSON.parse(state.undoStack.pop());
    state.selected = null;
    applyViewport();
    renderCanvas();
    renderInspector();
    scheduleBoardSave();
  }

  function redo() {
    if (!state.redoStack.length) return;
    state.undoStack.push(JSON.stringify(state.board));
    state.board = JSON.parse(state.redoStack.pop());
    state.selected = null;
    applyViewport();
    renderCanvas();
    renderInspector();
    scheduleBoardSave();
  }

  function scheduleBoardSave() {
    if (!state.board || !state.activeBoardId) return;
    setSaveBadge("warn", "Unsaved...");
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(async () => {
      try {
        state.board.updated_at = todayIso();
        await apiPost(`/api/boards/${encodeURIComponent(state.activeBoardId)}`, state.board);
        setSaveBadge("ok", `Saved ${state.activeBoardId}.board.json`);
      } catch (err) {
        setSaveBadge("warn", "Save failed");
        toast(`Board save failed: ${err.message}`);
      }
    }, 350);
  }

  function applyViewport() {
    if (!state.board) return;
    const vp = state.board.viewport;
    $("#canvas-world").style.transform = `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`;
    const stage = $("#canvas-stage");
    const gridSize = Math.max(10, 24 * vp.zoom);
    stage.style.backgroundSize = `${gridSize}px ${gridSize}px`;
    stage.style.backgroundPosition = `${vp.x % gridSize}px ${vp.y % gridSize}px`;
    $("#zoom-readout").textContent = `${Math.round(vp.zoom * 100)}%`;
  }

  function screenToWorld(clientX, clientY) {
    const rect = $("#canvas-stage").getBoundingClientRect();
    const vp = state.board.viewport;
    return {
      x: (clientX - rect.left - vp.x) / vp.zoom,
      y: (clientY - rect.top - vp.y) / vp.zoom,
    };
  }

  function fitCanvasToContent() {
    if (!state.board) return;
    const boxes = [
      ...state.board.frames.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h })),
      ...state.board.cards.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
    ];
    if (!boxes.length) {
      state.board.viewport = { x: 80, y: 60, zoom: 0.9 };
      applyViewport();
      return;
    }
    const minX = Math.min(...boxes.map((b) => b.x)) - 60;
    const minY = Math.min(...boxes.map((b) => b.y)) - 70;
    const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + 60;
    const maxY = Math.max(...boxes.map((b) => b.y + b.h)) + 90;
    const rect = $("#canvas-stage").getBoundingClientRect();
    const zx = rect.width / Math.max(200, maxX - minX);
    const zy = rect.height / Math.max(200, maxY - minY);
    const zoom = Math.max(0.28, Math.min(1.15, Math.min(zx, zy)));
    state.board.viewport = {
      x: (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom,
      zoom,
    };
    applyViewport();
    scheduleBoardSave();
  }

  function setTool(toolName) {
    state.tool = toolName;
    state.arrowFromId = null;
    $$(".dock-btn[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === toolName));
    const stage = $("#canvas-stage");
    stage.classList.remove("tool-select", "tool-hand", "tool-arrow", "tool-pen");
    stage.classList.add(`tool-${toolName}`);
    $("#pen-palette").classList.toggle("hidden", toolName !== "pen");
    renderCards();
  }

  function renderCanvas() {
    if (!state.board) return;
    renderFrames();
    renderCards();
    renderArrows();
    renderStrokes();
  }

  function renderFrames() {
    const layer = $("#frames-layer");
    layer.innerHTML = "";
    for (const fr of state.board.frames || []) {
      const el = document.createElement("div");
      el.className = `board-frame${state.selected?.kind === "frame" && state.selected.id === fr.id ? " selected" : ""}`;
      el.style.left = `${fr.x}px`;
      el.style.top = `${fr.y}px`;
      el.style.width = `${fr.w}px`;
      el.style.height = `${fr.h}px`;

      const lbl = document.createElement("div");
      lbl.className = "frame-label";
      lbl.textContent = fr.title || "Section";
      lbl.addEventListener("pointerdown", (e) => startItemDrag(e, "frame", fr));
      el.appendChild(lbl);

      const rz = document.createElement("div");
      rz.className = "resize-handle";
      rz.addEventListener("pointerdown", (e) => startItemResize(e, "frame", fr, 220, 140));
      el.appendChild(rz);

      layer.appendChild(el);
    }
  }

  function renderCards() {
    const layer = $("#cards-layer");
    layer.innerHTML = "";

    for (const card of state.board.cards || []) {
      const el = document.createElement("div");
      const isSelected = state.selected?.kind === "card" && state.selected.id === card.id;
      const isArrowSrc = state.arrowFromId === card.id;
      el.className = `canvas-card type-${card.type}${card.type === "sticky" ? ` sticky-${card.color || "amber"}` : ""}${isSelected ? " selected" : ""}${isArrowSrc ? " arrow-source" : ""}`;
      el.style.left = `${card.x}px`;
      el.style.top = `${card.y}px`;
      el.style.width = `${card.w}px`;
      el.style.height = `${card.h}px`;
      el.dataset.id = card.id;

      // Arrow click mode
      el.addEventListener("pointerdown", (e) => {
        if (state.tool === "arrow") {
          e.stopPropagation();
          handleArrowCardClick(card.id);
          return;
        }
        if (state.tool === "select") {
          state.selected = { kind: "card", id: card.id };
          renderInspector();
          $$(".canvas-card").forEach((n) => n.classList.toggle("selected", n.dataset.id === card.id));
        }
      });

      // Header
      const head = document.createElement("div");
      head.className = "card-head";
      head.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".verdict-chip") || state.tool !== "select") return;
        startItemDrag(e, "card", card);
      });

      const left = document.createElement("div");
      left.className = "card-head-left";
      const typeLabel =
        card.type === "ab_compare"
          ? "A/B"
          : card.type === "image_diff"
            ? "DIFF"
            : card.type === "beat"
              ? card.beat_num || "BEAT"
              : card.type.toUpperCase();
      left.innerHTML = `
        <span class="card-type-pill">${escapeHtml(typeLabel)}</span>
        <span class="card-title">${escapeHtml(card.title || "Untitled")}</span>
      `;
      head.appendChild(left);

      const vChip = document.createElement("button");
      const verdict = card.verdict || "UNDECIDED";
      vChip.className = `verdict-chip verdict-${verdict}`;
      vChip.textContent = verdict === "UNDECIDED" ? "Stamp" : verdict;
      vChip.title = "Click to cycle verdict stamp (UNDECIDED -> APPROVE -> ITERATE -> KILL)";
      vChip.addEventListener("click", (e) => {
        e.stopPropagation();
        snapshotForUndo();
        const nextIdx = (VERDICTS.indexOf(verdict) + 1) % VERDICTS.length;
        card.verdict = VERDICTS[nextIdx];
        renderCards();
        renderInspector();
        scheduleBoardSave();
      });
      head.appendChild(vChip);
      el.appendChild(head);

      // Body by card type
      const body = document.createElement("div");
      body.className = "card-body";

      if (card.type === "sticky") {
        const ta = document.createElement("textarea");
        ta.className = "sticky-textarea";
        ta.value = card.body || "";
        ta.placeholder = "Write note for designer/builder...";
        ta.addEventListener("input", () => {
          card.body = ta.value;
          scheduleBoardSave();
        });
        body.appendChild(ta);
      } else if (card.type === "beat") {
        if (card.camera_state || card.audio_cue) {
          const meta = document.createElement("div");
          meta.className = "beat-meta";
          if (card.camera_state) meta.innerHTML += `<span class="badge topo">📷 ${escapeHtml(card.camera_state)}</span>`;
          if (card.audio_cue) meta.innerHTML += `<span class="badge">♫ ${escapeHtml(card.audio_cue)}</span>`;
          body.appendChild(meta);
        }
        if (card.image) {
          const img = document.createElement("img");
          img.className = "beat-img";
          img.src = repoUrl(card.image);
          img.addEventListener("dblclick", () => openArtifactPreview(card.image));
          body.appendChild(img);
        }
        const notes = document.createElement("div");
        notes.className = "beat-notes";
        notes.textContent = card.body || "";
        body.appendChild(notes);
      } else if (card.type === "image") {
        if (card.image) {
          const img = document.createElement("img");
          img.className = "pin-img";
          img.src = repoUrl(card.image);
          img.addEventListener("dblclick", () => openArtifactPreview(card.image));
          body.appendChild(img);
        }
        if (card.body) {
          const cap = document.createElement("div");
          cap.className = "muted-small";
          cap.textContent = card.body;
          body.appendChild(cap);
        }
      } else if (card.type === "image_diff") {
        const split = typeof card.split === "number" ? card.split : 50;
        const wrap = document.createElement("div");
        wrap.className = "diff-wrap";

        const rightImg = document.createElement("img");
        rightImg.className = "diff-img-base";
        rightImg.src = repoUrl(card.right_image);
        wrap.appendChild(rightImg);

        const clip = document.createElement("div");
        clip.className = "diff-clip";
        clip.style.clipPath = `inset(0 ${100 - split}% 0 0)`;
        const leftImg = document.createElement("img");
        leftImg.className = "diff-img-top";
        leftImg.src = repoUrl(card.left_image);
        clip.appendChild(leftImg);
        wrap.appendChild(clip);

        const divider = document.createElement("div");
        divider.className = "diff-divider";
        divider.style.left = `${split}%`;
        wrap.appendChild(divider);

        const tagL = document.createElement("span");
        tagL.className = "diff-tag left";
        tagL.textContent = card.left_label || "Concept";
        const tagR = document.createElement("span");
        tagR.className = "diff-tag right";
        tagR.textContent = card.right_label || "Engine";
        wrap.appendChild(tagL);
        wrap.appendChild(tagR);
        body.appendChild(wrap);

        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = "0";
        slider.max = "100";
        slider.value = String(split);
        slider.className = "diff-slider";
        slider.addEventListener("input", () => {
          const val = Number(slider.value);
          card.split = val;
          clip.style.clipPath = `inset(0 ${100 - val}% 0 0)`;
          divider.style.left = `${val}%`;
          scheduleBoardSave();
        });
        body.appendChild(slider);

        if (card.body) {
          const cap = document.createElement("div");
          cap.className = "muted-small";
          cap.textContent = card.body;
          body.appendChild(cap);
        }
      } else if (card.type === "ab_compare") {
        const grid = document.createElement("div");
        grid.className = "ab-grid";

        const makeCol = (key, title, txt, imgPath) => {
          const col = document.createElement("div");
          col.className = `ab-col${card.winner === key ? " winner" : ""}`;
          col.innerHTML = `<div class="ab-col-head"><span>${escapeHtml(title)}</span>${card.winner === key ? '<span class="badge done">WINNER</span>' : ""}</div>`;
          if (imgPath) {
            const im = document.createElement("img");
            im.src = repoUrl(imgPath);
            col.appendChild(im);
          }
          const p = document.createElement("p");
          p.textContent = txt || "";
          col.appendChild(p);
          return col;
        };

        grid.appendChild(makeCol("A", card.option_a_title || "Option A", card.option_a_body, card.option_a_image));
        grid.appendChild(makeCol("B", card.option_b_title || "Option B", card.option_b_body, card.option_b_image));
        body.appendChild(grid);

        const foot = document.createElement("div");
        foot.className = "ab-footer";
        for (const opt of ["A", "B", "BLEND"]) {
          const b = document.createElement("button");
          b.className = `pick-btn${card.winner === opt ? " active" : ""}`;
          b.textContent = opt === "BLEND" ? "Blend" : `Pick ${opt}`;
          b.addEventListener("click", (e) => {
            e.stopPropagation();
            snapshotForUndo();
            card.winner = card.winner === opt ? "" : opt;
            if (card.winner && card.verdict === "UNDECIDED") card.verdict = "APPROVE";
            renderCards();
            renderInspector();
            scheduleBoardSave();
          });
          foot.appendChild(b);
        }
        const rat = document.createElement("input");
        rat.className = "ab-rationale";
        rat.placeholder = "Why this won (read by game-designer)...";
        rat.value = card.rationale || "";
        rat.addEventListener("input", () => {
          card.rationale = rat.value;
          scheduleBoardSave();
        });
        foot.appendChild(rat);
        body.appendChild(foot);
      } else if (card.type === "mockup") {
        const isLive = state.liveMockupIds.has(card.id);
        const tb = document.createElement("div");
        tb.className = "mockup-toolbar";
        tb.innerHTML = `<span>${escapeHtml(card.mockup_path || "No mockup selected")}</span>`;
        const btns = document.createElement("div");
        btns.style.display = "flex";
        btns.style.gap = "5px";

        const toggleBtn = document.createElement("button");
        toggleBtn.className = isLive ? "accent-btn" : "ghost-btn";
        toggleBtn.style.padding = "3px 8px";
        toggleBtn.textContent = isLive ? "Lock Drag" : "Interact Live";
        toggleBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (state.liveMockupIds.has(card.id)) state.liveMockupIds.delete(card.id);
          else state.liveMockupIds.add(card.id);
          renderCards();
        });
        btns.appendChild(toggleBtn);

        const popBtn = document.createElement("button");
        popBtn.className = "ghost-btn";
        popBtn.style.padding = "3px 8px";
        popBtn.textContent = "Full ↗";
        popBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (card.mockup_path) openArtifactPreview(card.mockup_path);
        });
        btns.appendChild(popBtn);
        tb.appendChild(btns);
        body.appendChild(tb);

        const vp = document.createElement("div");
        vp.className = "mockup-viewport";
        const scale = Math.min((card.w - 26) / 1280, Math.max(200, card.h - 90) / 800);
        if (card.mockup_path) {
          const iframe = document.createElement("iframe");
          iframe.src = repoUrl(card.mockup_path);
          iframe.style.transform = `scale(${scale})`;
          vp.appendChild(iframe);
        }
        if (!isLive) {
          const shield = document.createElement("div");
          shield.className = "mockup-shield";
          shield.title = "Click 'Interact Live' to use mockup, or drag to move card";
          shield.addEventListener("pointerdown", (e) => {
            if (state.tool === "select") startItemDrag(e, "card", card);
          });
          vp.appendChild(shield);
        }
        body.appendChild(vp);
      }

      el.appendChild(body);

      const rz = document.createElement("div");
      rz.className = "resize-handle";
      rz.addEventListener("pointerdown", (e) => startItemResize(e, "card", card, 200, 120));
      el.appendChild(rz);

      layer.appendChild(el);
    }
  }

  function renderArrows() {
    const svg = $("#arrows-svg");
    svg.innerHTML = `
      <defs>
        <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill="#e09a4b"></polygon>
        </marker>
        <marker id="arrowhead-dim" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill="#7c8a9b"></polygon>
        </marker>
      </defs>
    `;

    const cardMap = {};
    for (const c of state.board.cards || []) cardMap[c.id] = c;

    for (const arr of state.board.arrows || []) {
      const a = cardMap[arr.from];
      const b = cardMap[arr.to];
      if (!a || !b) continue;

      const ax = a.x + a.w / 2;
      const ay = a.y + a.h / 2;
      const bx = b.x + b.w / 2;
      const by = b.y + b.h / 2;

      // Edge anchors so arrow exits/enters cleanly
      const dx = bx - ax;
      const dy = by - ay;
      let x1, y1, x2, y2, cx1, cy1, cx2, cy2;
      if (Math.abs(dx) >= Math.abs(dy)) {
        x1 = dx >= 0 ? a.x + a.w : a.x;
        y1 = ay;
        x2 = dx >= 0 ? b.x : b.x + b.w;
        y2 = by;
        const bend = Math.max(45, Math.abs(x2 - x1) * 0.4);
        cx1 = x1 + (dx >= 0 ? bend : -bend);
        cy1 = y1;
        cx2 = x2 + (dx >= 0 ? -bend : bend);
        cy2 = y2;
      } else {
        x1 = ax;
        y1 = dy >= 0 ? a.y + a.h : a.y;
        x2 = bx;
        y2 = dy >= 0 ? b.y : b.y + b.h;
        const bend = Math.max(45, Math.abs(y2 - y1) * 0.4);
        cx1 = x1;
        cy1 = y1 + (dy >= 0 ? bend : -bend);
        cx2 = x2;
        cy2 = y2 + (dy >= 0 ? -bend : bend);
      }

      const d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
      const isSel = state.selected?.kind === "arrow" && state.selected.id === arr.id;

      const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("d", d);
      hit.setAttribute("fill", "none");
      hit.setAttribute("stroke", "transparent");
      hit.setAttribute("stroke-width", "16");
      hit.setAttribute("class", "arrow-hit");
      hit.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        state.selected = { kind: "arrow", id: arr.id };
        renderArrows();
        renderInspector();
      });
      svg.appendChild(hit);

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", isSel ? "#e09a4b" : "#7c8a9b");
      path.setAttribute("stroke-width", isSel ? "3" : "2.2");
      path.setAttribute("marker-end", isSel ? "url(#arrowhead)" : "url(#arrowhead-dim)");
      svg.appendChild(path);

      if (arr.label) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const w = Math.max(44, arr.label.length * 6.8 + 16);
        const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        rect.setAttribute("x", String(mx - w / 2));
        rect.setAttribute("y", String(my - 11));
        rect.setAttribute("width", String(w));
        rect.setAttribute("height", "22");
        rect.setAttribute("class", "arrow-label-bg");
        svg.appendChild(rect);

        const txt = document.createElementNS("http://www.w3.org/2000/svg", "text");
        txt.setAttribute("x", String(mx));
        txt.setAttribute("y", String(my));
        txt.setAttribute("class", "arrow-label-txt");
        txt.textContent = arr.label;
        svg.appendChild(txt);
      }
    }
  }

  function renderStrokes() {
    const svg = $("#strokes-svg");
    svg.innerHTML = "";
    for (const s of state.board.strokes || []) {
      if (!s.points || s.points.length < 2) continue;
      const d = s.points.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(" ");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", s.color || "#e09a4b");
      path.setAttribute("stroke-width", String(s.width || 3));
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
      svg.appendChild(path);
    }
  }

  function handleArrowCardClick(cardId) {
    if (!state.arrowFromId) {
      state.arrowFromId = cardId;
      renderCards();
      toast("Now click destination card to connect arrow");
      return;
    }
    if (state.arrowFromId === cardId) {
      state.arrowFromId = null;
      renderCards();
      return;
    }
    snapshotForUndo();
    const arr = { id: uid("arr"), from: state.arrowFromId, to: cardId, label: "" };
    state.board.arrows.push(arr);
    state.arrowFromId = null;
    state.selected = { kind: "arrow", id: arr.id };
    setTool("select");
    renderArrows();
    renderInspector();
    scheduleBoardSave();
  }

  // ==================== DRAG / RESIZE / PAN / PEN ====================
  function startItemDrag(e, kind, item) {
    if (state.spaceHeld || e.button === 1) return;
    e.stopPropagation();
    snapshotForUndo();
    state.selected = { kind, id: item.id };
    renderInspector();
    if (kind === "frame") renderFrames();

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = item.x;
    const origY = item.y;
    const zoom = state.board.viewport.zoom;

    const onMove = (ev) => {
      item.x = Math.round(origX + (ev.clientX - startX) / zoom);
      item.y = Math.round(origY + (ev.clientY - startY) / zoom);
      if (kind === "card") {
        const node = document.querySelector(`.canvas-card[data-id="${item.id}"]`);
        if (node) {
          node.style.left = `${item.x}px`;
          node.style.top = `${item.y}px`;
        }
        renderArrows();
      } else {
        renderFrames();
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      scheduleBoardSave();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function startItemResize(e, kind, item, minW, minH) {
    e.stopPropagation();
    snapshotForUndo();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = item.w;
    const origH = item.h;
    const zoom = state.board.viewport.zoom;

    const onMove = (ev) => {
      item.w = Math.max(minW, Math.round(origW + (ev.clientX - startX) / zoom));
      item.h = Math.max(minH, Math.round(origH + (ev.clientY - startY) / zoom));
      if (kind === "card") {
        renderCards();
        renderArrows();
      } else {
        renderFrames();
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      scheduleBoardSave();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function setupStageInteractions() {
    const stage = $("#canvas-stage");

    stage.addEventListener(
      "wheel",
      (e) => {
        if (!state.board) return;
        e.preventDefault();
        const rect = stage.getBoundingClientRect();
        const vp = state.board.viewport;
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.09 : 0.91;
        const nextZoom = Math.max(0.24, Math.min(2.2, vp.zoom * factor));
        vp.x = mx - ((mx - vp.x) / vp.zoom) * nextZoom;
        vp.y = my - ((my - vp.y) / vp.zoom) * nextZoom;
        vp.zoom = nextZoom;
        applyViewport();
        scheduleBoardSave();
      },
      { passive: false }
    );

    stage.addEventListener("pointerdown", (e) => {
      if (!state.board) return;
      const clickedBg = e.target === stage || e.target.id === "canvas-world" || e.target.classList.contains("board-frame");

      // Panning
      if (state.tool === "hand" || state.spaceHeld || e.button === 1) {
        e.preventDefault();
        stage.classList.add("panning");
        const startX = e.clientX;
        const startY = e.clientY;
        const origX = state.board.viewport.x;
        const origY = state.board.viewport.y;
        const onMove = (ev) => {
          state.board.viewport.x = origX + (ev.clientX - startX);
          state.board.viewport.y = origY + (ev.clientY - startY);
          applyViewport();
        };
        const onUp = () => {
          stage.classList.remove("panning");
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          scheduleBoardSave();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        return;
      }

      // Freehand Pen
      if (state.tool === "pen" && e.button === 0) {
        e.preventDefault();
        snapshotForUndo();
        const pt = screenToWorld(e.clientX, e.clientY);
        const stroke = { id: uid("ink"), color: state.penColor, width: 3.5, points: [[pt.x, pt.y]] };
        state.board.strokes.push(stroke);
        const onMove = (ev) => {
          const p = screenToWorld(ev.clientX, ev.clientY);
          const last = stroke.points[stroke.points.length - 1];
          if (Math.hypot(p.x - last[0], p.y - last[1]) >= 4) {
            stroke.points.push([p.x, p.y]);
            renderStrokes();
          }
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          scheduleBoardSave();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        return;
      }

      // Click empty canvas clears selection
      if (clickedBg) {
        state.selected = null;
        state.arrowFromId = null;
        renderFrames();
        renderCards();
        renderArrows();
        renderInspector();
      }
    });
  }

  // ==================== ADDING ITEMS ====================
  function addCanvasItem(type) {
    if (!state.board) return;
    snapshotForUndo();
    const rect = $("#canvas-stage").getBoundingClientRect();
    const center = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const jitter = () => Math.round((Math.random() - 0.5) * 40);

    if (type === "frame") {
      const fr = {
        id: uid("frame"),
        title: "New Storyboard Section",
        x: Math.round(center.x - 320 + jitter()),
        y: Math.round(center.y - 220 + jitter()),
        w: 680,
        h: 460,
      };
      state.board.frames.push(fr);
      state.selected = { kind: "frame", id: fr.id };
      renderFrames();
      renderInspector();
      scheduleBoardSave();
      return;
    }

    const base = {
      id: uid(type),
      type,
      x: Math.round(center.x - 160 + jitter()),
      y: Math.round(center.y - 120 + jitter()),
      verdict: "UNDECIDED",
    };

    const imgs = allImageAssets();
    const mockups = state.assets.mockups || [];

    if (type === "sticky") {
      Object.assign(base, {
        w: 250,
        h: 170,
        title: "Note",
        color: "amber",
        author: "human",
        body: "",
      });
    } else if (type === "beat") {
      Object.assign(base, {
        w: 320,
        h: 310,
        beat_num: `BEAT ${String((state.board.cards || []).filter((c) => c.type === "beat").length + 1).padStart(2, "0")}`,
        title: "New Storyboard Beat",
        camera_state: "Wayfarer_OTS",
        audio_cue: "Wind & sea-fog drift",
        image: imgs[0] || "",
        body: "Describe player intent, spatial landmark, and payoff.",
      });
    } else if (type === "ab_compare") {
      Object.assign(base, {
        w: 540,
        h: 320,
        title: "Feature A/B Comparison",
        option_a_title: "Option A",
        option_a_body: "• Pro:\n• Risk:",
        option_a_image: "",
        option_b_title: "Option B",
        option_b_body: "• Pro:\n• Risk:",
        option_b_image: "",
        winner: "",
        rationale: "",
      });
    } else if (type === "image_diff") {
      Object.assign(base, {
        w: 520,
        h: 360,
        title: "Concept vs. Engine Diff",
        left_label: "Concept Anchor",
        left_image: (state.assets.concepts || [])[0] || imgs[0] || "",
        right_label: "Godot Layer 2",
        right_image: (state.assets.captures || [])[0] || imgs[1] || imgs[0] || "",
        split: 50,
        body: "Slide divider to check value contrast, horizon ratio, and mood.",
      });
    } else if (type === "mockup") {
      Object.assign(base, {
        w: 560,
        h: 400,
        title: "Interactive HTML Mockup",
        mockup_path: mockups[0] || "",
      });
    } else if (type === "image") {
      Object.assign(base, {
        w: 380,
        h: 280,
        title: "Visual Reference",
        image: imgs[0] || "",
        body: "",
      });
    }

    state.board.cards.push(base);
    state.selected = { kind: "card", id: base.id };
    setTool("select");
    renderCanvas();
    renderInspector();
    scheduleBoardSave();
  }

  function deleteSelected() {
    if (!state.selected || !state.board) return;
    snapshotForUndo();
    const { kind, id } = state.selected;
    if (kind === "card") {
      state.board.cards = state.board.cards.filter((c) => c.id !== id);
      state.board.arrows = state.board.arrows.filter((a) => a.from !== id && a.to !== id);
    } else if (kind === "frame") {
      state.board.frames = state.board.frames.filter((f) => f.id !== id);
    } else if (kind === "arrow") {
      state.board.arrows = state.board.arrows.filter((a) => a.id !== id);
    }
    state.selected = null;
    renderCanvas();
    renderInspector();
    scheduleBoardSave();
  }

  // ==================== RIGHT INSPECTOR ====================
  function renderInspector() {
    const titleEl = $("#inspector-title");
    const body = $("#inspector-body");
    body.innerHTML = "";

    if (!state.board) {
      titleEl.textContent = "Inspector";
      return;
    }

    if (!state.selected) {
      titleEl.textContent = "Board Summary";
      body.appendChild(
        fieldInput("Board Title", state.board.title || "", (v) => {
          state.board.title = v;
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Subtitle / Goal", state.board.subtitle || "", (v) => {
          state.board.subtitle = v;
          scheduleBoardSave();
        })
      );
      const stats = document.createElement("div");
      stats.className = "muted-small";
      stats.innerHTML = `
        <strong>File:</strong> <code>docs/boards/${escapeHtml(state.board.id)}.board.json</code><br/>
        <strong>Elements:</strong> ${state.board.cards.length} cards · ${state.board.frames.length} frames · ${state.board.arrows.length} arrows · ${state.board.strokes.length} ink strokes<br/><br/>
        Tip: Drop a <strong>Sticky</strong>, click a <strong>Verdict Stamp</strong>, or pick an <strong>A/B Winner</strong>. Then run <code>./scripts/studio_status.sh</code> or click <em>Copy Agent Digest</em> so <code>game-designer</code> reads your visual feedback directly.
      `;
      body.appendChild(stats);
      return;
    }

    const { kind, id } = state.selected;

    if (kind === "frame") {
      const fr = state.board.frames.find((f) => f.id === id);
      if (!fr) return;
      titleEl.textContent = "Frame Section";
      body.appendChild(
        fieldInput("Section Label", fr.title || "", (v) => {
          fr.title = v;
          renderFrames();
          scheduleBoardSave();
        })
      );
      body.appendChild(deleteButton("Delete Frame"));
      return;
    }

    if (kind === "arrow") {
      const arr = state.board.arrows.find((a) => a.id === id);
      if (!arr) return;
      titleEl.textContent = "Flow Connector";
      body.appendChild(
        fieldInput("Arrow Label", arr.label || "", (v) => {
          arr.label = v;
          renderArrows();
          scheduleBoardSave();
        })
      );
      body.appendChild(deleteButton("Delete Arrow"));
      return;
    }

    const card = state.board.cards.find((c) => c.id === id);
    if (!card) return;
    titleEl.textContent = `${card.type.replace("_", " ").toUpperCase()}`;

    body.appendChild(
      fieldInput("Title", card.title || "", (v) => {
        card.title = v;
        renderCards();
        scheduleBoardSave();
      })
    );

    body.appendChild(
      fieldSelect("Verdict Stamp", VERDICTS, card.verdict || "UNDECIDED", (v) => {
        card.verdict = v;
        renderCards();
        scheduleBoardSave();
      })
    );

    const imgs = ["", ...allImageAssets()];
    const mockups = ["", ...(state.assets.mockups || [])];

    if (card.type === "sticky") {
      body.appendChild(
        fieldSelect("Color", ["amber", "vellum", "slate", "sage", "rust"], card.color || "amber", (v) => {
          card.color = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldSelect("Author", ["human", "game-designer", "milestone-builder"], card.author || "human", (v) => {
          card.author = v;
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Note", card.body || "", (v) => {
          card.body = v;
          renderCards();
          scheduleBoardSave();
        })
      );
    } else if (card.type === "beat") {
      body.appendChild(
        fieldInput("Beat #", card.beat_num || "", (v) => {
          card.beat_num = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldInput("Camera State", card.camera_state || "", (v) => {
          card.camera_state = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldInput("Audio / Mood Cue", card.audio_cue || "", (v) => {
          card.audio_cue = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldSelect("Beat Image", imgs, card.image || "", (v) => {
          card.image = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Beat Notes", card.body || "", (v) => {
          card.body = v;
          renderCards();
          scheduleBoardSave();
        })
      );
    } else if (card.type === "image") {
      body.appendChild(
        fieldSelect("Repo Image", imgs, card.image || "", (v) => {
          card.image = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Caption / Notes", card.body || "", (v) => {
          card.body = v;
          renderCards();
          scheduleBoardSave();
        })
      );
    } else if (card.type === "image_diff") {
      body.appendChild(
        fieldInput("Left Label", card.left_label || "", (v) => {
          card.left_label = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldSelect("Left Image", imgs, card.left_image || "", (v) => {
          card.left_image = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldInput("Right Label", card.right_label || "", (v) => {
          card.right_label = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldSelect("Right Image", imgs, card.right_image || "", (v) => {
          card.right_image = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Comparison Notes", card.body || "", (v) => {
          card.body = v;
          renderCards();
          scheduleBoardSave();
        })
      );
    } else if (card.type === "ab_compare") {
      body.appendChild(
        fieldInput("Option A Title", card.option_a_title || "", (v) => {
          card.option_a_title = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Option A Details", card.option_a_body || "", (v) => {
          card.option_a_body = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldSelect("Option A Image", imgs, card.option_a_image || "", (v) => {
          card.option_a_image = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldInput("Option B Title", card.option_b_title || "", (v) => {
          card.option_b_title = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldTextarea("Option B Details", card.option_b_body || "", (v) => {
          card.option_b_body = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldSelect("Option B Image", imgs, card.option_b_image || "", (v) => {
          card.option_b_image = v;
          renderCards();
          scheduleBoardSave();
        })
      );
      body.appendChild(
        fieldInput("Decision Rationale", card.rationale || "", (v) => {
          card.rationale = v;
          renderCards();
          scheduleBoardSave();
        })
      );
    } else if (card.type === "mockup") {
      body.appendChild(
        fieldSelect("HTML Mockup", mockups, card.mockup_path || "", (v) => {
          card.mockup_path = v;
          renderCards();
          scheduleBoardSave();
        })
      );
    }

    body.appendChild(deleteButton("Delete Card"));
  }

  function fieldInput(label, val, onChange) {
    const f = document.createElement("div");
    f.className = "field";
    const l = document.createElement("label");
    l.textContent = label;
    const inp = document.createElement("input");
    inp.value = val;
    inp.addEventListener("input", () => onChange(inp.value));
    f.appendChild(l);
    f.appendChild(inp);
    return f;
  }

  function fieldTextarea(label, val, onChange) {
    const f = document.createElement("div");
    f.className = "field";
    const l = document.createElement("label");
    l.textContent = label;
    const ta = document.createElement("textarea");
    ta.value = val;
    ta.addEventListener("input", () => onChange(ta.value));
    f.appendChild(l);
    f.appendChild(ta);
    return f;
  }

  function fieldSelect(label, options, val, onChange) {
    const f = document.createElement("div");
    f.className = "field";
    const l = document.createElement("label");
    l.textContent = label;
    const sel = document.createElement("select");
    for (const o of options) {
      const opt = document.createElement("option");
      opt.value = o;
      opt.textContent = o || "(none)";
      if (o === val) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => onChange(sel.value));
    f.appendChild(l);
    f.appendChild(sel);
    return f;
  }

  function deleteButton(text) {
    const b = document.createElement("button");
    b.className = "danger-btn";
    b.textContent = text;
    b.addEventListener("click", deleteSelected);
    return b;
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== WIRE EVENTS ====================
  function wireEvents() {
    $$(".tab-btn").forEach((b) =>
      b.addEventListener("click", () => switchView(b.dataset.view))
    );
    $("#btn-jump-canvas").addEventListener("click", () => switchView("canvas"));
    $("#btn-refresh-state").addEventListener("click", () => loadAllState(state.activeBoardId));

    $("#board-select").addEventListener("change", (e) => loadBoard(e.target.value));
    $("#btn-fit-view").addEventListener("click", fitCanvasToContent);

    $("#btn-new-board").addEventListener("click", async () => {
      const title = prompt("New board title (e.g. M2 Shader Lab or M3 Glen Ideas):");
      if (!title || !title.trim()) return;
      const id = title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      try {
        const created = await apiPost("/api/boards", { id, title: title.trim(), updated_at: todayIso() });
        await loadAllState(created.id);
        toast(`Created docs/boards/${created.id}.board.json`);
      } catch (err) {
        toast(`Could not create board: ${err.message}`);
      }
    });

    $("#btn-copy-digest").addEventListener("click", async () => {
      if (!state.activeBoardId) return;
      try {
        const data = await apiGet(`/api/agent-digest/${encodeURIComponent(state.activeBoardId)}`);
        await navigator.clipboard.writeText(data.digest);
        toast("Copied Agent Digest to clipboard — paste into game-designer!");
      } catch (err) {
        toast(`Copy failed: ${err.message}`);
      }
    });

    $$(".dock-btn[data-tool]").forEach((b) =>
      b.addEventListener("click", () => setTool(b.dataset.tool))
    );
    $$(".dock-btn[data-add]").forEach((b) =>
      b.addEventListener("click", () => addCanvasItem(b.dataset.add))
    );
    $$(".swatch").forEach((s) =>
      s.addEventListener("click", () => {
        state.penColor = s.dataset.color;
        $$(".swatch").forEach((x) => x.classList.toggle("active", x === s));
      })
    );

    $("#btn-undo").addEventListener("click", undo);
    $("#btn-redo").addEventListener("click", redo);
    $("#btn-clear-strokes").addEventListener("click", () => {
      if (!state.board || !state.board.strokes.length) return;
      snapshotForUndo();
      state.board.strokes = [];
      renderStrokes();
      scheduleBoardSave();
      toast("Cleared freehand ink strokes");
    });

    $("#btn-close-inspector").addEventListener("click", () => {
      state.selected = null;
      renderCanvas();
      renderInspector();
    });

    $("#modal-close").addEventListener("click", () => $("#modal-overlay").classList.add("hidden"));
    $("#modal-overlay").addEventListener("click", (e) => {
      if (e.target.id === "modal-overlay") $("#modal-overlay").classList.add("hidden");
    });

    // Keyboard shortcuts (only when not typing in an input/textarea)
    window.addEventListener("keydown", (e) => {
      const tag = document.activeElement?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (e.code === "Space" && !typing && state.view === "canvas") {
        state.spaceHeld = true;
        $("#canvas-stage").classList.add("tool-hand");
      }
      if (typing || state.view !== "canvas") return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        deleteSelected();
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "h") setTool("hand");
      else if (k === "a") setTool("arrow");
      else if (k === "p") setTool("pen");
      else if (k === "n") addCanvasItem("sticky");
      else if (k === "f") addCanvasItem("frame");
      else if (k === "0") fitCanvasToContent();
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") {
        state.spaceHeld = false;
        if (state.tool !== "hand") $("#canvas-stage").classList.remove("tool-hand");
      }
    });

    setupStageInteractions();
  }

  wireEvents();
  loadAllState();
})();
