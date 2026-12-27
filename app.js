const RENDER_SERVER_URL = "https://my-chat-server-4fmw.onrender.com";
const CLOUDINARY_CLOUD_NAME = "i8sioqvt";
const CLOUDINARY_UPLOAD_PRESET = "chat_upload";

const GUEST_UID_KEY = "velochat_guest_uid_v1";
const SID_KEY = "velochat_sid_main";
const ACCOUNTS_KEY = "velochat_accounts_v2";

function getOrCreateGuestUid() {
  let uid = localStorage.getItem(GUEST_UID_KEY);
  if (!uid) {
    uid = "guest_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
    localStorage.setItem(GUEST_UID_KEY, uid);
  }
  return uid;
}

const socket = io(RENDER_SERVER_URL, {
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000
});

let fbUser = null;
let me = null;
let store = {
  users: [], friendships: [], blocks: [], favourites: [],
  groups: [], chatMeta: [], stickers: [], statuses: [],
  callHistory: [], sessions: [], settingsRows: [], chatSummaries: {}
};

let currentTab = "chats";
let activeFolder = "all";
let currentChatId = null;
let currentPeer = null;
let currentMessages = [];
let searchMatches = [];
let searchCursor = -1;
let replyCtx = null;
let editCtx = null;

// Render signatures to prevent unnecessary DOM wipes & UI jumping/flicker
let _lastFoldersKey = "";
let _lastChatsKey = "";
let _lastContactsKey = "";
let _lastCallsKey = "";
let _lastUpdatesKey = "";
let _renderedChatId = null;
let _forceScrollNext = false;

let croppedAvatar = "";
let removePhotoFlag = false;
let rawPhotoImg = null;

let creatorKind = "group";
const creatorPickedUids = new Set();

let lkRoom = null;
let activeCallId = null;
let callStream = null;
let callFacing = "user";
let callHand = false;
const callPcs = new Map();

let qrStream = null;
let qrScanLoop = null;
let voiceRecorder = null;
let voiceChunks = [];
let leafletMap = null;
let leafletMarkers = null;

// --- Call Ringing, Incoming Overlay & Notifications ---
let ringAudioCtx = null;
let ringTimer = null;
let incomingCallData = null;
const seenCallKeys = new Set();
let appStateHydrated = false;
const CALL_SIG_PREFIX = "__VC_CALL__|";

function parseCallSignal(raw) {
  if (typeof raw !== "string" || !raw.startsWith(CALL_SIG_PREFIX)) return null;
  const parts = raw.slice(CALL_SIG_PREFIX.length).split("|");
  if (parts.length < 2) return null;
  return {
    room_id: parts[0],
    call_type: parts[1] === "video" ? "video" : "audio",
    host_name: parts.slice(2).join("|") || "Caller"
  };
}

function getAudioCtx() {
  try {
    if (!ringAudioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ringAudioCtx = new AC();
    }
    if (ringAudioCtx && ringAudioCtx.state === "suspended") {
      ringAudioCtx.resume().catch(() => {});
    }
  } catch {}
  return ringAudioCtx;
}

function playBeep(freq, durSec, gainVal = 0.08, delaySec = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t0 = ctx.currentTime + delaySec;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainVal, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + durSec + 0.03);
  } catch {}
}

function playMsgChime() {
  playBeep(660, 0.11, 0.05, 0);
  playBeep(880, 0.14, 0.045, 0.09);
}

function startRingTone(mode = "out") {
  stopRingTone();
  const tick = () => {
    if (mode === "in") {
      playBeep(523.25, 0.28, 0.09, 0);
      playBeep(659.25, 0.28, 0.09, 0.02);
      playBeep(523.25, 0.28, 0.09, 0.36);
      playBeep(659.25, 0.28, 0.09, 0.38);
      if (navigator.vibrate) try { navigator.vibrate([320, 180, 320]); } catch {}
    } else {
      playBeep(440, 0.42, 0.055, 0);
      playBeep(480, 0.42, 0.055, 0);
    }
  };
  tick();
  ringTimer = setInterval(tick, mode === "in" ? 2100 : 2800);
}

function stopRingTone() {
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
  if (navigator.vibrate) try { navigator.vibrate(0); } catch {}
}

function ensureNotifPermission(silent = true) {
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    Notification.requestPermission().then((perm) => {
      if (!silent) toast(perm === "granted" ? "Notifications enabled" : "Notifications blocked");
    }).catch(() => {});
  } else if (!silent) {
    toast(Notification.permission === "granted" ? "Notifications active" : "Notifications blocked in browser");
  }
}

function showBrowserNotif(title, body, onClick) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body: body || "", silent: false });
    n.onclick = () => {
      try { window.focus(); } catch {}
      if (onClick) onClick();
      n.close();
    };
  } catch {}
}

function ensureUiStyles() {
  if (document.getElementById("vc-dynamic-styles")) return;
  const st = document.createElement("style");
  st.id = "vc-dynamic-styles";
  st.textContent = `
    #vc-incoming-overlay{position:fixed;inset:0;z-index:9999;background:linear-gradient(160deg,#0f172a 0%,#1e3a8a 60%,#0f172a 100%);display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:56px 24px 48px;color:#fff;user-select:none;-webkit-touch-callout:none;}
    #vc-incoming-overlay.hidden{display:none !important;}
    .vc-inc-av{width:104px;height:104px;border-radius:50%;background:linear-gradient(135deg,#3b82f6,#6366f1);display:flex;align-items:center;justify-content:center;font-size:42px;font-weight:700;position:relative;box-shadow:0 12px 32px rgba(59,130,246,0.45);}
    .vc-inc-av::before,.vc-inc-av::after{content:"";position:absolute;inset:-10px;border-radius:50%;border:2px solid rgba(96,165,250,0.65);animation:vcPulseRing 1.7s ease-out infinite;}
    .vc-inc-av::after{animation-delay:0.85s;}
    @keyframes vcPulseRing{0%{transform:scale(0.95);opacity:0.9;}100%{transform:scale(1.55);opacity:0;}}
    .vc-inc-actions{display:flex;gap:56px;align-items:center;}
    .vc-inc-btn{width:68px;height:68px;border-radius:50%;border:none;display:flex;align-items:center;justify-content:center;color:#fff;cursor:pointer;box-shadow:0 10px 24px rgba(0,0,0,0.35);transition:transform .15s ease;}
    .vc-inc-btn:active{transform:scale(0.9);}
    .vc-inc-decline{background:#ef4444;}
    .vc-inc-accept{background:#22c55e;animation:rxBeat 1.2s ease-in-out infinite;}
    .vc-rx-strip{display:flex;align-items:center;justify-content:space-around;gap:8px;padding:10px 12px;margin:4px 0 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:999px;box-shadow:0 6px 18px rgba(15,23,42,0.08);}
    .vc-rx-btn{width:46px;height:46px;border-radius:50%;border:none;background:#fff;box-shadow:0 3px 10px rgba(15,23,42,0.09);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .16s cubic-bezier(.34,1.56,.64,1);}
    .vc-rx-btn:active{transform:scale(1.32) translateY(-4px);}
    .vc-creator-bar{position:sticky;bottom:14px;z-index:25;padding:10px 14px 4px;display:flex;justify-content:center;}
    .vc-creator-submit{width:100%;max-width:420px;padding:14px 20px;border:none;border-radius:16px;background:linear-gradient(135deg,#2563eb,#3b82f6);color:#fff;font-size:15.5px;font-weight:700;box-shadow:0 10px 26px rgba(37,99,235,0.38);cursor:pointer;}
    .vc-creator-submit:active{transform:scale(0.98);}
    #view-creator .switch .slider{background:#cbd5e1 !important;transition:background .18s ease;}
    #view-creator .switch input:checked + .slider{background:#2563eb !important;}
    #view-creator .switch .slider::before{transform:translateX(0) !important;}
    #view-creator .switch input:checked + .slider::before{transform:translateX(20px) !important;}
    .m-meta-bottom{display:flex;justify-content:flex-end;align-items:center;gap:4px;margin-top:5px;margin-bottom:0;font-size:11px;opacity:0.78;}
    .vc-call-card{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:12px;background:rgba(37,99,235,0.12);border:1px solid rgba(59,130,246,0.28);margin-top:2px;}
    .vc-call-card-ico{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
    .vc-call-join-btn{margin-left:auto;padding:6px 12px;border:none;border-radius:999px;background:#22c55e;color:#fff;font-size:12px;font-weight:700;cursor:pointer;}
    #room-feed{overflow-anchor:auto;scroll-behavior:auto;}
  `;
  document.head.appendChild(st);
}

function ensureIncomingCallOverlay() {
  ensureUiStyles();
  let el = document.getElementById("vc-incoming-overlay");
  if (el) return el;

  el = document.createElement("div");
  el.id = "vc-incoming-overlay";
  el.className = "hidden";
  el.innerHTML = `
    <div style="text-align:center;">
      <div id="vc-inc-type" style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#93c5fd;font-weight:600;margin-bottom:8px;">Incoming Call</div>
      <div id="vc-inc-name" style="font-size:28px;font-weight:700;margin-bottom:4px;">Caller</div>
      <div style="font-size:14px;color:#cbd5e1;">Ringing...</div>
    </div>
    <div class="vc-inc-av" id="vc-inc-av">C</div>
    <div class="vc-inc-actions">
      <div style="text-align:center;">
        <button type="button" class="vc-inc-btn vc-inc-decline" id="vc-inc-decline" aria-label="Decline">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="23" y1="1" x2="1" y2="23"/></svg>
        </button>
        <div style="font-size:12px;color:#e2e8f0;margin-top:8px;">Decline</div>
      </div>
      <div style="text-align:center;">
        <button type="button" class="vc-inc-btn vc-inc-accept" id="vc-inc-accept" aria-label="Accept">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
        </button>
        <div style="font-size:12px;color:#e2e8f0;margin-top:8px;">Accept</div>
      </div>
    </div>
  `;
  document.body.appendChild(el);
  el.querySelector("#vc-inc-decline").onclick = () => {
    stopRingTone();
    el.classList.add("hidden");
    incomingCallData = null;
  };
  el.querySelector("#vc-inc-accept").onclick = () => {
    const c = incomingCallData;
    stopRingTone();
    el.classList.add("hidden");
    incomingCallData = null;
    if (c) startCall(c.room_id, c.host_name || c.title || "Call", c.call_type || "audio", true);
  };
  return el;
}

function showIncomingCall(c) {
  if (!c || !fbUser || activeCallId) return;
  incomingCallData = c;
  const el = ensureIncomingCallOverlay();
  const caller = c.host_name || c.title || "Caller";
  el.querySelector("#vc-inc-type").textContent = c.call_type === "video" ? "Incoming Video Call" : "Incoming Voice Call";
  el.querySelector("#vc-inc-name").textContent = caller;
  el.querySelector("#vc-inc-av").textContent = caller[0].toUpperCase();
  el.classList.remove("hidden");
  startRingTone("in");
  toast(`${caller} is calling...`);
  showBrowserNotif(
    c.call_type === "video" ? "Incoming Video Call" : "Incoming Voice Call",
    `${caller} is calling you...`,
    () => {
      if (incomingCallData && !activeCallId) {
        stopRingTone();
        el.classList.add("hidden");
        const data = incomingCallData;
        incomingCallData = null;
        startCall(data.room_id, caller, data.call_type || "audio", true);
      }
    }
  );
}

function seedInitialCallKeys(next) {
  if (appStateHydrated) return;
  if (Array.isArray(next.callHistory)) {
    next.callHistory.forEach((c) => {
      if (c && c.room_id) seenCallKeys.add("h:" + c.room_id + ":" + (c.created_at || ""));
    });
  }
  if (next.chatSummaries && typeof next.chatSummaries === "object") {
    Object.keys(next.chatSummaries).forEach((cid) => {
      const s = next.chatSummaries[cid];
      if (s && typeof s.last_text === "string" && s.last_text.startsWith(CALL_SIG_PREFIX)) {
        seenCallKeys.add("s:" + cid + ":" + (s.last_at || ""));
      }
    });
  }
  appStateHydrated = true;
}

function checkIncomingCallsFromState(next) {
  if (!fbUser || activeCallId) return;
  const now = Date.now();

  if (Array.isArray(next.callHistory)) {
    for (const c of next.callHistory) {
      if (!c || !c.room_id || c.status !== "live") continue;
      if (c.host_uid === fbUser.uid) continue;
      const key = "h:" + c.room_id + ":" + (c.created_at || "");
      if (seenCallKeys.has(key)) continue;
      const ts = c.created_at ? new Date(c.created_at).getTime() : now;
      if (Math.abs(now - ts) > 120000) { seenCallKeys.add(key); continue; }
      const isForMe = c.room_id.startsWith("prv_") ? c.room_id.includes(String(fbUser.uid)) : true;
      if (isForMe) {
        seenCallKeys.add(key);
        showIncomingCall(c);
        return;
      }
    }
  }

  if (next.chatSummaries && typeof next.chatSummaries === "object") {
    for (const cid of Object.keys(next.chatSummaries)) {
      const s = next.chatSummaries[cid];
      if (!s || s.last_sender_uid === fbUser.uid) continue;
      const sig = parseCallSignal(s.last_text);
      if (!sig) continue;
      const key = "s:" + cid + ":" + (s.last_at || "");
      if (seenCallKeys.has(key)) continue;
      const ts = s.last_at ? new Date(s.last_at).getTime() : now;
      if (Math.abs(now - ts) > 120000) { seenCallKeys.add(key); continue; }
      const isForMe = sig.room_id.startsWith("prv_") ? sig.room_id.includes(String(fbUser.uid)) : true;
      if (isForMe) {
        seenCallKeys.add(key);
        showIncomingCall(sig);
        return;
      }
    }
  }
}

function getSid() {
  let s = localStorage.getItem(SID_KEY);
  if (!s) { s = "vc_" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(SID_KEY, s); }
  return s;
}

function rememberAccount(u) {
  if (!u?.uid) return;
  const arr = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]").filter((x) => x.uid !== u.uid);
  arr.unshift({ uid: u.uid, name: u.display_name || u.username || u.email || "Guest", username: u.username || "" });
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(arr.slice(0, 6)));
}

function toast(msg) {
  const b = document.getElementById("toast-pill");
  b.textContent = msg;
  b.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => b.classList.add("hidden"), 2300);
}

// Colorful, layered, animated Telegram-style inline SVG reactions (zero emojis)
const RX_SET = [
  {
    key: "thumb",
    svg: `<svg width="26" height="26" viewBox="0 0 32 32" fill="none"><defs><linearGradient id="rxThumbG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#60a5fa"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs><path d="M12.5 13.5l3.1-7.4a2.4 2.4 0 0 1 4.6 1.2L19.4 13h6.4a2.6 2.6 0 0 1 2.55 3.1l-1.7 8.4a2.8 2.8 0 0 1-2.75 2.25H12.5V13.5z" fill="url(#rxThumbG)"/><rect x="4" y="13" width="6.5" height="13.8" rx="2.4" fill="#1d4ed8"/><path d="M15.8 14.5l1.6-4.2" stroke="rgba(255,255,255,0.55)" stroke-width="1.6" stroke-linecap="round"/></svg>`
  },
  {
    key: "heart",
    svg: `<svg width="26" height="26" viewBox="0 0 32 32" fill="none"><defs><linearGradient id="rxHeartG" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0%" stop-color="#ff6b9d"/><stop offset="55%" stop-color="#f43f5e"/><stop offset="100%" stop-color="#be123c"/></linearGradient></defs><path d="M16 27.5s-10.5-6.6-10.5-14.2C5.5 8.8 9 5.5 12.8 5.5c2 0 3.2 1.2 3.2 2.2 0-1 1.2-2.2 3.2-2.2 3.8 0 7.3 3.3 7.3 7.8 0 7.6-10.5 14.2-10.5 14.2z" fill="url(#rxHeartG)"/><path d="M9.6 11.2c.4-1.6 1.6-2.7 3.1-2.9" stroke="rgba(255,255,255,0.75)" stroke-width="2" stroke-linecap="round"/></svg>`
  },
  {
    key: "star",
    svg: `<svg width="26" height="26" viewBox="0 0 32 32" fill="none"><defs><linearGradient id="rxStarG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#facc15"/><stop offset="100%" stop-color="#d97706"/></linearGradient></defs><path d="M16 3.5l3.7 7.5 8.3 1.2-6 5.8 1.4 8.2L16 22.3l-7.4 3.9 1.4-8.2-6-5.8 8.3-1.2L16 3.5z" fill="url(#rxStarG)" stroke="#b45309" stroke-width="0.9" stroke-linejoin="round"/><path d="M16 7.4l2.1 4.2" stroke="rgba(255,255,255,0.75)" stroke-width="1.6" stroke-linecap="round"/></svg>`
  },
  {
    key: "check",
    svg: `<svg width="26" height="26" viewBox="0 0 32 32" fill="none"><defs><linearGradient id="rxOkG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4ade80"/><stop offset="100%" stop-color="#16a34a"/></linearGradient></defs><circle cx="16" cy="16" r="12.5" fill="url(#rxOkG)"/><path d="M10.5 16.4l3.6 3.6 7.6-8" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  },
  {
    key: "bolt",
    svg: `<svg width="26" height="26" viewBox="0 0 32 32" fill="none"><defs><linearGradient id="rxBoltG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fde047"/><stop offset="55%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#ea580c"/></linearGradient></defs><path d="M18.2 3L7 17.6h7.5L13.3 29 25 14.4h-7.6L18.2 3z" fill="url(#rxBoltG)" stroke="#c2410c" stroke-width="0.8" stroke-linejoin="round"/><path d="M15.6 8.5l-4.2 5.4" stroke="rgba(255,255,255,0.7)" stroke-width="1.5" stroke-linecap="round"/></svg>`
  }
];
function rxSvg(k) { return RX_SET.find((x) => x.key === k)?.svg || RX_SET[0].svg; }

function openSheet(title, buildFn) {
  document.getElementById("sheet-title").textContent = title;
  const body = document.getElementById("sheet-body");
  body.innerHTML = "";
  buildFn(body, closeSheet);
  document.getElementById("sheet-backdrop").classList.remove("hidden");
}
function closeSheet() { document.getElementById("sheet-backdrop").classList.add("hidden"); }
document.getElementById("btn-sheet-close").onclick = closeSheet;
document.getElementById("sheet-backdrop").onclick = (e) => { if (e.target.id === "sheet-backdrop") closeSheet(); };

const SCREENS = ["view-chats", "view-calls", "view-updates", "view-contacts", "view-profile", "view-edit", "view-settings", "view-creator", "view-chat-room"];
function openScreen(id, showNav = true) {
  SCREENS.forEach((s) => document.getElementById(s).classList.toggle("hidden", s !== id));
  document.getElementById("bottom-nav").classList.toggle("hidden", !showNav);
}

document.querySelectorAll(".bnav").forEach((b) => {
  b.onclick = () => {
    currentTab = b.dataset.tab;
    document.querySelectorAll(".bnav").forEach((x) => x.classList.toggle("active", x === b));
    openScreen("view-" + currentTab, true);
    if (currentTab === "chats") { renderFolders(); renderChats(); }
    if (currentTab === "calls") renderCalls();
    if (currentTab === "updates") renderUpdates();
    if (currentTab === "contacts") renderContacts();
    if (currentTab === "profile") renderProfile();
  };
});

function syncIdentity() {
  if (!fbUser || !socket.connected) return;
  const isGuest = Boolean(fbUser.isAnonymous);
  socket.emit("auth_register", {
    uid: fbUser.uid,
    email: isGuest ? "" : (fbUser.email || ""),
    display_name: fbUser.displayName || (isGuest ? "Guest" : (fbUser.email ? fbUser.email.split("@")[0] : "Member")),
    avatar_url: isGuest ? "" : (fbUser.photoURL || ""),
    is_guest: isGuest,
    session_id: getSid(),
    device_label: navigator.platform || "Android"
  });
}

function enterGuestSession() {
  fbUser = { uid: getOrCreateGuestUid(), email: "", displayName: "Guest", photoURL: "", isAnonymous: true };
  document.getElementById("auth-screen").classList.add("hidden");
  document.getElementById("app-screen").classList.remove("hidden");
  document.getElementById("guest-banner").classList.remove("hidden");
  document.getElementById("auth-msg").textContent = "";
  if (socket.connected) {
    document.getElementById("conn-banner").classList.add("hidden");
    syncIdentity();
  } else {
    document.getElementById("conn-banner").classList.remove("hidden");
  }
}

function logoutGuestSession() {
  localStorage.removeItem(GUEST_UID_KEY);
  me = null;
  fbUser = null;
  currentChatId = null;
  currentPeer = null;
  document.getElementById("app-screen").classList.add("hidden");
  document.getElementById("auth-screen").classList.remove("hidden");
}

document.getElementById("btn-guest").onclick = () => {
  document.getElementById("btn-google")?.click();
};
document.getElementById("btn-close-guest").onclick = () => document.getElementById("guest-banner").classList.add("hidden");

window.__vcEnterRealUser = (u) => {
  if (!u || !u.uid) return;
  fbUser = {
    uid: u.uid,
    email: u.email || "",
    displayName: u.displayName || (u.email ? u.email.split("@")[0] : "User"),
    photoURL: u.photoURL || "",
    isAnonymous: false
  };
  document.getElementById("auth-screen")?.classList.add("hidden");
  document.getElementById("guest-banner")?.classList.add("hidden");
  document.getElementById("app-screen")?.classList.remove("hidden");
  const msg = document.getElementById("auth-msg");
  if (msg) msg.textContent = "";
  if (socket.connected) {
    document.getElementById("conn-banner")?.classList.add("hidden");
    socket.emit("auth_register", {
      uid: fbUser.uid,
      email: fbUser.email,
      display_name: fbUser.displayName,
      avatar_url: fbUser.photoURL,
      is_guest: false,
      session_id: getSid(),
      device_label: navigator.platform || "Android"
    });
  } else {
    document.getElementById("conn-banner")?.classList.remove("hidden");
  }
};

// Guest auto-login disabled: only real Google / Email Firebase sessions enter automatically
if (window.__vcRealUser) {
  fbUser = window.__vcRealUser;
  document.getElementById("auth-screen")?.classList.add("hidden");
  document.getElementById("guest-banner")?.classList.add("hidden");
  document.getElementById("app-screen")?.classList.remove("hidden");
}

socket.on("connect", () => {
  document.getElementById("conn-banner").classList.add("hidden");
  syncIdentity();
  if (currentChatId && fbUser) {
    socket.emit("chat_join", { chat_id: currentChatId, viewer_uid: fbUser.uid });
    socket.emit("chat_mark_read", { chat_id: currentChatId, viewer_uid: fbUser.uid });
  }
});
socket.on("disconnect", () => { if (fbUser) document.getElementById("conn-banner").classList.remove("hidden"); });
document.getElementById("btn-retry-conn").onclick = () => { socket.connect(); syncIdentity(); };
socket.on("app_toast", (m) => toast(m));

socket.on("profile_ready", (p) => {
  if (!p) return;
  me = p;
  rememberAccount(p);
  if (currentTab === "profile" && !currentChatId) renderProfile();
});

socket.on("app_state", (next) => {
  const wasHydrated = appStateHydrated;
  seedInitialCallKeys(next);
  store = { ...store, ...next };
  // Zero-flicker: only update currently visible tab (plus chat unread badge)
  renderFolders();
  renderChats();
  if (!currentChatId) {
    if (currentTab === "calls") renderCalls();
    else if (currentTab === "updates") renderUpdates();
    else if (currentTab === "contacts") renderContacts();
  }
  if (wasHydrated) checkIncomingCallsFromState(next);
  if (currentPeer) {
    const fresh = store.users.find((u) => u.uid === currentPeer.uid);
    if (fresh) {
      const nextSub = fresh.is_online ? "online" : fmtLastSeen(fresh.last_seen);
      const subEl = document.getElementById("room-sub");
      if (subEl && subEl.textContent !== nextSub && subEl.textContent !== "typing..." && subEl.textContent !== "recording...") {
        subEl.textContent = nextSub;
      }
      currentPeer = fresh;
    }
  }
});

// Fast real-time incoming message, instant call ring & instant read receipt listeners
socket.on("chat_new_msg", (msg) => {
  if (!msg || !msg.chat_id) return;
  const fromOther = msg.sender_uid !== fbUser?.uid;
  const callSig = parseCallSignal(msg.text);

  if (fromOther && callSig) {
    const key = "m:" + msg.id;
    if (!seenCallKeys.has(key)) {
      seenCallKeys.add(key);
      showIncomingCall(callSig);
    }
  }

  if (msg.chat_id === currentChatId) {
    const idx = currentMessages.findIndex((m) =>
      (m.pending || m.uploading) &&
      m.sender_uid === msg.sender_uid &&
      ((m.text && m.text === msg.text) || (m.media_type && m.media_type === msg.media_type))
    );
    if (idx >= 0) {
      currentMessages[idx] = msg;
    } else if (!currentMessages.some((m) => m.id === msg.id)) {
      currentMessages.push(msg);
      if (!fromOther) _forceScrollNext = true;
    }
    renderMessages();
    if (fromOther && document.visibilityState === "visible" && fbUser) {
      socket.emit("chat_mark_read", { chat_id: currentChatId, viewer_uid: fbUser.uid });
    }
  } else if (fromOther && !callSig) {
    playMsgChime();
    showBrowserNotif(
      msg.sender_name || "New Message",
      msg.text || (msg.media_type ? `Sent a ${msg.media_type}` : "New message"),
      () => {
        const conv = getConversations().find((c) => c.id === msg.chat_id);
        if (conv) openChatRoom(conv);
      }
    );
  }
  if (fromOther && !callSig && document.visibilityState !== "visible") {
    playMsgChime();
    showBrowserNotif(
      msg.sender_name || "New Message",
      msg.text || (msg.media_type ? `Sent a ${msg.media_type}` : "New message")
    );
  }
});

socket.on("chat_read_receipt", ({ chatId, viewerUid }) => {
  if (!chatId || chatId !== currentChatId || !viewerUid) return;
  let changed = false;
  currentMessages.forEach((m) => {
    if (m.sender_uid === viewerUid) return;
    if (!Array.isArray(m.delivered_to)) m.delivered_to = [];
    if (!Array.isArray(m.read_by)) m.read_by = [];
    if (!m.delivered_to.includes(viewerUid)) { m.delivered_to.push(viewerUid); changed = true; }
    if (!m.read_by.includes(viewerUid)) { m.read_by.push(viewerUid); changed = true; }
  });
  if (changed) renderMessages();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && currentChatId && fbUser) {
    socket.emit("chat_mark_read", { chat_id: currentChatId, viewer_uid: fbUser.uid });
  }
});

function pairKey(a, b) { return [String(a), String(b)].sort().join("__"); }
function getMeta(cid) { return store.chatMeta.find((m) => m.owner_uid === fbUser?.uid && m.chat_id === cid) || {}; }

function renderFolders() {
  const bar = document.getElementById("folder-bar");
  if (!bar) return;
  if (_lastFoldersKey === activeFolder && bar.children.length > 0) return;
  _lastFoldersKey = activeFolder;
  bar.innerHTML = "";
  ["all", "unread", "personal", "groups", "channels", "hidden"].forEach((f) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "fchip" + (activeFolder === f ? " active" : "");
    b.textContent = f[0].toUpperCase() + f.slice(1);
    b.onclick = () => { activeFolder = f; renderFolders(); renderChats(true); };
    bar.appendChild(b);
  });
}

function getConversations() {
  if (!fbUser) return [];
  const items = [
    { id: "saved_" + fbUser.uid, kind: "personal", title: "Saved Messages", sub: "Notes", online: false, peer: null, isSaved: true },
    { id: "global", kind: "group", title: "Global Lounge", sub: `${store.users.length} members`, online: false, peer: null }
  ];
  store.users.filter((u) => u.uid !== fbUser.uid).forEach((u) => {
    const nm = u.display_name || u.name || u.username || "Member";
    items.push({
      id: pairKey(fbUser.uid, u.uid), kind: "personal", title: nm,
      sub: u.is_online ? "online" : fmtLastSeen(u.last_seen),
      avatarUrl: u.avatar_url || "", online: Boolean(u.is_online), peer: u
    });
  });
  store.groups.forEach((g) => {
    items.push({
      id: g.id, kind: g.kind === "channel" ? "channel" : "group", title: g.name,
      sub: `${(g.members || []).length} members`, avatarUrl: g.avatar_url || "", online: false, peer: null
    });
  });
  return items;
}

function getChatSummary(cid) {
  return (store.chatSummaries && store.chatSummaries[cid]) || {};
}

function renderChats(force = false) {
  if (!fbUser) return;
  const q = document.getElementById("chat-search").value.trim().toLowerCase();
  const all = getConversations();
  const archCount = all.filter((c) => getMeta(c.id).archived).length;
  const archEl = document.getElementById("archive-count");
  if (archEl && archEl.textContent !== String(archCount)) archEl.textContent = archCount;

  let totalUnread = 0;
  const list = all.filter((c) => {
    const m = getMeta(c.id);
    const sum = getChatSummary(c.id);
    const uCount = Number(sum.unread_count || 0) || (m.unread ? 1 : 0);
    if (uCount > 0 && !m.hidden && !m.archived) totalUnread += uCount;
    if (activeFolder === "hidden") return Boolean(m.hidden);
    if (m.hidden || m.archived) return false;
    if (activeFolder === "unread" && uCount === 0) return false;
    if (activeFolder === "personal" && c.kind !== "personal") return false;
    if (activeFolder === "groups" && c.kind !== "group") return false;
    if (activeFolder === "channels" && c.kind !== "channel") return false;
    return !q || c.title.toLowerCase().includes(q) || (m.draft || "").toLowerCase().includes(q) || (sum.last_text || "").toLowerCase().includes(q);
  });

  const pill = document.getElementById("nav-unread-badge");
  const pillTxt = totalUnread > 99 ? "99+" : String(totalUnread);
  if (pill.textContent !== pillTxt) pill.textContent = pillTxt;
  pill.classList.toggle("hidden", totalUnread === 0);

  list.sort((a, b) => {
    const pinDiff = Number(Boolean(getMeta(b.id).pinned)) - Number(Boolean(getMeta(a.id).pinned));
    if (pinDiff !== 0) return pinDiff;
    const ta = getChatSummary(a.id).last_at ? new Date(getChatSummary(a.id).last_at).getTime() : 0;
    const tb = getChatSummary(b.id).last_at ? new Date(getChatSummary(b.id).last_at).getTime() : 0;
    return tb - ta;
  });

  // Skip DOM rebuild when nothing actually changed (prevents list flicker & scroll jump!)
  const sigKey = activeFolder + "|" + q + "|" + list.map((c) => {
    const m = getMeta(c.id);
    const sum = getChatSummary(c.id);
    return `${c.id}:${c.title}:${c.online ? 1 : 0}:${m.pinned ? 1 : 0}:${m.draft || ""}:${sum.last_at || ""}:${sum.last_text || ""}:${sum.unread_count || 0}`;
  }).join("~");
  if (!force && sigKey === _lastChatsKey) return;
  _lastChatsKey = sigKey;

  const wrap = document.getElementById("chat-list");
  const prevScroll = wrap.scrollTop;
  const frag = document.createDocumentFragment();
  list.forEach((c) => {
    const m = getMeta(c.id);
    const sum = getChatSummary(c.id);
    const uCount = Number(sum.unread_count || 0) || (m.unread ? 1 : 0);
    const sig = parseCallSignal(sum.last_text);
    const displayLast = sig ? (sig.call_type === "video" ? "Video Call" : "Voice Call") : sum.last_text;
    const preview = m.draft ? ("Draft: " + m.draft) : (displayLast ? ((sum.last_sender_uid === fbUser.uid ? "You: " : "") + displayLast) : c.sub);
    const timeLabel = sum.last_at ? fmtTime(sum.last_at) : (m.pinned ? "Pin" : m.muted ? "Mute" : "");
    const row = document.createElement("div");
    row.className = "chat-row";
    row.innerHTML = `
      <div class="avatar">${c.avatarUrl ? `<img src="${esc(c.avatarUrl)}" alt="">` : esc(c.title[0].toUpperCase())}${c.online ? `<span class="sdot on"></span>` : ""}</div>
      <div class="flex-1 min-w-0">
        <div class="row">
          <strong class="ellipsis flex-1">${esc(c.title)}</strong>
          <span class="sub-txt" style="font-size:11.5px;${uCount > 0 ? "color:#2563eb;font-weight:600;" : ""}">${esc(timeLabel)}</span>
        </div>
        <div class="row">
          <span class="sub-txt ellipsis flex-1">${esc(preview)}</span>
          ${uCount > 0 ? `<span class="unread-badge">${uCount > 99 ? "99+" : uCount}</span>` : ""}
        </div>
      </div>
    `;
    row.onclick = () => {
      if (store.chatSummaries && store.chatSummaries[c.id]) store.chatSummaries[c.id].unread_count = 0;
      if (m.unread) socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: c.id, patch: { unread: false } });
      openChatRoom(c);
    };
    frag.appendChild(row);
  });
  wrap.innerHTML = "";
  wrap.appendChild(frag);
  wrap.scrollTop = prevScroll;
}

document.getElementById("chat-search").oninput = () => renderChats(true);
document.getElementById("btn-archived-toggle").onclick = () => { activeFolder = activeFolder === "archived" ? "all" : "archived"; renderChats(true); };
document.getElementById("btn-open-saved").onclick = () => { if (fbUser) openChatRoom({ id: "saved_" + fbUser.uid, title: "Saved Messages", sub: "Notes", isSaved: true }); };
document.getElementById("btn-fab-new").onclick = () => { currentTab = "contacts"; document.querySelectorAll(".bnav").forEach((x) => x.classList.toggle("active", x.dataset.tab === "contacts")); openScreen("view-contacts", true); renderContacts(); };
document.getElementById("btn-fab-cam").onclick = () => { if (fbUser) openChatRoom({ id: "saved_" + fbUser.uid, title: "Saved Messages", sub: "Notes", isSaved: true }); document.getElementById("chat-attach-input").click(); };

function openChatRoom(conv) {
  currentChatId = conv.id;
  currentPeer = conv.peer || null;
  _renderedChatId = null;
  _forceScrollNext = true;
  currentMessages = [];
  replyCtx = null; editCtx = null;
  document.getElementById("room-reply-bar").classList.add("hidden");
  document.getElementById("room-menu-pop").classList.add("hidden");
  document.getElementById("room-search-strip").classList.add("hidden");

  document.getElementById("room-title").textContent = conv.title;
  document.getElementById("room-sub").textContent = conv.sub;
  document.getElementById("room-av").innerHTML = conv.avatarUrl ? `<img src="${esc(conv.avatarUrl)}" alt="">` : esc(conv.title[0].toUpperCase());
  document.getElementById("btn-room-call").classList.toggle("hidden", Boolean(conv.isSaved));

  const inp = document.getElementById("chat-text-input");
  inp.value = getMeta(conv.id).draft || "";
  syncMicSend();

  document.getElementById("room-feed").innerHTML = "";
  openScreen("view-chat-room", false);
  socket.emit("chat_join", { chat_id: conv.id, viewer_uid: fbUser.uid });
  socket.emit("chat_mark_read", { chat_id: conv.id, viewer_uid: fbUser.uid });
}

document.getElementById("btn-chat-back").onclick = () => {
  if (currentChatId && fbUser) {
    socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { draft: document.getElementById("chat-text-input").value } });
  }
  currentChatId = null; currentPeer = null; _renderedChatId = null;
  openScreen("view-" + currentTab, true);
  if (currentTab === "chats") renderChats();
};

document.getElementById("room-head-info").onclick = () => {
  if (currentPeer) openPeerSheet(currentPeer);
  else { currentTab = "profile"; document.querySelectorAll(".bnav").forEach((x) => x.classList.toggle("active", x.dataset.tab === "profile")); renderProfile(); openScreen("view-profile", true); }
};

const chatTextInp = document.getElementById("chat-text-input");
function syncMicSend() {
  const has = chatTextInp.value.trim().length > 0;
  document.getElementById("ico-mic").classList.toggle("hidden", has);
  document.getElementById("ico-send").classList.toggle("hidden", !has);
}
chatTextInp.oninput = () => {
  syncMicSend();
  if (currentChatId && me) {
    socket.emit("chat_activity", { chat_id: currentChatId, sender_name: me.display_name, mode: "typing", active: true });
    clearTimeout(chatTextInp._t);
    chatTextInp._t = setTimeout(() => socket.emit("chat_activity", { chat_id: currentChatId, sender_name: me.display_name, mode: "typing", active: false }), 1100);
  }
};

document.getElementById("btn-smart-action").onclick = async () => {
  ensureNotifPermission(true);
  const txt = chatTextInp.value.trim();
  if (txt) {
    if (editCtx) {
      socket.emit("msg_edit", { message_id: editCtx.id, chat_id: currentChatId, uid: fbUser.uid, text: txt });
      editCtx = null;
    } else {
      const tempId = "tmp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const nowIso = new Date().toISOString();
      const optimisticMsg = {
        id: tempId,
        chat_id: currentChatId,
        sender_uid: fbUser.uid,
        sender_name: me?.display_name || "Guest",
        text: txt,
        reply_to_id: replyCtx?.id || null,
        reply_preview: replyCtx?.preview || null,
        created_at: nowIso,
        delivered_to: [],
        read_by: [],
        pending: true
      };
      currentMessages.push(optimisticMsg);
      _forceScrollNext = true;
      if (!store.chatSummaries) store.chatSummaries = {};
      store.chatSummaries[currentChatId] = {
        last_at: nowIso,
        last_text: txt.slice(0, 60),
        last_sender_uid: fbUser.uid,
        unread_count: 0
      };
      renderMessages();
      renderChats();

      socket.emit("chat_send", {
        chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Guest",
        text: txt, reply_to_id: replyCtx?.id || null, reply_preview: replyCtx?.preview || null
      });
    }
    chatTextInp.value = ""; replyCtx = null;
    document.getElementById("room-reply-bar").classList.add("hidden");
    syncMicSend();
    return;
  }

  if (!voiceRecorder) {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceRecorder = new MediaRecorder(st);
      voiceChunks = [];
      voiceRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) voiceChunks.push(ev.data); };
      voiceRecorder.onstop = async () => {
        st.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunks, { type: "audio/webm" });
        const url = await uploadFile(new File([blob], "voice.webm", { type: "audio/webm" }), "video");
        if (url) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Guest", text: "", media_url: url, media_type: "audio" });
        voiceRecorder = null;
      };
      voiceRecorder.start();
      toast("Recording");
    } catch (e) { toast(e.message); }
  } else {
    voiceRecorder.stop();
  }
};
chatTextInp.onkeydown = (e) => { if (e.key === "Enter" && chatTextInp.value.trim()) document.getElementById("btn-smart-action").click(); };

socket.on("chat_messages_sync", ({ chatId, messages }) => {
  if (chatId !== currentChatId) return;
  const serverList = (messages || []).filter((m) => !(m.deleted_for || []).includes(fbUser?.uid));
  const pendingUploads = currentMessages.filter((m) => m.uploading);
  currentMessages = pendingUploads.length ? [...serverList, ...pendingUploads] : serverList;
  renderMessages();
});

socket.on("chat_activity", ({ chat_id, mode, active }) => {
  if (chat_id !== currentChatId) return;
  document.getElementById("room-sub").textContent = active ? (mode === "recording" ? "recording..." : "typing...") : (currentPeer?.is_online ? "online" : "offline");
});

function formatRich(raw) {
  let s = esc(raw || "");
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*(.+?)\*/g, "<em>$1</em>");
  s = s.replace(/`([^`]+?)`/g, "<code>$1</code>");
  s = s.replace(/\|\|(.+?)\|\|/g, `<span class="spoiler" onclick="this.classList.toggle('shown')">$1</span>`);
  s = s.replace(/(@[a-zA-Z0-9_]+|@everyone|#[a-zA-Z0-9_]+)/g, "<strong>$1</strong>");
  s = s.replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" target="_blank" rel="noopener">$1</a>`);
  return s;
}

// 4-State Ticks: Uploading/Clock -> 1-Tick (Sent) -> 2-Tick (Delivered/Online) -> 2-Tick Blue (Seen)
function tickText(m) {
  if (m.sender_uid !== fbUser?.uid) return "";
  if (m.uploading) {
    return `<span title="Uploading" style="display:inline-flex;align-items:center;vertical-align:middle;color:#60a5fa;"><svg class="vc-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg></span>`;
  }
  if (m.pending) {
    return `<span title="Sending" style="display:inline-flex;align-items:center;vertical-align:middle;opacity:0.78;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg></span>`;
  }
  if ((m.read_by || []).some((x) => x !== fbUser.uid)) {
    return `<span title="Seen" style="display:inline-flex;align-items:center;vertical-align:middle;color:#38bdf8;"><svg width="16" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L7 17l-5-5"/><path d="M22 10l-7.5 7.5L13 16"/></svg></span>`;
  }
  if ((m.delivered_to || []).some((x) => x !== fbUser.uid) || Boolean(currentPeer?.is_online)) {
    return `<span title="Delivered" style="display:inline-flex;align-items:center;vertical-align:middle;opacity:0.82;"><svg width="16" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L7 17l-5-5"/><path d="M22 10l-7.5 7.5L13 16"/></svg></span>`;
  }
  return `<span title="Sent" style="display:inline-flex;align-items:center;vertical-align:middle;opacity:0.82;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`;
}

function buildMsgInnerHtml(m, mine, showSenderName) {
  let innerMedia = "";
  if (m.media_url && m.media_type === "image") innerMedia = `<img class="m-img" src="${esc(m.media_url)}" alt="">`;
  else if (m.media_url && m.media_type === "video") innerMedia = `<video class="m-img" src="${esc(m.media_url)}" controls playsinline></video>`;
  else if (m.media_url && m.media_type === "audio") innerMedia = `<audio src="${esc(m.media_url)}" controls></audio>`;

  const uploadOverlay = m.uploading
    ? `<div class="vc-upload-badge"><svg class="vc-spin" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg><span>Uploading...</span></div>`
    : "";
  const mediaHtml = innerMedia ? `<div class="vc-media-wrap">${innerMedia}${uploadOverlay}</div>` : "";

  const rx = m.reactions || {};
  const rxHtml = Object.keys(rx).filter((k) => (rx[k] || []).length > 0).map((k) =>
    `<button type="button" class="rx-pill" data-k="${esc(k)}">${rxSvg(k)}<span>${rx[k].length}</span></button>`
  ).join("");

  const callSig = parseCallSignal(m.text);
  const bodyHtml = callSig
    ? `<div class="vc-call-card"><span class="vc-call-card-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></span><div><strong style="font-size:13.5px;display:block;">${callSig.call_type === "video" ? "Video Call" : "Voice Call"}</strong><span class="sub-txt" style="font-size:11.5px;">${mine ? "Started call" : "Incoming call"}</span></div><button type="button" class="vc-call-join-btn">Join</button></div>`
    : (m.text ? `<div class="m-body">${formatRich(m.text)}</div>` : "");

  const topMeta = showSenderName
    ? `<div class="m-meta" style="margin-bottom:4px;font-weight:600;color:#2563eb;"><span>${esc(m.sender_name || "Guest")}</span></div>`
    : "";
  const bottomMeta = `<div class="m-meta m-meta-bottom">${m.is_edited ? `<span>edited •</span>` : ""}<span>${fmtTime(m.created_at)}</span>${mine ? `<span>${tickText(m)}</span>` : ""}</div>`;

  return {
    html: `${topMeta}${m.reply_preview ? `<div class="sub-txt">${esc(m.reply_preview)}</div>` : ""}${bodyHtml}${mediaHtml}${bottomMeta}${rxHtml ? `<div class="m-rx">${rxHtml}</div>` : ""}`,
    callSig,
    bottomMetaInner: `${m.is_edited ? `<span>edited •</span>` : ""}<span>${fmtTime(m.created_at)}</span>${mine ? `<span>${tickText(m)}</span>` : ""}`,
    rxHtml
  };
}

function bindMsgCardEvents(card, m, callSig) {
  if (callSig) {
    const jb = card.querySelector(".vc-call-join-btn");
    if (jb) jb.onclick = (ev) => { ev.stopPropagation(); startCall(callSig.room_id, callSig.host_name || "Call", callSig.call_type, true); };
  }
  card.querySelectorAll(".rx-pill").forEach((b) => {
    b.onclick = () => socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: b.dataset.k });
  });
  if (!card._vcBound) {
    card._vcBound = true;
    let t = null;
    card.addEventListener("touchstart", () => {
      const latest = currentMessages.find((x) => String(x.id) === card.dataset.mid) || m;
      t = setTimeout(() => { try { window.getSelection()?.removeAllRanges(); } catch {} openMsgActions(latest); }, 380);
    }, { passive: true });
    card.addEventListener("touchend", () => clearTimeout(t));
    card.addEventListener("touchmove", () => clearTimeout(t), { passive: true });
    card.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      try { window.getSelection()?.removeAllRanges(); } catch {}
      const latest = currentMessages.find((x) => String(x.id) === card.dataset.mid) || m;
      openMsgActions(latest);
    });
  }
}

// Smooth in-place keyed DOM diffing: NEVER reloads images, NEVER jumps scroll!
function renderMessages() {
  ensureUiStyles();
  const pin = currentMessages.find((m) => m.is_pinned);
  const pinBar = document.getElementById("room-pin-bar");
  if (pin) { pinBar.classList.remove("hidden"); pinBar.textContent = "Pinned: " + (pin.text || "Media"); }
  else pinBar.classList.add("hidden");

  const feed = document.getElementById("room-feed");
  const nearBottom = _forceScrollNext || (feed.scrollHeight - feed.scrollTop - feed.clientHeight < 150);
  const isPersonalChat = Boolean(currentPeer) || String(currentChatId || "").startsWith("saved_") || String(currentChatId || "").includes("__");

  if (_renderedChatId !== currentChatId) {
    feed.innerHTML = "";
    _renderedChatId = currentChatId;
  }

  const existing = new Map();
  Array.from(feed.children).forEach((el) => {
    if (el.dataset && el.dataset.mid) existing.set(el.dataset.mid, el);
  });

  const liveIds = new Set();
  let prevSenderUid = null;

  currentMessages.forEach((m) => {
    const mid = String(m.id);
    liveIds.add(mid);
    const mine = m.sender_uid === fbUser?.uid;
    const showSenderName = !mine && !isPersonalChat && m.sender_uid !== prevSenderUid;
    prevSenderUid = m.sender_uid;

    const isMatch = searchMatches[searchCursor] === m.id;
    const existingEl = existing.get(mid);

    const metaSig = `${m.is_edited ? 1 : 0}|${m.uploading ? 1 : 0}|${m.pending ? 1 : 0}|${(m.delivered_to || []).length}|${(m.read_by || []).length}|${JSON.stringify(m.reactions || {})}|${m.text || ""}|${m.media_url || ""}|${isMatch ? 1 : 0}`;

    if (existingEl) {
      if (existingEl._vcSig === metaSig) return;
      existingEl.classList.toggle("match", isMatch);

      // Update ONLY bottom metadata (time/tick/edited) & reactions if text/media didn't change
      const sameContent = existingEl._vcText === (m.text || "") && existingEl._vcMedia === (m.media_url || "") && existingEl._vcUp === Boolean(m.uploading);
      if (sameContent) {
        const built = buildMsgInnerHtml(m, mine, showSenderName);
        const bm = existingEl.querySelector(".m-meta-bottom");
        if (bm) bm.innerHTML = built.bottomMetaInner;
        let rxBox = existingEl.querySelector(".m-rx");
        if (built.rxHtml) {
          if (!rxBox) { rxBox = document.createElement("div"); rxBox.className = "m-rx"; existingEl.appendChild(rxBox); }
          rxBox.innerHTML = built.rxHtml;
          rxBox.querySelectorAll(".rx-pill").forEach((b) => {
            b.onclick = () => socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: b.dataset.k });
          });
        } else if (rxBox) {
          rxBox.remove();
        }
        existingEl._vcSig = metaSig;
        return;
      }

      const built = buildMsgInnerHtml(m, mine, showSenderName);
      existingEl.innerHTML = built.html;
      existingEl._vcSig = metaSig;
      existingEl._vcText = m.text || "";
      existingEl._vcMedia = m.media_url || "";
      existingEl._vcUp = Boolean(m.uploading);
      bindMsgCardEvents(existingEl, m, built.callSig);
      return;
    }

    const card = document.createElement("div");
    card.className = "msg-card" + (mine ? " mine" : "") + (isMatch ? " match" : "");
    card.dataset.mid = mid;
    const built = buildMsgInnerHtml(m, mine, showSenderName);
    card.innerHTML = built.html;
    card._vcSig = metaSig;
    card._vcText = m.text || "";
    card._vcMedia = m.media_url || "";
    card._vcUp = Boolean(m.uploading);
    bindMsgCardEvents(card, m, built.callSig);
    feed.appendChild(card);
  });

  existing.forEach((el, id) => {
    if (!liveIds.has(id)) el.remove();
  });

  if (nearBottom) {
    feed.scrollTop = feed.scrollHeight;
  }
  _forceScrollNext = false;
}

function openMsgActions(m) {
  try { window.getSelection()?.removeAllRanges(); } catch {}
  ensureUiStyles();
  const mine = m.sender_uid === fbUser?.uid;
  openSheet("Message", (box, close) => {
    const rxRow = document.createElement("div");
    rxRow.className = "vc-rx-strip";
    RX_SET.forEach((r) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "vc-rx-btn rx-btn-anim";
      b.innerHTML = r.svg;
      b.onclick = () => {
        socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: r.key });
        close();
      };
      rxRow.appendChild(b);
    });
    box.appendChild(rxRow);

    const add = (label, fn) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-soft full"; b.textContent = label;
      b.onclick = () => { fn(); close(); }; box.appendChild(b);
    };
    add("Reply", () => { replyCtx = { id: m.id, preview: m.text || "Media" }; document.getElementById("room-reply-txt").textContent = replyCtx.preview; document.getElementById("room-reply-bar").classList.remove("hidden"); });
    add("Copy", async () => { try { await navigator.clipboard.writeText(m.text || ""); toast("Copied"); } catch {} });
    add(m.is_pinned ? "Unpin" : "Pin", () => socket.emit("msg_pin", { message_id: m.id, chat_id: currentChatId }));
    if (mine) add("Edit", () => { editCtx = m; chatTextInp.value = m.text || ""; syncMicSend(); chatTextInp.focus(); });
    add("Delete for Me", () => socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "me" }));
    if (mine) add("Delete for Everyone", () => socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "everyone" }));
  });
}

document.getElementById("btn-reply-cancel").onclick = () => { replyCtx = null; document.getElementById("room-reply-bar").classList.add("hidden"); };

document.getElementById("btn-room-menu").onclick = () => {
  const pop = document.getElementById("room-menu-pop");
  pop.innerHTML = "";
  const m = getMeta(currentChatId);
  const items = [
    ["Search", () => document.getElementById("room-search-strip").classList.toggle("hidden")],
    ["Video Call", () => startCall(currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId, document.getElementById("room-title").textContent, "video", false, currentChatId)],
    ["Poll", () => openSheet("Poll", (box, close) => {
      box.innerHTML = `<input id="p_q" type="text" placeholder="Name" /><input id="p_a" type="text" placeholder="Name" /><input id="p_b" type="text" placeholder="Name" /><button id="p_go" type="button" class="btn btn-primary full">Send</button>`;
      box.querySelector("#p_go").onclick = () => {
        const q = box.querySelector("#p_q").value.trim();
        if (q) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Guest", text: q, poll_data: { question: q, options: [{ label: box.querySelector("#p_a").value.trim() || "Yes", voters: [] }, { label: box.querySelector("#p_b").value.trim() || "No", voters: [] }] } });
        close();
      };
    })],
    ["Live Map", () => {
      document.getElementById("room-map-box").classList.remove("hidden");
      if (!leafletMap && window.L) {
        leafletMap = L.map("room-leaflet").setView([28.6692, 77.4538], 14);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png").addTo(leafletMap);
        leafletMarkers = L.layerGroup().addTo(leafletMap);
      }
      navigator.geolocation?.getCurrentPosition((pos) => {
        const pt = [pos.coords.latitude, pos.coords.longitude];
        leafletMap?.setView(pt, 15); leafletMarkers?.clearLayers();
        if (window.L) L.marker(pt).addTo(leafletMarkers);
        socket.emit("live_location_update", { chat_id: currentChatId, user_uid: fbUser.uid, user_name: me?.display_name || "Guest", lat: pt[0], lon: pt[1], duration_min: 15 });
      });
    }],
    [m.pinned ? "Unpin" : "Pin", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { pinned: !m.pinned } })],
    [m.muted ? "Unmute" : "Mute", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { muted: !m.muted } })],
    [m.archived ? "Unarchive" : "Archive", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { archived: !m.archived } })],
    ["Clear", () => socket.emit("chat_clear", { chat_id: currentChatId, uid: fbUser.uid })]
  ];
  items.forEach(([lbl, fn]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "menu-item"; b.textContent = lbl;
    b.onclick = () => { pop.classList.add("hidden"); fn(); };
    pop.appendChild(b);
  });
  pop.classList.toggle("hidden");
};

document.getElementById("room-search-inp").oninput = () => {
  const q = document.getElementById("room-search-inp").value.trim().toLowerCase();
  searchMatches = q ? currentMessages.filter((m) => (m.text || "").toLowerCase().includes(q)).map((m) => m.id) : [];
  searchCursor = searchMatches.length ? 0 : -1;
  renderMessages();
};
document.getElementById("btn-find-up").onclick = () => { if (searchMatches.length) { searchCursor = (searchCursor - 1 + searchMatches.length) % searchMatches.length; renderMessages(); } };
document.getElementById("btn-find-dn").onclick = () => { if (searchMatches.length) { searchCursor = (searchCursor + 1) % searchMatches.length; renderMessages(); } };

async function uploadFile(file, kind = "image") {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${kind}/upload`, { method: "POST", body: fd });
  const j = await r.json();
  return j.secure_url || null;
}

// Instant optimistic photo/video preview + spinner while uploading in background
document.getElementById("chat-attach-input").onchange = async (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = "";
  for (const f of files) {
    const mtype = f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "image";
    const tempId = "upl_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    const localUrl = URL.createObjectURL(f);
    const nowIso = new Date().toISOString();
    const opt = {
      id: tempId,
      chat_id: currentChatId,
      sender_uid: fbUser.uid,
      sender_name: me?.display_name || "Guest",
      text: "",
      media_url: localUrl,
      media_type: mtype,
      created_at: nowIso,
      delivered_to: [],
      read_by: [],
      pending: true,
      uploading: true
    };
    currentMessages.push(opt);
    _forceScrollNext = true;
    renderMessages();

    try {
      const url = await uploadFile(f, mtype === "image" ? "image" : "video");
      if (url) {
        const idx = currentMessages.findIndex((x) => x.id === tempId);
        if (idx >= 0) {
          currentMessages[idx].uploading = false;
          currentMessages[idx].media_url = url;
        }
        renderMessages();
        socket.emit("chat_send", {
          chat_id: currentChatId,
          sender_uid: fbUser.uid,
          sender_name: me?.display_name || "Guest",
          text: "",
          media_url: url,
          media_type: mtype
        });
      } else {
        currentMessages = currentMessages.filter((x) => x.id !== tempId);
        renderMessages();
        toast("Upload failed");
      }
    } catch {
      currentMessages = currentMessages.filter((x) => x.id !== tempId);
      renderMessages();
      toast("Upload failed");
    }
  }
};

function renderProfile() {
  if (!me) return;
  const wrap = document.getElementById("profile-body");
  const nm = me.display_name || me.name || me.username || "Guest";

  const rows = [];
  if (me.bio) rows.push({ val: me.bio, sub: "Bio", cls: "c-teal", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/></svg>` });
  if (me.username) rows.push({ val: "@" + me.username, sub: "Username", cls: "c-amber", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>` });
  if (me.perm_id) rows.push({ val: String(me.perm_id), sub: "ID", cls: "c-indigo", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/></svg>` });
  if (me.birthday) rows.push({ val: me.birthday, sub: "Birthday", cls: "c-rose", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/></svg>` });
  if (me.website) rows.push({ val: me.website, sub: "Link", cls: "c-blue", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>` });

  wrap.innerHTML = `
    <div class="profile-hero-card">
      <div class="hero-av">${me.avatar_url ? `<img src="${esc(me.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}</div>
      <strong>${esc(nm)}</strong>
      <span class="sub-txt">${me.is_online ? "online" : "offline"}</span>
    </div>
    <div class="call-quick-row">
      <button type="button" class="tile-btn" id="pv-photo">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
        <span>Set Photo</span>
      </button>
      <button type="button" class="tile-btn" id="pv-edit">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        <span>Edit Info</span>
      </button>
      <button type="button" class="tile-btn" id="pv-qr">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="3" height="3"/></svg>
        <span>QR</span>
      </button>
      <button type="button" class="tile-btn" id="pv-set">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span>Settings</span>
      </button>
    </div>
    ${rows.length ? `<div class="group-card">${rows.map((r, i) => `
      ${i > 0 ? `<div class="sep-line"></div>` : ""}
      <div class="info-item">
        <span class="row-ico ${r.cls}">${r.svg}</span>
        <div class="flex-1 min-w-0">
          <div class="selectable">${esc(r.val)}</div>
          <span class="sub-txt">${esc(r.sub)}</span>
        </div>
      </div>
    `).join("")}</div>` : ""}
  `;

  wrap.querySelector("#pv-photo").onclick = () => { openEditView(); document.getElementById("edit-photo-file").click(); };
  wrap.querySelector("#pv-edit").onclick = openEditView;
  wrap.querySelector("#pv-qr").onclick = openQrSheet;
  wrap.querySelector("#pv-set").onclick = () => { renderSettings(); openScreen("view-settings", false); };
}

function openEditView() {
  if (!me) return;
  croppedAvatar = ""; removePhotoFlag = false;
  document.getElementById("crop-wrap").classList.add("hidden");
  document.getElementById("inp-display-name").value = me.display_name || me.name || "";
  document.getElementById("inp-bio").value = me.bio || "";
  document.getElementById("inp-username").value = me.username || "";
  document.getElementById("inp-birthday").value = me.birthday || "";
  document.getElementById("inp-website").value = me.website || "";
  document.getElementById("edit-av-inner").innerHTML = me.avatar_url ? `<img src="${esc(me.avatar_url)}" alt="">` : esc((me.display_name || "U")[0].toUpperCase());
  openScreen("view-edit", false);
}

document.getElementById("btn-edit-cancel").onclick = () => openScreen("view-profile", true);
document.getElementById("edit-av-tap").onclick = () => document.getElementById("edit-photo-file").click();

const cCanvas = document.getElementById("crop-canvas");
const cCtx = cCanvas.getContext("2d");
function drawCrop() {
  if (!rawPhotoImg) return;
  const z = parseFloat(document.getElementById("crop-zoom").value || "1");
  const s = Math.min(rawPhotoImg.width, rawPhotoImg.height) / z;
  cCtx.clearRect(0, 0, cCanvas.width, cCanvas.height);
  cCtx.drawImage(rawPhotoImg, (rawPhotoImg.width - s) / 2, (rawPhotoImg.height - s) / 2, s, s, 0, 0, cCanvas.width, cCanvas.height);
  croppedAvatar = cCanvas.toDataURL("image/jpeg", 0.85);
}

document.getElementById("edit-photo-file").onchange = (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  removePhotoFlag = false;
  const r = new FileReader();
  r.onload = () => { const im = new Image(); im.onload = () => { rawPhotoImg = im; document.getElementById("crop-wrap").classList.remove("hidden"); drawCrop(); }; im.src = r.result; };
  r.readAsDataURL(f);
};
document.getElementById("crop-zoom").oninput = drawCrop;
document.getElementById("btn-remove-photo").onclick = () => { removePhotoFlag = true; croppedAvatar = ""; document.getElementById("crop-wrap").classList.add("hidden"); };

document.getElementById("btn-edit-commit").onclick = () => {
  if (!fbUser) return;
  socket.emit("profile_update", {
    uid: fbUser.uid, display_name: document.getElementById("inp-display-name").value,
    username: document.getElementById("inp-username").value, bio: document.getElementById("inp-bio").value,
    birthday: document.getElementById("inp-birthday").value, website: document.getElementById("inp-website").value,
    avatar_url: removePhotoFlag ? "" : (croppedAvatar || me?.avatar_url || ""), remove_avatar: removePhotoFlag
  });
};

socket.on("profile_result", (res) => {
  if (res?.ok) { toast("Saved"); openScreen("view-profile", true); }
  else toast(res?.error || "Error");
});

function renderSettings() {
  const wrap = document.getElementById("settings-body");
  const known = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]");
  const notifState = ("Notification" in window)
    ? (Notification.permission === "granted" ? "Allowed" : Notification.permission === "denied" ? "Blocked" : "Tap to enable")
    : "Unsupported";
  const rows = [
    { t: "Account", s: me ? `@${me.username}` : "Guest", cls: "c-blue", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`, fn: openEditView },
    { t: "Guest Sessions", s: `${known.length} saved`, cls: "c-teal", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/></svg>`, fn: () => openSheet("Guest Sessions", (box, close) => {
      known.forEach((a) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-soft full"; b.textContent = a.name; b.onclick = () => { close(); logoutGuestSession(); }; box.appendChild(b); });
    })},
    { t: "Privacy & Security", s: "Visibility & sessions", cls: "c-green", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`, fn: () => toast("Synced") },
    { t: "Notifications", s: notifState, cls: "c-rose", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/></svg>`, fn: () => { ensureNotifPermission(false); setTimeout(renderSettings, 600); } },
    { t: "Reset Guest", s: "Start fresh guest ID", cls: "c-slate", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`, fn: logoutGuestSession }
  ];

  wrap.innerHTML = `<div class="group-card">${rows.map((r, i) => `
    ${i > 0 ? `<div class="sep-line"></div>` : ""}
    <div class="info-item clickable" data-i="${i}">
      <span class="row-ico ${r.cls}">${r.svg}</span>
      <div class="flex-1"><strong>${esc(r.t)}</strong><span class="sub-txt">${esc(r.s)}</span></div>
    </div>
  `).join("")}</div>`;
  wrap.querySelectorAll("[data-i]").forEach((el) => { el.onclick = rows[Number(el.dataset.i)].fn; });
}

document.getElementById("btn-open-settings").onclick = () => { renderSettings(); openScreen("view-settings", false); };
document.getElementById("btn-settings-back").onclick = () => openScreen("view-profile", true);

function creatorActionLabel() {
  return creatorKind === "channel" ? "Create Channel" : creatorKind === "call" ? "Start Call" : "Create Group";
}

function ensureCreatorSubmitBar() {
  ensureUiStyles();
  const view = document.getElementById("view-creator");
  if (!view) return null;
  let bar = document.getElementById("vc-creator-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "vc-creator-bar";
    bar.className = "vc-creator-bar";
    bar.innerHTML = `<button type="button" id="vc-creator-submit" class="vc-creator-submit">Create Group</button>`;
    view.appendChild(bar);
    bar.querySelector("#vc-creator-submit").onclick = () => submitCreator();
  }
  bar.querySelector("#vc-creator-submit").textContent = creatorActionLabel();
  const topBtn = document.getElementById("btn-creator-next");
  if (topBtn) {
    topBtn.textContent = creatorActionLabel();
    topBtn.style.display = "inline-flex";
    topBtn.style.visibility = "visible";
    topBtn.style.opacity = "1";
  }
  return bar;
}

async function submitCreator() {
  if (!fbUser) return;
  const name = document.getElementById("creator-name").value.trim() || (creatorKind === "channel" ? "New Channel" : creatorKind === "call" ? "Call Room" : "New Group");
  const isPub = Boolean(document.getElementById("creator-public-switch")?.checked);
  const f = document.getElementById("creator-file")?.files?.[0];
  let av = "";
  if (f) {
    toast("Uploading photo...");
    try { av = (await uploadFile(f, "image")) || ""; } catch { av = ""; }
  }
  if (creatorKind === "call") {
    const rid = (isPub ? "pub_" : "prv_") + Date.now();
    startCall(rid, name, "video", false, "global");
    return;
  }
  const members = Array.from(new Set([fbUser.uid, ...creatorPickedUids]));
  socket.emit("group_create", {
    name,
    avatar_url: av,
    kind: creatorKind,
    privacy: isPub ? "public" : "private",
    admin_uid: fbUser.uid,
    members
  });
  toast(creatorKind === "channel" ? "Channel created" : "Group created");
  openScreen("view-chats", true);
}

document.getElementById("btn-open-creator").onclick = () => {
  creatorKind = "group"; creatorPickedUids.clear();
  document.querySelectorAll("#creator-type-seg .seg-btn").forEach((x) => x.classList.toggle("active", x.dataset.val === "group"));
  document.getElementById("creator-name").value = "";
  const box = document.getElementById("creator-members-box");
  box.innerHTML = "";
  store.users.filter((u) => u.uid !== fbUser?.uid).forEach((u, idx) => {
    if (idx > 0) box.insertAdjacentHTML("beforeend", `<div class="sep-line"></div>`);
    const row = document.createElement("div"); row.className = "switch-row";
    row.innerHTML = `<span>${esc(u.display_name || u.username || "Member")}</span><label class="switch"><input type="checkbox" data-u="${esc(u.uid)}" /><span class="slider"></span></label>`;
    row.querySelector("input").onchange = (ev) => { if (ev.target.checked) creatorPickedUids.add(u.uid); else creatorPickedUids.delete(u.uid); };
    box.appendChild(row);
  });
  ensureCreatorSubmitBar();
  openScreen("view-creator", false);
};
document.getElementById("btn-creator-back").onclick = () => openScreen("view-" + currentTab, true);
document.getElementById("creator-photo-circle").onclick = () => document.getElementById("creator-file").click();
document.querySelectorAll("#creator-type-seg .seg-btn").forEach((b) => {
  b.onclick = () => {
    creatorKind = b.dataset.val;
    document.querySelectorAll("#creator-type-seg .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
    ensureCreatorSubmitBar();
  };
});
document.getElementById("btn-creator-next").onclick = () => submitCreator();

function openQrSheet() {
  if (!me) return;
  const payload = `${location.origin}${location.pathname}?u=${encodeURIComponent(me.username)}&id=${me.perm_id}`;
  document.getElementById("qr-handle").textContent = "@" + me.username;
  const canvas = document.getElementById("qr-canvas");
  if (window.QRCode) {
    window.QRCode.toCanvas(canvas, payload, { width: 220, margin: 1, color: { dark: "#0f172a", light: "#ffffff" } });
  }
  document.getElementById("btn-qr-share").onclick = async () => { try { await navigator.clipboard.writeText(payload); toast("Copied"); } catch {} };
  document.getElementById("btn-qr-save").onclick = () => { const a = document.createElement("a"); a.href = canvas.toDataURL("image/png"); a.download = "velochat_qr.png"; a.click(); };
  document.getElementById("qr-backdrop").classList.remove("hidden");
}
document.getElementById("btn-open-qr").onclick = openQrSheet;
document.getElementById("btn-qr-close").onclick = () => {
  if (qrStream) { qrStream.getTracks().forEach((t) => t.stop()); qrStream = null; }
  clearInterval(qrScanLoop);
  document.getElementById("qr-cam-wrap").classList.add("hidden");
  document.getElementById("qr-backdrop").classList.add("hidden");
};
document.getElementById("btn-qr-scan").onclick = async () => {
  const wrap = document.getElementById("qr-cam-wrap");
  if (!wrap.classList.contains("hidden")) { wrap.classList.add("hidden"); if (qrStream) { qrStream.getTracks().forEach((t) => t.stop()); qrStream = null; } clearInterval(qrScanLoop); return; }
  try {
    qrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const v = document.getElementById("qr-video"); v.srcObject = qrStream; wrap.classList.remove("hidden");
    if ("BarcodeDetector" in window) {
      const det = new window.BarcodeDetector({ formats: ["qr_code"] });
      qrScanLoop = setInterval(async () => {
        try { const codes = await det.detect(v); if (codes.length) { document.getElementById("qr-scan-out").textContent = codes[0].rawValue; toast("Scanned"); } } catch {}
      }, 600);
    }
  } catch (e) { toast(e.message); }
};

function renderContacts(force = false) {
  const q = document.getElementById("contact-search").value.trim().toLowerCase();
  const list = store.users.filter((u) => u.uid !== fbUser?.uid && (!q || (u.display_name || "").toLowerCase().includes(q) || (u.username || "").toLowerCase().includes(q) || String(u.perm_id || "").includes(q)));
  const sigKey = q + "|" + list.map((u) => `${u.uid}:${u.display_name || ""}:${u.is_online ? 1 : 0}:${u.avatar_url || ""}`).join("~");
  if (!force && sigKey === _lastContactsKey) return;
  _lastContactsKey = sigKey;

  const wrap = document.getElementById("contacts-list");
  const prevScroll = wrap.scrollTop;
  const frag = document.createDocumentFragment();
  list.forEach((u) => {
    const nm = u.display_name || u.name || u.username || "Member";
    const row = document.createElement("div"); row.className = "chat-row";
    row.innerHTML = `<div class="avatar">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}<span class="sdot ${u.is_online ? "on" : ""}"></span></div><div class="flex-1 min-w-0"><strong>${esc(nm)}</strong><span class="sub-txt">${u.is_online ? "online" : fmtLastSeen(u.last_seen)}</span></div>`;
    row.onclick = () => openChatRoom({ id: pairKey(fbUser.uid, u.uid), title: nm, sub: u.is_online ? "online" : fmtLastSeen(u.last_seen), avatarUrl: u.avatar_url || "", peer: u });
    frag.appendChild(row);
  });
  wrap.innerHTML = "";
  wrap.appendChild(frag);
  wrap.scrollTop = prevScroll;
}
document.getElementById("contact-search").oninput = () => renderContacts(true);
document.getElementById("btn-invite-share").onclick = async () => { try { await navigator.clipboard.writeText(location.origin); toast("Copied"); } catch {} };

function renderUpdates(force = false) {
  const sigKey = (store.statuses || []).map((s) => `${s.id || ""}:${s.caption || ""}:${s.media_url || ""}`).join("~");
  if (!force && sigKey === _lastUpdatesKey) return;
  _lastUpdatesKey = sigKey;
  const wrap = document.getElementById("updates-list");
  const prevScroll = wrap.scrollTop;
  const frag = document.createDocumentFragment();
  store.statuses.forEach((s) => {
    const c = document.createElement("div"); c.className = "group-card";
    c.innerHTML = `<strong>${esc(s.user_name)}</strong>${s.media_url ? `<img class="m-img" src="${esc(s.media_url)}" alt="">` : ""}${s.caption ? `<div>${esc(s.caption)}</div>` : ""}`;
    frag.appendChild(c);
  });
  wrap.innerHTML = "";
  wrap.appendChild(frag);
  wrap.scrollTop = prevScroll;
}
document.getElementById("btn-add-status").onclick = () => {
  openSheet("Status", (box, close) => {
    box.innerHTML = `<input id="s_in" type="text" placeholder="Name" /><button id="s_go" type="button" class="btn btn-primary full">Post</button>`;
    box.querySelector("#s_go").onclick = () => { const v = box.querySelector("#s_in").value.trim(); if (v) socket.emit("status_post", { user_uid: fbUser.uid, user_name: me?.display_name || "Guest", kind: "text", caption: v }); close(); };
  });
};

function renderCalls(force = false) {
  const sigKey = (store.callHistory || []).map((c) => `${c.room_id || ""}:${c.status || ""}:${c.created_at || ""}`).join("~");
  if (!force && sigKey === _lastCallsKey) return;
  _lastCallsKey = sigKey;
  const wrap = document.getElementById("calls-list");
  const prevScroll = wrap.scrollTop;
  const frag = document.createDocumentFragment();
  store.callHistory.forEach((c) => {
    const r = document.createElement("div"); r.className = "chat-row";
    r.innerHTML = `<div class="avatar">C</div><div class="flex-1"><strong>${esc(c.title)}</strong><span class="sub-txt">${esc(c.visibility)} • ${fmtTime(c.created_at)}</span></div><button type="button" class="btn btn-primary xs">Join</button>`;
    r.querySelector("button").onclick = () => startCall(c.room_id, c.title, c.call_type, true);
    frag.appendChild(r);
  });
  wrap.innerHTML = "";
  wrap.appendChild(frag);
  wrap.scrollTop = prevScroll;
}
document.getElementById("btn-call-quick-start").onclick = () => document.getElementById("btn-open-creator").click();
document.getElementById("btn-call-quick-link").onclick = async () => { try { await navigator.clipboard.writeText(location.origin); toast("Copied"); } catch {} };
document.getElementById("btn-room-call").onclick = () => startCall(currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId, document.getElementById("room-title").textContent, "audio", false, currentChatId);

async function startCall(roomId, title, type = "video", isJoining = false, notifyChatId = null) {
  ensureNotifPermission(true);
  activeCallId = roomId;
  document.getElementById("call-title").textContent = title;
  document.getElementById("call-state-txt").textContent = isJoining ? "Connecting..." : "Calling / Ringing...";
  document.getElementById("call-screen").classList.remove("hidden");

  if (!isJoining) {
    startRingTone("out");
    const callerName = me?.display_name || fbUser?.displayName || "Member";
    socket.emit("call_log_add", {
      room_id: roomId,
      title,
      call_type: type,
      visibility: roomId.startsWith("pub_") ? "public" : "private",
      host_uid: fbUser.uid,
      host_name: callerName,
      status: "live"
    });
    const targetChat = notifyChatId || currentChatId;
    if (targetChat && fbUser) {
      socket.emit("chat_send", {
        chat_id: targetChat,
        sender_uid: fbUser.uid,
        sender_name: callerName,
        text: `${CALL_SIG_PREFIX}${roomId}|${type}|${callerName}`
      });
    }
  }

  try {
    callStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === "video" ? { facingMode: callFacing } : false });
    document.getElementById("call-local-vid").srcObject = callStream;
  } catch (e) { toast(e.message); }

  try {
    const res = await fetch(`${RENDER_SERVER_URL}/api/livekit-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: fbUser.uid, name: me?.display_name || "Guest", room_id: roomId })
    });
    if (res.ok && window.LivekitClient) {
      const data = await res.json();
      lkRoom = new LivekitClient.Room();
      lkRoom.on(LivekitClient.RoomEvent.TrackSubscribed, (track) => {
        stopRingTone();
        document.getElementById("call-state-txt").textContent = "Connected";
        const el = track.attach();
        if (track.kind === "audio") { document.body.appendChild(el); el.play().catch(() => document.getElementById("btn-start-audio-unlock").classList.remove("hidden")); }
        else { const t = document.createElement("div"); t.className = "call-card-tile"; t.appendChild(el); document.getElementById("call-grid").appendChild(t); }
      });
      await lkRoom.connect(data.url, data.token);
      if (callStream) for (const tr of callStream.getTracks()) await lkRoom.localParticipant.publishTrack(tr);
      document.getElementById("call-state-txt").textContent = isJoining ? "Connected" : "Ringing...";
      return;
    }
  } catch {}

  socket.emit("join_call_room", { room_id: roomId, uid: fbUser.uid, name: me?.display_name || "Guest", call_type: type, title, visibility: roomId.startsWith("pub_") ? "public" : "private" });
}

document.getElementById("btn-start-audio-unlock").onclick = () => {
  document.querySelectorAll("audio,video").forEach((el) => el.play().catch(() => {}));
  document.getElementById("btn-start-audio-unlock").classList.add("hidden");
};
socket.on("call_room_full", (m) => { toast(m); endCallScreen(); });
socket.on("existing_call_peers", async ({ peers }) => {
  if (peers && peers.length > 0) {
    stopRingTone();
    document.getElementById("call-state-txt").textContent = `${peers.length + 1} connected`;
  } else {
    document.getElementById("call-state-txt").textContent = "Ringing...";
  }
  for (const p of peers) {
    const pc = ensurePc(p.socketId, p.name);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_signal", { to: p.socketId, signal: { sdp: pc.localDescription } });
  }
});
socket.on("peer_joined_call", ({ socketId, name }) => {
  stopRingTone();
  document.getElementById("call-state-txt").textContent = `${callPcs.size + 2} connected`;
  ensurePc(socketId, name);
});
socket.on("webrtc_signal", async ({ from, signal }) => {
  const pc = ensurePc(from, "Peer");
  if (signal.sdp) { await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp)); if (signal.sdp.type === "offer") { const ans = await pc.createAnswer(); await pc.setLocalDescription(ans); socket.emit("webrtc_signal", { to: from, signal: { sdp: pc.localDescription } }); } }
  else if (signal.candidate) await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
});
socket.on("peer_left_call", ({ socketId }) => {
  callPcs.get(socketId)?.close();
  callPcs.delete(socketId);
  document.getElementById("ct_" + socketId)?.remove();
  if (activeCallId && callPcs.size === 0) document.getElementById("call-state-txt").textContent = "Waiting for peer...";
});

function ensurePc(sid, name) {
  if (callPcs.has(sid)) return callPcs.get(sid);
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  callPcs.set(sid, pc);
  if (callStream) callStream.getTracks().forEach((tr) => pc.addTrack(tr, callStream));
  pc.onicecandidate = (e) => { if (e.candidate) socket.emit("webrtc_signal", { to: sid, signal: { candidate: e.candidate } }); };
  pc.ontrack = (e) => {
    stopRingTone();
    let tile = document.getElementById("ct_" + sid);
    if (!tile) { tile = document.createElement("div"); tile.className = "call-card-tile"; tile.id = "ct_" + sid; tile.innerHTML = `<video autoplay playsinline></video><span class="tile-chip">${esc(name)}</span>`; document.getElementById("call-grid").appendChild(tile); }
    const v = tile.querySelector("video"); v.srcObject = e.streams[0]; v.play().catch(() => document.getElementById("btn-start-audio-unlock").classList.remove("hidden"));
  };
  return pc;
}

document.getElementById("btn-c-mute").onclick = () => { const t = callStream?.getAudioTracks()[0]; if (t) t.enabled = !t.enabled; };
document.getElementById("btn-c-cam").onclick = () => { const t = callStream?.getVideoTracks()[0]; if (t) t.enabled = !t.enabled; };
document.getElementById("btn-c-hand").onclick = () => { callHand = !callHand; socket.emit("call_raise_hand", { room_id: activeCallId }); toast(callHand ? "Hand raised" : "Hand lowered"); };
document.getElementById("btn-c-chat").onclick = () => {
  openSheet("Chat", (box) => {
    box.innerHTML = `<div class="row"><input id="cc_in" type="text" placeholder="Message" /><button id="cc_go" type="button" class="btn btn-primary xs">Send</button></div>`;
    box.querySelector("#cc_go").onclick = () => { const v = box.querySelector("#cc_in").value.trim(); if (v && activeCallId) socket.emit("call_chat_msg", { room_id: activeCallId, sender: me?.display_name || "Guest", text: v }); box.querySelector("#cc_in").value = ""; };
  });
};

function endCallScreen() {
  stopRingTone();
  if (activeCallId) socket.emit("leave_call_room", { room_id: activeCallId });
  if (lkRoom) { try { lkRoom.disconnect(); } catch {} lkRoom = null; }
  callPcs.forEach((p) => p.close()); callPcs.clear();
  if (callStream) { callStream.getTracks().forEach((t) => t.stop()); callStream = null; }
  document.querySelectorAll(".call-card-tile[id^='ct_']").forEach((x) => x.remove());
  document.getElementById("call-screen").classList.add("hidden");
  activeCallId = null;
}
document.getElementById("btn-c-end").onclick = endCallScreen;

function openPeerSheet(u) {
  openSheet(u.display_name || u.username, (box, close) => {
    const rows = [];
    if (u.bio) rows.push(`<div class="selectable">${esc(u.bio)}</div>`);
    if (u.username) rows.push(`<div class="selectable">@${esc(u.username)}</div>`);
    if (u.perm_id) rows.push(`<div class="selectable">${esc(u.perm_id)}</div>`);
    box.innerHTML = `<div class="group-card">${rows.join(`<div class="sep-line"></div>`)}</div><button id="ps_call_btn" type="button" class="btn btn-primary full">Call</button>`;
    box.querySelector("#ps_call_btn").onclick = () => { close(); startCall("prv_" + pairKey(fbUser.uid, u.uid), u.display_name || u.username, "video", false, pairKey(fbUser.uid, u.uid)); };
  });
}

function fmtTime(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; }
function fmtLastSeen(iso) { return iso ? "last seen " + fmtTime(iso) : "offline"; }
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
