/**
 * ═══════════════════════════════════════════════════════════
 *  ARQ PROTOCOL VISUALIZER — SCRIPT.JS
 *  Protocols: Stop-and-Wait | Go-Back-N | Selective Repeat
 * ═══════════════════════════════════════════════════════════
 */

/* ──────────────────────────────────────────────────────────
   CONSTANTS & STATE
   ────────────────────────────────────────────────────────── */
const WINDOW_SIZE = {
  saw: 1,
  gbn: 4,   // Go-Back-N window
  sr:  4    // Selective-Repeat window
};

// Simulation state — reset on each run
let simState = {
  running:      false,
  aborted:      false,
  protocol:     'saw',
  totalPackets: 8,
  lossProb:     0.4,
  animDuration: 1.2,   // seconds for one packet transit
  logSessionId: null,
  stats: {
    sent: 0,
    lost: 0,
    retx: 0
  }
};

/* ──────────────────────────────────────────────────────────
   DOM REFERENCES
   ────────────────────────────────────────────────────────── */
const $ = id => document.getElementById(id);

const ui = {
  protoBtns:    document.querySelectorAll('.proto-btn'),
  lossVal:      $('lossVal'),
  speedSlider:  $('speedSlider'),
  speedVal:     $('speedVal'),
  pktCount:     $('pktCount'),
  pktCountVal:  $('pktCountVal'),
  startBtn:     $('startBtn'),
  resetBtn:     $('resetBtn'),
  windowInfo:   $('windowInfo'),
  windowText:   $('windowText'),
  packetLayer:  $('packetLayer'),
  txSlots:      $('txSlots'),
  rxSlots:      $('rxSlots'),
  senderNode:   $('senderNode'),
  receiverNode: $('receiverNode'),
  logScroll:    $('logScroll'),
  clearLog:     $('clearLog'),
  statSent:     $('statSent'),
  statLost:     $('statLost'),
  statRetx:     $('statRetx'),
  statEff:      $('statEff'),
  channelArea:  $('channelArea'),
};

/* Speed mapping: slider value 1-5 → animation seconds */
const SPEED_MAP = { 1: 2.2, 2: 1.4, 3: 0.9, 4: 0.55, 5: 0.3 };

/* ──────────────────────────────────────────────────────────
   INITIALIZATION
   ────────────────────────────────────────────────────────── */
function init() {
  // Protocol selector
  ui.protoBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (simState.running) return;
      ui.protoBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      simState.protocol = btn.dataset.proto;
      updateInfoBox();
    });
  });

  // Speed slider
  ui.speedSlider.addEventListener('input', () => {
    const v = +ui.speedSlider.value;
    simState.animDuration = SPEED_MAP[v];
    ui.speedVal.textContent = `${v}×`;
    document.documentElement.style.setProperty('--anim-duration', `${simState.animDuration}s`);
  });

  // Packet count slider
  ui.pktCount.addEventListener('input', () => {
    simState.totalPackets = +ui.pktCount.value;
    ui.pktCountVal.textContent = ui.pktCount.value;
  });

  // Buttons
  ui.startBtn.addEventListener('click', startSimulation);
  ui.resetBtn.addEventListener('click', resetSimulation);
  ui.clearLog.addEventListener('click', clearLog);

  ui.lossVal.textContent = `${Math.round(simState.lossProb * 100)}%`;
  updateInfoBox();
  renderWindowSlots(simState.totalPackets, 1);
}

/* ──────────────────────────────────────────────────────────
   INFO BOX TEXT
   ────────────────────────────────────────────────────────── */
const INFO_TEXT = {
  saw: 'Send ONE packet at a time. Waits for ACK before sending next. Lost packet triggers immediate retransmission.',
  gbn: `Window size = ${WINDOW_SIZE.gbn}. Sends multiple packets. Any loss causes retransmission of ALL packets from the lost one onwards.`,
  sr:  `Window size = ${WINDOW_SIZE.sr}. Lost packets only are retransmitted. Receiver buffers out-of-order packets.`
};
function updateInfoBox() {
  ui.windowText.textContent = INFO_TEXT[simState.protocol];
}

/* ──────────────────────────────────────────────────────────
   WINDOW SLOT RENDERING
   ────────────────────────────────────────────────────────── */
/**
 * Render the TX / RX slot indicators.
 * @param {number}   total      - total packets in simulation
 * @param {number}   winSize    - window size
 * @param {Set}      filledRx   - set of packet indices received at RX side
 * @param {number}   txBase     - first packet in TX window (0-based)
 * @param {Set}      lostSet    - set of indices that are lost
 */
function renderWindowSlots(total, winSize, filledRx = new Set(), txBase = 0, lostSet = new Set()) {
  // TX slots — show window
  ui.txSlots.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const s = document.createElement('div');
    s.className = 'w-slot';
    s.textContent = i + 1;
    const inWindow = i >= txBase && i < txBase + winSize;
    if (inWindow) s.classList.add('active');
    if (filledRx.has(i)) s.classList.remove('active');
    ui.txSlots.appendChild(s);
  }

  // RX buffer slots
  ui.rxSlots.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const s = document.createElement('div');
    s.className = 'w-slot';
    s.textContent = filledRx.has(i) ? i + 1 : '_';
    if (filledRx.has(i)) s.classList.add('filled');
    if (lostSet.has(i))  s.classList.add('lost');
    ui.rxSlots.appendChild(s);
  }
}

/* Highlight a specific TX slot as active or done */
function markTxSlot(index, cls) {
  const slots = ui.txSlots.querySelectorAll('.w-slot');
  if (slots[index]) {
    slots[index].className = `w-slot ${cls}`;
  }
}
function markRxSlot(index, cls) {
  const slots = ui.rxSlots.querySelectorAll('.w-slot');
  if (slots[index]) {
    slots[index].className = `w-slot ${cls}`;
    if (cls === 'filled') slots[index].textContent = index + 1;
    if (cls === 'lost')   slots[index].textContent = '_';
  }
}

/* ──────────────────────────────────────────────────────────
   STATS
   ────────────────────────────────────────────────────────── */
function updateStats() {
  const { sent, lost, retx } = simState.stats;
  ui.statSent.textContent = sent;
  ui.statLost.textContent = lost;
  ui.statRetx.textContent = retx;
  if (sent > 0) {
    const eff = (((sent - retx) / sent) * 100).toFixed(1);
    ui.statEff.textContent = `${eff}%`;
  } else {
    ui.statEff.textContent = '—';
  }
}

/* ──────────────────────────────────────────────────────────
   LOGGING
   ────────────────────────────────────────────────────────── */
let logCounter = 0;

async function createLogSession() {
  try {
    const response = await fetch('/api/logs/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        protocol: simState.protocol,
        totalPackets: simState.totalPackets,
        lossPercent: Math.round(simState.lossProb * 100),
        animationSpeed: simState.animDuration
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    simState.logSessionId = data.sessionId;
  } catch (error) {
    simState.logSessionId = null;
    console.warn('Backend logging unavailable:', error);
  }
}

async function persistLogEvent(type, msg, timestamp) {
  if (!simState.logSessionId) return;

  try {
    await fetch('/api/logs/event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sessionId: simState.logSessionId,
        event: {
          type,
          time: timestamp,
          message: msg
        }
      })
    });
  } catch (error) {
    console.warn('Failed to persist log event:', error);
  }
}

async function finalizeLogSession(status) {
  if (!simState.logSessionId) return;

  const sessionId = simState.logSessionId;
  simState.logSessionId = null;

  try {
    await fetch('/api/logs/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sessionId,
        status,
        stats: simState.stats,
        efficiency: calcEff()
      })
    });
  } catch (error) {
    console.warn('Failed to finalize log session:', error);
  }
}

function addLog(type, msg) {
  // Remove idle placeholder
  const idle = ui.logScroll.querySelector('.log-idle');
  if (idle) idle.remove();

  logCounter++;
  const ms = String(logCounter * Math.round(simState.animDuration * 200)).padStart(5, '0');

  const entry = document.createElement('div');
  entry.className = `log-entry log-${type}`;

  const time = document.createElement('span');
  time.className = 'log-time';
  time.textContent = `t${ms}`;

  const msgSpan = document.createElement('span');
  msgSpan.className = 'log-msg';
  msgSpan.textContent = msg;

  entry.appendChild(time);
  entry.appendChild(msgSpan);
  ui.logScroll.appendChild(entry);
  ui.logScroll.scrollTop = ui.logScroll.scrollHeight;

  persistLogEvent(type, msg, `t${ms}`);
}

function clearLog() {
  ui.logScroll.innerHTML = '<p class="log-idle">Log cleared.</p>';
  logCounter = 0;
}

/* ──────────────────────────────────────────────────────────
   PACKET ANIMATION ENGINE
   ────────────────────────────────────────────────────────── */

/**
 * Returns a Promise that resolves when the CSS animation ends.
 * The packet element is created, animated, then removed.
 *
 * @param {object} opts
 *   .label     - text on packet
 *   .type      - 'data' | 'ack' | 'lost' | 'retx'
 *   .direction - 'right' (sender→recv) | 'left' (recv→sender)
 *   .lostMid   - if true, packet dissolves mid-flight
 */
function animatePacket({ label, type, direction, lostMid = false }) {
  return new Promise(resolve => {
    if (simState.aborted) { resolve(); return; }

    const layer   = ui.packetLayer;
    const layerW  = layer.offsetWidth;
    const layerH  = layer.offsetHeight;

    // Vertical position: data lane (~35% from top), ACK lane (~65%)
    const isData  = direction === 'right';
    const topPct  = isData ? 0.32 : 0.62;
    const topPx   = layerH * topPct - 18; // center the 36px element

    // Horizontal start
    const startX  = isData ? 0 : layerW - 36;
    const flyDist = layerW - 36;

    const pkt = document.createElement('div');
    pkt.className = `pkt ${isData ? 'data-pkt' : 'ack-pkt'}`;
    if (type === 'lost') pkt.classList.add('lost');
    if (type === 'retx') pkt.classList.add('retx');
    pkt.textContent = label;

    pkt.style.left = `${startX}px`;
    pkt.style.top  = `${topPx}px`;

    const dur = simState.animDuration;

    if (lostMid) {
      // Packet travels halfway then shakes and fades
      const halfX = isData ? flyDist * 0.5 : -(flyDist * 0.5);
      pkt.style.setProperty('--lost-x', `${halfX}px`);
      pkt.style.setProperty('--fly-dist', `${flyDist}px`);
      pkt.style.animation = `fly-${direction} ${dur * 0.55}s ease forwards`;
      layer.appendChild(pkt);

      const flyEndHandler = () => {
        pkt.removeEventListener('animationend', flyEndHandler);
        // Snap to mid position then play shake
        pkt.style.animation = 'none';
        pkt.style.left = `${isData ? startX + flyDist * 0.5 : startX - flyDist * 0.5}px`;
        pkt.classList.add('lost');
        // Force reflow
        void pkt.offsetWidth;
        pkt.style.animation = `lost-shake ${dur * 0.45}s ease forwards`;
        pkt.addEventListener('animationend', () => {
          pkt.remove();
          resolve();
        }, { once: true });
      };
      pkt.addEventListener('animationend', flyEndHandler, { once: true });
    } else {
      pkt.style.setProperty('--fly-dist', `${flyDist}px`);
      pkt.style.animation = `fly-${direction} ${dur}s ease forwards`;
      layer.appendChild(pkt);
      pkt.addEventListener('animationend', () => {
        pkt.remove();
        resolve();
      }, { once: true });
    }

    // Safety timeout (in case animationend doesn't fire)
    setTimeout(() => {
      if (pkt.parentNode) pkt.remove();
      resolve();
    }, (dur + 0.5) * 1000);
  });
}

/* ──────────────────────────────────────────────────────────
   PROBABILITY HELPER
   ────────────────────────────────────────────────────────── */
function isLost() {
  return Math.random() < simState.lossProb;
}

/* ──────────────────────────────────────────────────────────
   TINY DELAY (not for core logic — just visual breathing room)
   ────────────────────────────────────────────────────────── */
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ──────────────────────────────────────────────────────────
   NODE HIGHLIGHT HELPERS
   ────────────────────────────────────────────────────────── */
function setNodeState(node, state) {
  node.classList.remove('transmitting', 'receiving');
  if (state) node.classList.add(state);
}

/* ──────────────────────────────────────────────────────────
   ██████  PROTOCOL: STOP-AND-WAIT
   ────────────────────────────────────────────────────────── */
async function runStopAndWait() {
  const total = simState.totalPackets;
  const received = new Set();

  addLog('info', `▶ Stop-and-Wait started — ${total} packets`);

  for (let i = 0; i < total; i++) {
    if (simState.aborted) break;

    let ackReceived = false;

    while (!ackReceived) {
      if (simState.aborted) return;

      const isRetx = simState.stats.sent > 0 && !received.has(i) &&
                     simState.stats.sent > i + simState.stats.retx;

      // Mark TX window
      markTxSlot(i, 'active');
      setNodeState(ui.senderNode, 'transmitting');

      const pktLost = isLost();
      simState.stats.sent++;
      updateStats();

      if (pktLost) {
        simState.stats.lost++;
        addLog('lost', `✕ Packet #${i + 1} LOST in channel`);
        markRxSlot(i, 'lost');
        await animatePacket({ label: `P${i + 1}`, type: 'lost', direction: 'right', lostMid: true });
        simState.stats.retx++;
        addLog('retx', `↺ Retransmitting Packet #${i + 1}`);
        updateStats();
        await wait(simState.animDuration * 150);
      } else {
        addLog('sent', `→ Packet #${i + 1} sent`);
        await animatePacket({ label: `P${i + 1}`, type: 'data', direction: 'right' });

        if (simState.aborted) return;
        received.add(i);
        markRxSlot(i, 'filled');
        setNodeState(ui.receiverNode, 'receiving');
        await wait(simState.animDuration * 120);

        // ACK (ACKs don't get lost in SAW for simplicity — classic assumption)
        addLog('ack', `← ACK #${i + 1} received`);
        setNodeState(ui.receiverNode, null);
        await animatePacket({ label: `A${i + 1}`, type: 'ack', direction: 'left' });

        markTxSlot(i, 'filled');
        setNodeState(ui.senderNode, null);
        ackReceived = true;
      }

      updateStats();
    }

    renderWindowSlots(total, 1, received, i + 1, new Set());
  }

  addLog('done', `✓ Stop-and-Wait complete. Efficiency: ${calcEff()}%`);
}

/* ──────────────────────────────────────────────────────────
   ██████  PROTOCOL: GO-BACK-N
   ────────────────────────────────────────────────────────── */
async function runGoBackN() {
  const total  = simState.totalPackets;
  const WIN    = WINDOW_SIZE.gbn;
  const received = new Set();
  let   base   = 0;   // oldest unacknowledged packet

  addLog('info', `▶ Go-Back-N started — ${total} packets, window=${WIN}`);

  while (base < total) {
    if (simState.aborted) return;

    const windowEnd = Math.min(base + WIN, total);
    let   lostIdx   = -1;
    const lostSet   = new Set();

    renderWindowSlots(total, WIN, received, base, lostSet);

    // Send all packets in window
    const sendTasks = [];
    for (let i = base; i < windowEnd; i++) {
      if (simState.aborted) return;
      const pktLost = isLost();
      simState.stats.sent++;

      if (pktLost && lostIdx === -1) {
        lostIdx = i;
        lostSet.add(i);
        simState.stats.lost++;
        addLog('lost', `✕ Packet #${i + 1} LOST in channel`);
        markRxSlot(i, 'lost');
        sendTasks.push(
          animatePacket({ label: `P${i + 1}`, type: 'lost', direction: 'right', lostMid: true })
        );
      } else if (pktLost && lostIdx !== -1) {
        // Subsequent packets in window are discarded by receiver in GBN
        lostSet.add(i);
        simState.stats.lost++;
        addLog('lost', `✕ Packet #${i + 1} discarded (GBN)`);
        markRxSlot(i, 'lost');
        sendTasks.push(
          animatePacket({ label: `P${i + 1}`, type: 'lost', direction: 'right', lostMid: true })
        );
      } else if (lostIdx !== -1) {
        // After a loss, receiver discards even correct packets (GBN rule)
        lostSet.add(i);
        simState.stats.lost++;
        addLog('lost', `✕ Packet #${i + 1} rejected (out-of-order, GBN)`);
        markRxSlot(i, 'lost');
        sendTasks.push(
          animatePacket({ label: `P${i + 1}`, type: 'lost', direction: 'right', lostMid: true })
        );
      } else {
        addLog('sent', `→ Packet #${i + 1} sent (window [${base + 1}…${windowEnd}])`);
        setNodeState(ui.senderNode, 'transmitting');
        sendTasks.push(
          animatePacket({ label: `P${i + 1}`, type: 'data', direction: 'right' }).then(() => {
            received.add(i);
            markRxSlot(i, 'filled');
          })
        );
      }
      updateStats();
      await wait(simState.animDuration * 130); // stagger packet departure
    }

    await Promise.all(sendTasks);
    if (simState.aborted) return;

    // ACK processing
    if (lostIdx !== -1) {
      // GBN: receiver sends NAK / no ACK for lost; sender retransmits from lostIdx
      simState.stats.retx += windowEnd - lostIdx;
      addLog('retx', `↺ Go-Back-N: retransmitting from Packet #${lostIdx + 1}`);
      setNodeState(ui.receiverNode, null);
      updateStats();
      renderWindowSlots(total, WIN, received, lostIdx, lostSet);
      // base stays at lostIdx — loop will retry from there
      base = lostIdx;
    } else {
      // All delivered — ACK last in window
      setNodeState(ui.receiverNode, 'receiving');
      const ackLabel = `A${windowEnd}`;
      addLog('ack', `← ACK #${windowEnd} received (cumulative)`);
      await animatePacket({ label: ackLabel, type: 'ack', direction: 'left' });
      setNodeState(ui.receiverNode, null);
      setNodeState(ui.senderNode, null);
      base = windowEnd;
      renderWindowSlots(total, WIN, received, base, new Set());
    }

    await wait(simState.animDuration * 100);
  }

  addLog('done', `✓ Go-Back-N complete. Efficiency: ${calcEff()}%`);
}

/* ──────────────────────────────────────────────────────────
   ██████  PROTOCOL: SELECTIVE REPEAT
   ────────────────────────────────────────────────────────── */
async function runSelectiveRepeat() {
  const total    = simState.totalPackets;
  const WIN      = WINDOW_SIZE.sr;
  const received = new Set();   // successfully received (in-order delivered) indices
  const buffered = new Set();   // received but held in buffer (out-of-order)
  let   base     = 0;           // lower edge of window

  addLog('info', `▶ Selective Repeat started — ${total} packets, window=${WIN}`);

  while (base < total) {
    if (simState.aborted) return;

    const windowEnd   = Math.min(base + WIN, total);
    const lostIndices = new Set();
    const sendTasks   = [];

    renderWindowSlots(total, WIN, received, base, lostIndices);

    // Send all packets in current window
    for (let i = base; i < windowEnd; i++) {
      if (simState.aborted) return;
      if (received.has(i) || buffered.has(i)) continue; // already received

      const pktLost = isLost();
      simState.stats.sent++;

      if (pktLost) {
        lostIndices.add(i);
        simState.stats.lost++;
        addLog('lost', `✕ Packet #${i + 1} LOST in channel`);
        markRxSlot(i, 'lost');
        const idx = i;
        sendTasks.push(
          animatePacket({ label: `P${idx + 1}`, type: 'lost', direction: 'right', lostMid: true })
        );
      } else {
        addLog('sent', `→ Packet #${i + 1} sent`);
        setNodeState(ui.senderNode, 'transmitting');
        const idx = i;
        sendTasks.push(
          animatePacket({ label: `P${idx + 1}`, type: 'data', direction: 'right' }).then(() => {
            // SR: receiver buffers out-of-order packets
            buffered.add(idx);
            markRxSlot(idx, 'filled');
            addLog('ack', `← ACK #${idx + 1} sent by receiver`);
          })
        );
      }
      updateStats();
      await wait(simState.animDuration * 120);
    }

    await Promise.all(sendTasks);
    if (simState.aborted) return;

    // Send individual ACKs for buffered packets
    for (const idx of [...buffered].sort((a, b) => a - b)) {
      if (simState.aborted) return;
      if (!lostIndices.has(idx)) {
        await animatePacket({ label: `A${idx + 1}`, type: 'ack', direction: 'left' });
      }
    }

    // Retransmit ONLY lost packets
    if (lostIndices.size > 0) {
      for (const lostIdx of [...lostIndices].sort((a, b) => a - b)) {
        if (simState.aborted) return;
        simState.stats.retx++;
        addLog('retx', `↺ Selective Repeat: retransmitting Packet #${lostIdx + 1} only`);
        updateStats();

        const retxLost = isLost();
        simState.stats.sent++;

        if (retxLost) {
          simState.stats.lost++;
          addLog('lost', `✕ Retransmitted Packet #${lostIdx + 1} LOST again`);
          updateStats();
          await animatePacket({ label: `P${lostIdx + 1}`, type: 'lost', direction: 'right', lostMid: true });
          // It stays in lostIndices → will be retried next window iteration
          lostIndices.delete(lostIdx); // remove from this round; will be hit next loop
          lostIndices.add(lostIdx);
        } else {
          addLog('sent', `→ Packet #${lostIdx + 1} retransmitted (SR)`);
          await animatePacket({ label: `P${lostIdx + 1}`, type: 'retx', direction: 'right' });
          buffered.add(lostIdx);
          markRxSlot(lostIdx, 'filled');
          addLog('ack', `← ACK #${lostIdx + 1} received`);
          await animatePacket({ label: `A${lostIdx + 1}`, type: 'ack', direction: 'left' });
          updateStats();
        }
        await wait(simState.animDuration * 80);
      }
    }

    // Advance base: deliver in-order from buffered
    while (buffered.has(base) || received.has(base)) {
      received.add(base);
      buffered.delete(base);
      base++;
    }

    setNodeState(ui.senderNode, null);
    setNodeState(ui.receiverNode, null);
    renderWindowSlots(total, WIN, received, base, new Set());
    await wait(simState.animDuration * 80);
  }

  addLog('done', `✓ Selective Repeat complete. Efficiency: ${calcEff()}%`);
}

/* ──────────────────────────────────────────────────────────
   EFFICIENCY CALCULATOR
   ────────────────────────────────────────────────────────── */
function calcEff() {
  const { sent, retx } = simState.stats;
  if (sent === 0) return '0.0';
  return (((sent - retx) / sent) * 100).toFixed(1);
}

/* ──────────────────────────────────────────────────────────
   SIMULATION CONTROL
   ────────────────────────────────────────────────────────── */
async function startSimulation() {
  if (simState.running) return;

  // Reset state
  simState.running  = true;
  simState.aborted  = false;
  simState.logSessionId = null;
  simState.stats    = { sent: 0, lost: 0, retx: 0 };
  simState.protocol = document.querySelector('.proto-btn.active').dataset.proto;

  ui.startBtn.disabled = true;
  ui.packetLayer.innerHTML = '';
  updateStats();
  clearLog();
  await createLogSession();
  addLog('info', `Protocol: ${simState.protocol.toUpperCase()} | Packets: ${simState.totalPackets} | Loss: ${Math.round(simState.lossProb * 100)}%`);

  // Init window slots
  renderWindowSlots(simState.totalPackets, WINDOW_SIZE[simState.protocol], new Set(), 0, new Set());
  let sessionStatus = 'completed';

  try {
    if      (simState.protocol === 'saw') await runStopAndWait();
    else if (simState.protocol === 'gbn') await runGoBackN();
    else if (simState.protocol === 'sr')  await runSelectiveRepeat();
  } catch (err) {
    sessionStatus = 'error';
    console.error('Simulation error:', err);
    addLog('info', `⚠ Simulation error: ${err.message}`);
  } finally {
    if (simState.aborted && sessionStatus !== 'error') {
      sessionStatus = 'reset';
    }
    await finalizeLogSession(sessionStatus);
    simState.running = false;
    ui.startBtn.disabled = false;
    setNodeState(ui.senderNode, null);
    setNodeState(ui.receiverNode, null);
    updateStats();
  }
}

function resetSimulation() {
  simState.aborted = true;
  simState.running = false;
  simState.stats   = { sent: 0, lost: 0, retx: 0 };

  ui.packetLayer.innerHTML = '';
  ui.startBtn.disabled = false;
  updateStats();
  clearLog();

  setNodeState(ui.senderNode, null);
  setNodeState(ui.receiverNode, null);

  renderWindowSlots(simState.totalPackets, WINDOW_SIZE[simState.protocol], new Set(), 0, new Set());
  addLog('info', '↺ Simulation reset.');
}

/* ──────────────────────────────────────────────────────────
   BOOT
   ────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', init);
