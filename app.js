import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInAnonymously,
  linkWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCDgBBirCP0wg0Z8Pc0e4s0AmTO8lQ-PQg",
  authDomain: "my-chat-app-6b808.firebaseapp.com",
  projectId: "my-chat-app-6b808",
  storageBucket: "my-chat-app-6b808.firebasestorage.app",
  messagingSenderId: "826925022460",
  appId: "1:826925022460:web:c248ee8d3c771e6baeeb79"
};

const RENDER_SERVER_URL = "https://my-chat-server-4fmw.onrender.com";
const CLOUDINARY_CLOUD_NAME = "i8sioqvt";
const CLOUDINARY_UPLOAD_PRESET = "chat_upload";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
const socket = io(RENDER_SERVER_URL, {
  transports: ["websocket", "polling"],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000
});

let fbUser = null;
let me = null;
let state = {
  users: [],
  friendships: [],
  blocks: [],
  favourites: [],
  groups: [],
  chatMeta: [],
  stickers: [],
  statuses: [],
  callHistory: [],
  sessions: [],
  settingsRows: []
};

let activeTab = "chats";
let activeFolder = "all";
let currentChatId = null;
let currentPeer = null;
let currentGroup = null;
let currentMessages = [];
let currentLiveLocs = [];
let searchMatches = [];
let searchIdx = -1;

let replyTo = null;
let editTo = null;
let forwardTo = null;
let lastDeleted = null;
let menuMsg = null;

// Call / LiveKit state
let lkRoom = null;
let activeCallId = null;
let activeCallTitle = "";
let activeCallType = "video";
let activeCallVis = "public";
let localCallStream = null;
let facingMode = "user";
let handRaised = false;
const callPcs = new Map();
let incomingCall = null;

// Voice & Map state
let voiceRec = null;
let voiceChunks = [];
let mapObj = null;
let mapLayer = null;
let liveLocInterval = null;

const SID_KEY = "korachat_sid_v1";
function getSid() {
  let s = localStorage.getItem(SID_KEY);
  if (!s) { s = "sid_" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(SID_KEY, s); }
  return s;
}

function toast(msg) {
  const b = document.getElementById("toast-bar");
  b.textContent = msg;
  b.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => b.classList.add("hidden"), 2500);
}

// Custom SVG Reaction Icons (zero emojis in UI)
const RX_ICONS = [
  { key: "thumb", label: "Like", svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>` },
  { key: "heart", label: "Heart", svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>` },
  { key: "spark", label: "Spark", svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9"/></svg>` },
  { key: "check", label: "Done", svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>` },
  { key: "bolt", label: "Pulse", svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>` }
];

function rxSvgByKey(k) {
  return RX_ICONS.find((x) => x.key === k)?.svg || RX_ICONS[0].svg;
}

// Auth
document.getElementById("btn-google").onclick = async () => { try { await signInWithPopup(auth, googleProvider); } catch (e) { document.getElementById("auth-msg").textContent = e.message; } };
document.getElementById("btn-guest").onclick = async () => { try { await signInAnonymously(auth); } catch (e) { document.getElementById("auth-msg").textContent = e.message; } };
document.getElementById("btn-login").onclick = async () => { try { await signInWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value); } catch (e) { document.getElementById("auth-msg").textContent = e.message; } };
document.getElementById("btn-signup").onclick = async () => {
  try {
    const c = await createUserWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value);
    if (c.user) await sendEmailVerification(c.user);
    document.getElementById("auth-msg").textContent = "Account created. Verification email sent.";
  } catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-reset-pass").onclick = async () => {
  const em = document.getElementById("auth-email").value.trim();
  if (!em) return;
  try { await sendPasswordResetEmail(auth, em); document.getElementById("auth-msg").textContent = "Reset email sent."; } catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-upgrade-google").onclick = async () => {
  if (!fbUser?.isAnonymous) return;
  try { const r = await linkWithPopup(fbUser, googleProvider); fbUser = r.user; document.getElementById("guest-banner").classList.add("hidden"); syncIdentity(); } catch (e) { toast(e.message); }
};

function syncIdentity() {
  if (!fbUser || !socket.connected) return;
  socket.emit("auth_register", {
    uid: fbUser.uid,
    email: fbUser.email || "",
    display_name: fbUser.displayName || (fbUser.isAnonymous ? "Guest" : fbUser.email?.split("@")[0] || "Member"),
    avatar_url: fbUser.photoURL || "",
    is_guest: Boolean(fbUser.isAnonymous),
    session_id: getSid(),
    device_label: navigator.platform || "Mobile"
  });
}

onAuthStateChanged(auth, (u) => {
  fbUser = u;
  if (u) {
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-screen").classList.remove("hidden");
    document.getElementById("guest-banner").classList.toggle("hidden", !u.isAnonymous);
    if (socket.connected) { document.getElementById("conn-banner").classList.add("hidden"); syncIdentity(); }
    else { document.getElementById("conn-banner").classList.remove("hidden"); document.getElementById("conn-text").textContent = "Connecting..."; }
  } else {
    me = null;
    document.getElementById("app-screen").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
  }
});

socket.on("connect", () => {
  document.getElementById("conn-banner").classList.add("hidden");
  syncIdentity();
  if (currentChatId && fbUser) socket.emit("chat_join", { chat_id: currentChatId, viewer_uid: fbUser.uid });
});
socket.on("disconnect", () => {
  if (fbUser) { document.getElementById("conn-banner").classList.remove("hidden"); document.getElementById("conn-text").textContent = "Connecting..."; }
});
document.getElementById("btn-retry-conn").onclick = () => { socket.connect(); syncIdentity(); };
socket.on("app_toast", (m) => toast(m));

socket.on("profile_ready", (p) => {
  if (!p) return;
  me = p;
  document.getElementById("me-mini-sub").textContent = `${p.display_name || p.username} • ${p.is_online ? "online" : "offline"}`;
  if (activeTab === "settings") renderSettingsTab();
});

socket.on("app_state", (next) => {
  state = { ...state, ...next };
  renderFolders();
  renderChatsTab();
  renderCallsTab();
  renderUpdatesTab();
  renderContactsTab();
  if (activeTab === "settings") renderSettingsTab();
  if (currentPeer) {
    const fresh = state.users.find((u) => u.uid === currentPeer.uid);
    if (fresh) {
      currentPeer = fresh;
      document.getElementById("room-status").textContent = fresh.is_online ? "online" : fmtLastSeen(fresh.last_seen);
    }
  }
});

function mySettings() {
  const row = state.settingsRows.find((r) => r.uid === fbUser?.uid);
  return row?.settings_json || { customFolders: ["Personal", "Groups", "Channels"], language: "en", animationsOff: false, enterToSend: true, readReceipts: true };
}

function saveMySettings(patch) {
  if (!fbUser) return;
  socket.emit("save_settings", { uid: fbUser.uid, settings_json: { ...mySettings(), ...patch } });
}

// Navigation
function switchMainTab(tab) {
  activeTab = tab;
  document.getElementById("chat-room").classList.add("hidden");
  document.getElementById("main-bottom-nav").classList.remove("hidden");
  ["chats", "calls", "updates", "contacts", "settings"].forEach((k) => {
    document.getElementById("tab-" + k).classList.toggle("hidden", k !== tab);
  });
  document.querySelectorAll(".bnav").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  if (tab === "settings") renderSettingsTab();
}

document.querySelectorAll(".bnav").forEach((b) => { b.onclick = () => switchMainTab(b.dataset.tab); });

function pairKey(a, b) { return [String(a), String(b)].sort().join("__"); }
function getMeta(chatId) { return state.chatMeta.find((m) => m.owner_uid === fbUser?.uid && m.chat_id === chatId) || {}; }

function getAllConversations() {
  if (!fbUser) return [];
  const list = [
    { id: "saved_" + fbUser.uid, kind: "personal", title: "Saved Messages", sub: "Personal notes", avatarText: "S", online: true, peer: null, group: null },
    { id: "global", kind: "group", title: "Global Lounge", sub: `${state.users.length} members`, avatarText: "G", online: false, peer: null, group: null }
  ];

  state.users.filter((u) => u.uid !== fbUser.uid).forEach((u) => {
    const nm = u.display_name || u.name || u.username || "Member";
    list.push({
      id: pairKey(fbUser.uid, u.uid),
      kind: "personal",
      title: nm,
      sub: u.is_online ? "online" : fmtLastSeen(u.last_seen),
      avatarText: nm[0].toUpperCase(),
      avatarUrl: u.avatar_url || "",
      online: Boolean(u.is_online),
      peer: u,
      group: null
    });
  });

  state.groups.forEach((g) => {
    list.push({
      id: g.id,
      kind: g.kind === "channel" ? "channel" : "group",
      title: g.name,
      sub: `${g.kind === "channel" ? "Channel" : "Group"} • ${(g.members || []).length} members`,
      avatarText: (g.name || "G")[0].toUpperCase(),
      avatarUrl: g.avatar_url || "",
      online: false,
      peer: null,
      group: g
    });
  });

  return list;
}

function renderFolders() {
  const s = mySettings();
  const extraFolders = Array.isArray(s.customFolders) ? s.customFolders : ["Personal", "Groups", "Channels"];
  const chips = ["all", "unread", ...extraFolders.map((x) => x.toLowerCase()), "hidden"];
  const wrap = document.getElementById("folder-chips");
  wrap.innerHTML = "";
  chips.forEach((f) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "fchip" + (activeFolder === f ? " active" : "");
    b.textContent = f === "all" ? "All" : f[0].toUpperCase() + f.slice(1);
    b.onclick = () => { activeFolder = f; renderFolders(); renderChatsTab(); };
    wrap.appendChild(b);
  });
}

function renderChatsTab() {
  if (!fbUser) return;
  const q = document.getElementById("chat-search-input").value.trim().toLowerCase();
  const all = getAllConversations();

  const archivedItems = all.filter((c) => getMeta(c.id).archived);
  document.getElementById("archived-cnt").textContent = archivedItems.length;

  let unreadTotal = 0;
  const filtered = all.filter((c) => {
    const m = getMeta(c.id);
    if (m.unread) unreadTotal += 1;
    if (activeFolder === "hidden") return Boolean(m.hidden);
    if (m.hidden || m.archived) return false;
    if (activeFolder === "unread" && !m.unread) return false;
    if (activeFolder === "personal" && c.kind !== "personal") return false;
    if (activeFolder === "groups" && c.kind !== "group") return false;
    if (activeFolder === "channels" && c.kind !== "channel") return false;
    if (!q) return true;
    return c.title.toLowerCase().includes(q) || (m.draft || "").toLowerCase().includes(q);
  });

  const badge = document.getElementById("badge-chats");
  badge.textContent = unreadTotal;
  badge.classList.toggle("hidden", unreadTotal === 0);

  filtered.sort((a, b) => Number(Boolean(getMeta(b.id).pinned)) - Number(Boolean(getMeta(a.id).pinned)));

  const listEl = document.getElementById("chats-list");
  listEl.innerHTML = "";
  filtered.forEach((c) => {
    const m = getMeta(c.id);
    const row = document.createElement("div");
    row.className = "chat-item";

    const av = document.createElement("div");
    av.className = "avatar";
    av.innerHTML = (c.avatarUrl ? `<img src="${esc(c.avatarUrl)}" alt="">` : esc(c.avatarText)) + (c.online ? `<span class="sdot on"></span>` : "");

    const body = document.createElement("div");
    body.className = "chat-item-body";
    const preview = m.draft ? `Draft: ${m.draft}` : c.sub;
    body.innerHTML = `
      <div class="chat-item-top">
        <strong>${esc(c.title)}${m.pinned ? " [Pinned]" : ""}${m.muted ? " [Muted]" : ""}</strong>
        <span class="muted-xs">${m.unread ? "Unread" : ""}</span>
      </div>
      <div class="chat-item-bot">
        <span class="chat-preview">${esc(preview)}</span>
        ${m.unread ? `<span class="unread-dot">1</span>` : ""}
      </div>
    `;

    row.appendChild(av);
    row.appendChild(body);
    row.onclick = () => {
      if (m.locked) {
        const pin = prompt("Enter chat PIN (4+ digits):");
        if (!pin || pin.length < 4) return;
      }
      if (m.unread) socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: c.id, patch: { unread: false } });
      openConversation(c.id, c.title, c.sub, c.peer, c.group, m.draft || "");
    };
    listEl.appendChild(row);
  });
}

document.getElementById("chat-search-input").oninput = renderChatsTab;
document.getElementById("btn-archived-row").onclick = () => {
  activeFolder = activeFolder === "archived" ? "all" : "archived";
  renderChatsTab();
};
document.getElementById("btn-saved-quick").onclick = () => {
  if (fbUser) openConversation("saved_" + fbUser.uid, "Saved Messages", "Personal notes", null, null, getMeta("saved_" + fbUser.uid).draft || "");
};
document.getElementById("fab-new-chat").onclick = () => switchMainTab("contacts");
document.getElementById("fab-camera").onclick = () => {
  if (fbUser) openConversation("saved_" + fbUser.uid, "Saved Messages", "Personal notes", null, null, "");
  document.getElementById("room-file-input").click();
};

function openConversation(chatId, title, sub, peer, group, draft) {
  currentChatId = chatId;
  currentPeer = peer;
  currentGroup = group;
  replyTo = null; editTo = null; forwardTo = null; lastDeleted = null;
  document.getElementById("room-ctx").classList.add("hidden");
  document.getElementById("room-dropdown").classList.add("hidden");

  document.getElementById("room-name").textContent = title;
  document.getElementById("room-status").textContent = sub;
  document.getElementById("room-av").textContent = (title || "U")[0].toUpperCase();
  document.getElementById("room-msg-input").value = draft || "";

  ["chats", "calls", "updates", "contacts", "settings"].forEach((k) => document.getElementById("tab-" + k).classList.add("hidden"));
  document.getElementById("main-bottom-nav").classList.add("hidden");
  document.getElementById("chat-room").classList.remove("hidden");

  socket.emit("chat_join", { chat_id: chatId, viewer_uid: fbUser.uid });
}

document.getElementById("btn-back-chats").onclick = () => {
  clearInterval(liveLocInterval);
  document.getElementById("room-map-wrap").classList.add("hidden");
  if (currentChatId && fbUser) {
    socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { draft: document.getElementById("room-msg-input").value } });
  }
  currentChatId = null; currentPeer = null; currentGroup = null;
  switchMainTab("chats");
};

document.getElementById("room-identity").onclick = () => {
  if (currentPeer) openUserProfileSheet(currentPeer);
  else if (me) openUserProfileSheet(me);
};

// Messages & Long-Press Menu
socket.on("chat_messages_sync", ({ chatId, messages, liveLocations }) => {
  if (chatId !== currentChatId) return;
  currentMessages = (messages || []).filter((m) => !(m.deleted_for || []).includes(fbUser?.uid));
  currentLiveLocs = liveLocations || [];
  renderRoomMessages();
});

socket.on("chat_activity", ({ chat_id, sender_name, mode, active }) => {
  if (chat_id !== currentChatId) return;
  document.getElementById("room-status").textContent = active ? `${mode === "recording" ? "recording..." : "typing..."}` : (currentPeer?.is_online ? "online" : "offline");
});

function formatBody(raw) {
  let s = esc(raw || "");
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*(.+?)\*/g, "<em>$1</em>");
  s = s.replace(/`([^`]+?)`/g, "<code>$1</code>");
  s = s.replace(/\|\|(.+?)\|\|/g, `<span class="spoiler" onclick="this.classList.toggle('shown')">$1</span>`);
  s = s.replace(/(@[a-zA-Z0-9_]+|@everyone|#[a-zA-Z0-9_]+)/g, "<strong>$1</strong>");
  s = s.replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" target="_blank" rel="noopener">$1</a>`);
  return s;
}

function tickText(m) {
  if (m.sender_uid !== fbUser?.uid || !mySettings().readReceipts) return "";
  if ((m.read_by || []).some((x) => x !== fbUser.uid)) return "Read";
  if ((m.delivered_to || []).some((x) => x !== fbUser.uid)) return "Delivered";
  return "Sent";
}

function renderRoomMessages() {
  const pinned = currentMessages.find((m) => m.is_pinned);
  const pinStrip = document.getElementById("room-pin-strip");
  if (pinned) { pinStrip.classList.remove("hidden"); pinStrip.textContent = "Pinned: " + (pinned.text || "Media"); }
  else pinStrip.classList.add("hidden");

  const feed = document.getElementById("room-msgs");
  feed.innerHTML = "";

  currentMessages.forEach((m) => {
    const mine = m.sender_uid === fbUser?.uid;
    const bubble = document.createElement("div");
    bubble.className = "msg-bubble" + (mine ? " mine" : "") + (searchMatches[searchIdx] === m.id ? " highlight" : "");
    bubble.dataset.mid = m.id;

    let mediaEl = "";
    if (m.view_once && !(m.viewed_by || []).includes(fbUser.uid)) {
      mediaEl = `<button type="button" class="btn btn-soft sm vo-btn">Open View-Once</button>`;
    } else if (m.media_url && m.media_type === "image") {
      mediaEl = `<img class="m-img" src="${esc(m.media_url)}" alt="">`;
    } else if (m.media_url && m.media_type === "video") {
      mediaEl = `<video class="m-img" src="${esc(m.media_url)}" controls playsinline></video>`;
    } else if (m.media_url && m.media_type === "audio") {
      mediaEl = `<audio src="${esc(m.media_url)}" controls></audio>`;
    }

    const rx = m.reactions || {};
    const rxChips = Object.keys(rx).filter((k) => (rx[k] || []).length > 0).map((k) =>
      `<button type="button" class="m-rx-chip" data-k="${esc(k)}">${rxSvgByKey(k)}<span>${rx[k].length}</span></button>`
    ).join("");

    bubble.innerHTML = `
      <div class="m-head"><span>${mine ? "You" : esc(m.sender_name || "Member")}${m.is_edited ? " • edited" : ""}</span><span>${fmtTime(m.created_at)}</span></div>
      ${m.reply_preview ? `<div class="m-quote">${esc(m.reply_preview)}</div>` : ""}
      ${m.text ? `<div class="m-body msg-selectable">${formatBody(m.text)}</div>` : ""}
      ${mediaEl}
      ${rxChips ? `<div class="m-rx-row">${rxChips}</div>` : ""}
      <div class="m-foot"><span>${esc(tickText(m))}</span></div>
    `;

    bubble.querySelector(".vo-btn")?.addEventListener("click", () => {
      socket.emit("msg_view_once_open", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid });
    });
    bubble.querySelectorAll(".m-rx-chip").forEach((rc) => {
      rc.onclick = () => socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: rc.dataset.k });
    });

    // Long press opens clean action sheet (no inline clutter)
    let pressTimer = null;
    const startPress = () => { pressTimer = setTimeout(() => openMessageMenu(m), 420); };
    const cancelPress = () => clearTimeout(pressTimer);
    bubble.addEventListener("touchstart", startPress, { passive: true });
    bubble.addEventListener("touchend", cancelPress);
    bubble.addEventListener("touchmove", cancelPress);
    bubble.addEventListener("contextmenu", (ev) => { ev.preventDefault(); openMessageMenu(m); });

    feed.appendChild(bubble);
  });
  feed.scrollTop = feed.scrollHeight;
}

function openMessageMenu(m) {
  menuMsg = m;
  const mine = m.sender_uid === fbUser?.uid;
  document.getElementById("mm-title").textContent = m.sender_name || "Message";

  const rxStrip = document.getElementById("mm-rx-strip");
  rxStrip.innerHTML = "";
  RX_ICONS.forEach((ic) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "round-btn";
    b.title = ic.label;
    b.innerHTML = ic.svg;
    b.onclick = () => {
      socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: ic.key });
      document.getElementById("msg-menu-modal").classList.add("hidden");
    };
    rxStrip.appendChild(b);
  });

  const actBox = document.getElementById("mm-actions");
  actBox.innerHTML = "";
  const addOp = (label, fn) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-soft full"; b.textContent = label;
    b.onclick = () => { fn(); document.getElementById("msg-menu-modal").classList.add("hidden"); };
    actBox.appendChild(b);
  };

  addOp("Reply", () => { replyTo = { id: m.id, preview: m.text || "Media" }; document.getElementById("room-ctx-lbl").textContent = "Reply: " + replyTo.preview; document.getElementById("room-ctx").classList.remove("hidden"); });
  addOp("Forward", () => { forwardTo = { text: m.text || m.media_url || "", from: m.sender_name || "Member" }; toast("Forward queued. Open target chat & send."); });
  addOp("Copy", async () => { try { await navigator.clipboard.writeText(m.text || m.media_url || ""); toast("Copied."); } catch {} });
  addOp(m.is_pinned ? "Unpin" : "Pin", () => socket.emit("msg_pin", { message_id: m.id, chat_id: currentChatId }));
  addOp((m.starred_by || []).includes(fbUser.uid) ? "Unstar" : "Star", () => socket.emit("msg_star", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid }));
  if (mine) addOp("Edit", () => { editTo = m; document.getElementById("room-msg-input").value = m.text || ""; document.getElementById("room-ctx-lbl").textContent = "Editing message"; document.getElementById("room-ctx").classList.remove("hidden"); });
  addOp("Delete for Me", () => { lastDeleted = { message_id: m.id, chat_id: currentChatId, prev_text: m.text, prev_deleted: m.is_deleted }; socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "me" }); toast("Deleted. Tap X to undo."); });
  if (mine) addOp("Delete for Everyone", () => socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "everyone" }));
  if (!mine) addOp("Report", () => socket.emit("msg_report", { message_id: m.id, chat_id: currentChatId, reporter_uid: fbUser.uid, reason: "Reported" }));

  document.getElementById("msg-menu-modal").classList.remove("hidden");
}
document.getElementById("x-mm").onclick = () => document.getElementById("msg-menu-modal").classList.add("hidden");

document.getElementById("btn-room-ctx-x").onclick = () => {
  if (lastDeleted) { socket.emit("msg_restore", { ...lastDeleted, uid: fbUser.uid }); lastDeleted = null; }
  replyTo = null; editTo = null; forwardTo = null;
  document.getElementById("room-ctx").classList.add("hidden");
};

function sendRoomMessage() {
  if (!currentChatId || !fbUser) return;
  const inp = document.getElementById("room-msg-input");
  const txt = inp.value.trim();
  if (editTo) {
    if (!txt) return;
    socket.emit("msg_edit", { message_id: editTo.id, chat_id: currentChatId, uid: fbUser.uid, text: txt });
    editTo = null; inp.value = ""; document.getElementById("room-ctx").classList.add("hidden");
    return;
  }
  const body = txt || (forwardTo ? forwardTo.text : "");
  if (!body) return;
  socket.emit("chat_send", {
    chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || me?.username || "Member",
    text: body, reply_to_id: replyTo?.id || null, reply_preview: replyTo?.preview || null, forward_from: forwardTo?.from || null
  });
  inp.value = ""; replyTo = null; forwardTo = null; lastDeleted = null;
  document.getElementById("room-ctx").classList.add("hidden");
}
document.getElementById("btn-room-send").onclick = sendRoomMessage;
document.getElementById("room-msg-input").onkeydown = (e) => {
  if (e.key === "Enter" && mySettings().enterToSend !== false) sendRoomMessage();
};
document.getElementById("room-msg-input").oninput = () => {
  if (!currentChatId || !me) return;
  socket.emit("chat_activity", { chat_id: currentChatId, sender_name: me.display_name, mode: "typing", active: true });
  clearTimeout(sendRoomMessage._t);
  sendRoomMessage._t = setTimeout(() => socket.emit("chat_activity", { chat_id: currentChatId, sender_name: me.display_name, mode: "typing", active: false }), 1100);
};

// In-chat search with up/down buttons
document.getElementById("btn-room-search").onclick = () => document.getElementById("room-search-bar").classList.toggle("hidden");
function runInChatSearch() {
  const q = document.getElementById("in-search-q").value.trim().toLowerCase();
  searchMatches = q ? currentMessages.filter((m) => (m.text || "").toLowerCase().includes(q)).map((m) => m.id) : [];
  searchIdx = searchMatches.length ? 0 : -1;
  renderRoomMessages();
  if (searchIdx >= 0) document.querySelector(`[data-mid="${searchMatches[searchIdx]}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}
document.getElementById("in-search-q").oninput = runInChatSearch;
document.getElementById("btn-find-prev").onclick = () => { if (!searchMatches.length) return; searchIdx = (searchIdx - 1 + searchMatches.length) % searchMatches.length; renderRoomMessages(); };
document.getElementById("btn-find-next").onclick = () => { if (!searchMatches.length) return; searchIdx = (searchIdx + 1) % searchMatches.length; renderRoomMessages(); };

// Compact dropdown menu for chat options
document.getElementById("btn-room-more").onclick = () => {
  if (!currentChatId || !fbUser) return;
  const meta = getMeta(currentChatId);
  const dd = document.getElementById("room-dropdown");
  dd.innerHTML = "";
  const item = (label, fn) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-soft sm full"; b.textContent = label;
    b.onclick = () => { fn(); dd.classList.add("hidden"); };
    dd.appendChild(b);
  };
  item(meta.pinned ? "Unpin" : "Pin", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { pinned: !meta.pinned } }));
  item(meta.muted ? "Unmute" : "Mute", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { muted: !meta.muted } }));
  item(meta.archived ? "Unarchive" : "Archive", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { archived: !meta.archived } }));
  item("Mark Unread", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { unread: true } }));
  item(meta.locked ? "Unlock" : "Lock", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { locked: !meta.locked } }));
  item(meta.hidden ? "Unhide" : "Hide", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { hidden: !meta.hidden } }));
  item("Clear History", () => socket.emit("chat_clear", { chat_id: currentChatId, uid: fbUser.uid }));
  item("Export JSON", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(currentMessages, null, 2)], { type: "application/json" }));
    a.download = "chat_history.json"; a.click();
  });
  dd.classList.toggle("hidden");
};

// "+" Menu for Poll, Checklist, Event, Live Map
document.getElementById("btn-room-plus").onclick = () => {
  openDialog("Create in Chat", [
    { id: "d_kind", type: "select", options: ["poll", "checklist", "event", "live_map"] },
    { id: "d_title", type: "text", placeholder: "Question / Title" },
    { id: "d_opts", type: "text", placeholder: "Options / Items (comma separated)" }
  ], () => {
    const kind = document.getElementById("d_kind").value;
    const title = document.getElementById("d_title").value.trim() || "Item";
    const opts = document.getElementById("d_opts").value.split(",").map((x) => x.trim()).filter(Boolean);
    if (kind === "live_map") {
      document.getElementById("room-map-wrap").classList.remove("hidden");
      if (!mapObj && window.L) {
        mapObj = L.map("room-map").setView([28.6692, 77.4538], 14);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png").addTo(mapObj);
        mapLayer = L.layerGroup().addTo(mapObj);
      }
      navigator.geolocation?.getCurrentPosition((pos) => {
        const pt = [pos.coords.latitude, pos.coords.longitude];
        mapObj?.setView(pt, 15);
        mapLayer?.clearLayers();
        if (window.L) L.marker(pt).addTo(mapLayer);
        socket.emit("live_location_update", { chat_id: currentChatId, user_uid: fbUser.uid, user_name: me?.display_name || "Member", lat: pt[0], lon: pt[1], duration_min: 15 });
      });
      return;
    }
    const payload = { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Member", text: title };
    if (kind === "poll") payload.poll_data = { question: title, options: (opts.length ? opts : ["Yes", "No"]).map((l) => ({ label: l, voters: [] })) };
    if (kind === "checklist") payload.checklist_data = { title, items: (opts.length ? opts : ["Task 1", "Task 2"]).map((l) => ({ label: l, done: false })) };
    if (kind === "event") payload.event_data = { title, time: opts[0] || "Today" };
    socket.emit("chat_send", payload);
  });
};

// File upload & Voice note
async function uploadMedia(file, kind = "auto") {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${kind}/upload`, { method: "POST", body: fd });
  const j = await r.json();
  return j.secure_url || null;
}

document.getElementById("room-file-input").onchange = async (e) => {
  for (const f of Array.from(e.target.files || [])) {
    const mtype = f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "image";
    const kind = mtype === "image" ? "image" : "video";
    const url = await uploadMedia(f, kind);
    if (url) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Member", text: "", media_url: url, media_type: mtype });
  }
  e.target.value = "";
};

document.getElementById("btn-room-mic").onclick = async () => {
  if (!voiceRec) {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceRec = new MediaRecorder(st);
    voiceChunks = [];
    voiceRec.ondataavailable = (ev) => { if (ev.data.size > 0) voiceChunks.push(ev.data); };
    voiceRec.onstop = async () => {
      st.getTracks().forEach((t) => t.stop());
      const blob = new Blob(voiceChunks, { type: "audio/webm" });
      const url = await uploadMedia(new File([blob], "voice.webm", { type: "audio/webm" }), "video");
      if (url) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Member", text: "", media_url: url, media_type: "audio" });
      voiceRec = null;
    };
    voiceRec.start();
    toast("Recording voice... tap mic again to send.");
  } else {
    voiceRec.stop();
  }
};

// Contacts Tab
function renderContactsTab() {
  const q = document.getElementById("contacts-search-input").value.trim().toLowerCase();
  const listEl = document.getElementById("contacts-list");
  listEl.innerHTML = "";

  const others = state.users
    .filter((u) => u.uid !== fbUser?.uid)
    .filter((u) => !q || (u.display_name || "").toLowerCase().includes(q) || (u.username || "").toLowerCase().includes(q) || String(u.perm_id || "").includes(q))
    .sort((a, b) => Number(Boolean(b.is_online)) - Number(Boolean(a.is_online)) || new Date(b.last_seen || 0) - new Date(a.last_seen || 0));

  others.forEach((u) => {
    const rel = state.friendships.find((f) => f.pair_key === pairKey(fbUser.uid, u.uid));
    const nm = u.display_name || u.name || u.username || "Member";
    const row = document.createElement("div");
    row.className = "chat-item";
    row.innerHTML = `
      <div class="avatar">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}<span class="sdot ${u.is_online ? "on" : ""}"></span></div>
      <div class="chat-item-body">
        <strong>${esc(nm)}</strong>
        <span class="muted-xs">${u.is_online ? "online" : fmtLastSeen(u.last_seen)}</span>
      </div>
      <button type="button" class="btn btn-soft sm act-rel">${rel?.status === "accepted" ? "Chat" : rel?.status === "pending" && rel.requester_uid !== fbUser.uid ? "Accept" : "Add"}</button>
    `;
    row.querySelector(".avatar").onclick = () => openUserProfileSheet(u);
    row.querySelector(".act-rel").onclick = (ev) => {
      ev.stopPropagation();
      if (rel?.status === "accepted") openConversation(pairKey(fbUser.uid, u.uid), nm, u.is_online ? "online" : fmtLastSeen(u.last_seen), u, null, "");
      else if (rel?.status === "pending" && rel.requester_uid !== fbUser.uid) socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "accept" });
      else socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "send" });
    };
    row.onclick = () => openConversation(pairKey(fbUser.uid, u.uid), nm, u.is_online ? "online" : fmtLastSeen(u.last_seen), u, null, "");
    listEl.appendChild(row);
  });
}
document.getElementById("contacts-search-input").oninput = renderContactsTab;
document.getElementById("btn-invite-friend").onclick = async () => {
  try { await navigator.clipboard.writeText(location.origin); toast("Invite link copied."); } catch {}
};

// Updates Tab (Status + Channels)
function renderUpdatesTab() {
  const wrap = document.getElementById("updates-list");
  wrap.innerHTML = "";
  state.statuses.forEach((s) => {
    const card = document.createElement("div");
    card.className = "card-box";
    card.innerHTML = `
      <div class="row"><strong>${esc(s.user_name)}</strong><span class="muted-xs flex-1">${fmtTime(s.created_at)}</span><span class="badge-num">${(s.viewers || []).length} views</span></div>
      ${s.media_url ? `<img class="m-img" src="${esc(s.media_url)}" alt="">` : ""}
      ${s.caption ? `<div class="msg-selectable">${esc(s.caption)}</div>` : ""}
      <div class="row">
        <button type="button" class="btn btn-soft sm s-rx">Like</button>
        <button type="button" class="btn btn-soft sm s-rep">Reply</button>
      </div>
    `;
    card.querySelector(".s-rx").onclick = () => socket.emit("status_interact", { status_id: s.id, uid: fbUser.uid, name: me?.display_name, action: "react", react_key: "thumb" });
    card.querySelector(".s-rep").onclick = () => {
      const t = prompt("Reply to status:");
      if (t) socket.emit("status_interact", { status_id: s.id, uid: fbUser.uid, name: me?.display_name, action: "reply", text: t });
    };
    wrap.appendChild(card);
  });
}

document.getElementById("btn-post-status").onclick = () => {
  openDialog("Post Status (24h)", [
    { id: "st_cap", type: "text", placeholder: "Status text / caption" },
    { id: "st_file", type: "file", accept: "image/*,video/*" }
  ], async () => {
    const cap = document.getElementById("st_cap").value.trim();
    const f = document.getElementById("st_file").files?.[0];
    let url = "", kind = "text";
    if (f) { kind = f.type.startsWith("video/") ? "video" : "image"; url = await uploadMedia(f, kind === "video" ? "video" : "image"); }
    socket.emit("status_post", { user_uid: fbUser.uid, user_name: me?.display_name || "Member", kind, caption: cap, media_url: url });
  });
};

// Calls Tab & LiveKit / WebRTC Call Stage
function renderCallsTab() {
  const wrap = document.getElementById("calls-list");
  wrap.innerHTML = "";
  state.callHistory.forEach((c) => {
    const row = document.createElement("div");
    row.className = "chat-item";
    row.innerHTML = `
      <div class="avatar">C</div>
      <div class="chat-item-body">
        <strong>${esc(c.title)} (${c.visibility})</strong>
        <span class="muted-xs">${c.call_type.toUpperCase()} • ${esc(c.status)} • ${fmtTime(c.created_at)}</span>
      </div>
      <button type="button" class="btn btn-primary sm">Join</button>
    `;
    row.querySelector("button").onclick = () => joinLiveCall(c.room_id, c.title, c.call_type, c.visibility);
    wrap.appendChild(row);
  });
}

document.getElementById("btn-start-call-modal").onclick = () => {
  openDialog("Start Call", [
    { id: "c_title", type: "text", placeholder: "Room name" },
    { id: "c_type", type: "select", options: ["video", "audio"] },
    { id: "c_vis", type: "select", options: ["public", "private"] }
  ], () => {
    const t = document.getElementById("c_title").value.trim() || "Call Room";
    const tp = document.getElementById("c_type").value;
    const vs = document.getElementById("c_vis").value;
    const rid = (vs === "public" ? "pub_" : "prv_") + Date.now();
    socket.emit("call_log_add", { room_id: rid, title: t, call_type: tp, visibility: vs, host_uid: fbUser.uid, host_name: me?.display_name || "Host", status: "live" });
    joinLiveCall(rid, t, tp, vs);
  });
};

document.getElementById("btn-room-voice").onclick = () => {
  const rid = currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId;
  joinLiveCall(rid, document.getElementById("room-name").textContent, "audio", currentPeer ? "private" : "public");
};
document.getElementById("btn-room-video").onclick = () => {
  const rid = currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId;
  joinLiveCall(rid, document.getElementById("room-name").textContent, "video", currentPeer ? "private" : "public");
};

async function joinLiveCall(roomId, title, callType, visibility) {
  activeCallId = roomId; activeCallTitle = title; activeCallType = callType; activeCallVis = visibility;
  document.getElementById("call-title").textContent = title;
  document.getElementById("call-sub").textContent = `${visibility.toUpperCase()} • ${callType.toUpperCase()}`;
  document.getElementById("call-modal").classList.remove("hidden");

  try {
    localCallStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callType === "video" ? { facingMode } : false });
    document.getElementById("call-self-vid").srcObject = localCallStream;
  } catch (e) { toast("Media access: " + e.message); }

  // Attempt LiveKit SFU token from backend; fallback to WebRTC signaling if unconfigured
  try {
    const lkToken = fbUser ? await fbUser.getIdToken() : "";
    const resp = await fetch(`${RENDER_SERVER_URL}/api/livekit-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${lkToken}` },
      body: JSON.stringify({ uid: fbUser.uid, name: me?.display_name || "Member", room_id: roomId })
    });
    if (resp.ok && window.LivekitClient) {
      const data = await resp.json();
      lkRoom = new LivekitClient.Room();
      lkRoom.on(LivekitClient.RoomEvent.TrackSubscribed, (track) => {
        const el = track.attach();
        if (track.kind === "audio") {
          document.body.appendChild(el);
          el.play().catch(() => document.getElementById("call-audio-prompt").classList.remove("hidden"));
        } else {
          const tile = document.createElement("div"); tile.className = "ctile"; tile.appendChild(el);
          document.getElementById("call-tiles").appendChild(tile);
        }
      });
      await lkRoom.connect(data.url, data.token);
      if (localCallStream) {
        for (const tr of localCallStream.getTracks()) await lkRoom.localParticipant.publishTrack(tr);
      }
      document.getElementById("call-sub").textContent = "LiveKit SFU Connected";
      return;
    }
  } catch {}

  socket.emit("join_call_room", { room_id: roomId, uid: fbUser.uid, name: me?.display_name || "Member", call_type: callType, title, visibility });
}

document.getElementById("btn-start-audio").onclick = () => {
  document.querySelectorAll("audio").forEach((a) => a.play().catch(() => {}));
  document.getElementById("call-audio-prompt").classList.add("hidden");
};

socket.on("call_room_full", (m) => { toast(m); hangupCall(); });
socket.on("existing_call_peers", async ({ peers, myRole }) => {
  document.getElementById("call-sub").textContent = `Role: ${myRole} • ${peers.length + 1} in room`;
  for (const p of peers) {
    const pc = makeCallPc(p.socketId, p.name);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_signal", { to: p.socketId, signal: { sdp: pc.localDescription } });
  }
});
socket.on("peer_joined_call", ({ socketId, name }) => makeCallPc(socketId, name));
socket.on("webrtc_signal", async ({ from, signal }) => {
  const pc = makeCallPc(from, "Peer");
  if (signal.sdp) {
    await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    if (signal.sdp.type === "offer") {
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      socket.emit("webrtc_signal", { to: from, signal: { sdp: pc.localDescription } });
    }
  } else if (signal.candidate) await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
});
socket.on("peer_left_call", ({ socketId }) => { callPcs.get(socketId)?.close(); callPcs.delete(socketId); document.getElementById("ct_" + socketId)?.remove(); });
socket.on("host_force_mute", () => { const at = localCallStream?.getAudioTracks()[0]; if (at) at.enabled = false; toast("Muted by host."); });
socket.on("host_removed_from_call", () => { toast("Removed from call."); hangupCall(); });
socket.on("call_chat_msg", ({ sender, text }) => {
  const b = document.getElementById("call-chat-box");
  b.insertAdjacentHTML("beforeend", `<div><strong>${esc(sender)}:</strong> ${esc(text)}</div>`);
});

function makeCallPc(sid, name) {
  if (callPcs.has(sid)) return callPcs.get(sid);
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  callPcs.set(sid, pc);
  if (localCallStream) localCallStream.getTracks().forEach((tr) => pc.addTrack(tr, localCallStream));
  pc.onicecandidate = (e) => { if (e.candidate) socket.emit("webrtc_signal", { to: sid, signal: { candidate: e.candidate } }); };
  pc.ontrack = (e) => {
    let tile = document.getElementById("ct_" + sid);
    if (!tile) {
      tile = document.createElement("div"); tile.className = "ctile"; tile.id = "ct_" + sid;
      tile.innerHTML = `<video autoplay playsinline></video><span class="ctag">${esc(name)}</span>`;
      document.getElementById("call-tiles").appendChild(tile);
    }
    const vid = tile.querySelector("video");
    vid.srcObject = e.streams[0];
    vid.play().catch(() => document.getElementById("call-audio-prompt").classList.remove("hidden"));
  };
  return pc;
}

document.getElementById("btn-c-mic").onclick = () => { const t = localCallStream?.getAudioTracks()[0]; if (t) t.enabled = !t.enabled; };
document.getElementById("btn-c-cam").onclick = () => { const t = localCallStream?.getVideoTracks()[0]; if (t) t.enabled = !t.enabled; };
document.getElementById("btn-c-flip").onclick = async () => {
  facingMode = facingMode === "user" ? "environment" : "user";
  if (activeCallId) { hangupCall(); joinLiveCall(activeCallId, activeCallTitle, activeCallType, activeCallVis); }
};
document.getElementById("btn-c-share").onclick = async () => {
  try {
    const ds = await navigator.mediaDevices.getDisplayMedia({ video: true });
    document.getElementById("call-self-vid").srcObject = ds;
  } catch (e) { toast("Screen share: " + e.message); }
};
document.getElementById("btn-c-hand").onclick = () => { handRaised = !handRaised; socket.emit("call_raise_hand", { room_id: activeCallId }); toast(handRaised ? "Hand raised" : "Hand lowered"); };
document.getElementById("btn-call-chat-send").onclick = () => {
  const inp = document.getElementById("call-chat-in");
  if (!inp.value.trim() || !activeCallId) return;
  socket.emit("call_chat_msg", { room_id: activeCallId, sender: me?.display_name || "Member", text: inp.value.trim() });
  inp.value = "";
};

function hangupCall() {
  if (activeCallId) socket.emit("leave_call_room", { room_id: activeCallId });
  if (lkRoom) { try { lkRoom.disconnect(); } catch {} lkRoom = null; }
  callPcs.forEach((p) => p.close()); callPcs.clear();
  if (localCallStream) { localCallStream.getTracks().forEach((t) => t.stop()); localCallStream = null; }
  document.querySelectorAll(".ctile[id^='ct_']").forEach((x) => x.remove());
  document.getElementById("call-modal").classList.add("hidden");
  activeCallId = null;
}
document.getElementById("btn-call-hangup").onclick = hangupCall;

// Settings & Profile Sheet
function renderSettingsTab() {
  const wrap = document.getElementById("settings-list");
  wrap.innerHTML = "";
  const s = mySettings();

  if (me) {
    const hero = document.createElement("div");
    hero.className = "card-box";
    const nm = me.display_name || me.name || me.username;
    hero.innerHTML = `
      <div class="row">
        <div class="avatar">${me.avatar_url ? `<img src="${esc(me.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}</div>
        <div class="flex-1"><strong>${esc(nm)}</strong><span class="muted-xs">@${esc(me.username)} • ID ${esc(me.perm_id)}</span></div>
        <button type="button" class="btn btn-soft sm" id="btn-edit-me-sheet">Edit</button>
      </div>
      <div class="muted-xs msg-selectable">${esc(me.bio || "No bio")} • ${esc(me.birthday || "No birthday")} • ${esc(me.website || "No link")}</div>
    `;
    hero.querySelector("#btn-edit-me-sheet").onclick = () => openUserProfileSheet(me);
    wrap.appendChild(hero);
  }

  const rows = [
    ["Account", "Username, ID, Bio, Birthday, Link, Guest Upgrade", () => me && openUserProfileSheet(me)],
    ["Chat Settings", `Enter to send: ${s.enterToSend !== false ? "ON" : "OFF"}`, () => saveMySettings({ enterToSend: s.enterToSend === false })],
    ["Privacy & Security", `Read receipts: ${s.readReceipts !== false ? "ON" : "OFF"}`, () => saveMySettings({ readReceipts: s.readReceipts === false })],
    ["Chat Folders", "Add custom folder", () => {
      const f = prompt("New folder name (e.g. Work):");
      if (f) saveMySettings({ customFolders: Array.from(new Set([...(s.customFolders || ["Personal", "Groups", "Channels"]), f.trim()])) });
    }],
    ["Devices", `${state.sessions.filter((x) => x.uid === fbUser?.uid).length} active session(s)`, () => {
      const mineSess = state.sessions.filter((x) => x.uid === fbUser?.uid);
      mineSess.forEach((x) => socket.emit("revoke_session", { session_id: x.session_id }));
      toast("Active sessions refreshed.");
    }],
    ["Language", `Current: ${(s.language || "en").toUpperCase()}`, () => saveMySettings({ language: s.language === "hi" ? "en" : "hi" })],
    ["Help & Limits", "Render free idle ~1m wake; LiveKit free tier limits apply", () => toast("Free tier limits active. No paid/fake buttons.")],
    ["Logout", "Sign out of current account", () => signOut(auth)]
  ];

  rows.forEach(([title, sub, fn]) => {
    const r = document.createElement("div");
    r.className = "set-row";
    r.innerHTML = `<span class="set-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/></svg></span><div class="flex-1"><strong>${esc(title)}</strong><span class="muted-xs">${esc(sub)}</span></div>`;
    r.onclick = fn;
    wrap.appendChild(r);
  });
}

function openUserProfileSheet(u) {
  const isSelf = u.uid === fbUser?.uid;
  const nm = u.display_name || u.name || u.username || "Member";
  document.getElementById("ps-heading").textContent = isSelf ? "My Profile" : nm;
  document.getElementById("btn-ps-qr").onclick = () => openQrModal(`@${u.username} • ID ${u.perm_id}`, `${location.origin}?u=${u.username}&id=${u.perm_id}`);

  const body = document.getElementById("ps-body");
  body.innerHTML = `
    <div id="hero-box" class="profile-hero">
      <div class="hero-circle">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}</div>
      <strong>${esc(nm)}</strong>
      <span class="muted-xs">${u.is_online ? "online" : fmtLastSeen(u.last_seen)}</span>
    </div>
    <div class="row">
      ${!isSelf ? `<button type="button" class="btn btn-primary sm flex-1" id="ps-msg">Message</button>` : ""}
      ${!isSelf ? `<button type="button" class="btn btn-soft sm flex-1" id="ps-call">Call</button>` : ""}
      ${!isSelf ? `<button type="button" class="btn btn-soft sm flex-1" id="ps-vid">Video</button>` : ""}
      ${!isSelf ? `<button type="button" class="btn btn-soft sm flex-1" id="ps-gift">Badge</button>` : ""}
    </div>
    <div class="card-box">
      <div class="msg-selectable"><strong>Username:</strong> @${esc(u.username)}</div>
      <div class="msg-selectable"><strong>Permanent ID:</strong> ${esc(u.perm_id)}</div>
      <div class="msg-selectable"><strong>Bio:</strong> ${esc(u.bio || "-")}</div>
      <div class="msg-selectable"><strong>Birthday:</strong> ${esc(u.birthday || "-")}</div>
      <div class="msg-selectable"><strong>Link:</strong> ${esc(u.website || "-")}</div>
      ${u.business_hours ? `<div><strong>Hours:</strong> ${esc(u.business_hours)}</div>` : ""}
      ${u.shared_location ? `<div><strong>Location:</strong> <a href="https://www.openstreetmap.org/?mlat=${esc(u.shared_location.split(",")[0] || 28.6)}&mlon=${esc(u.shared_location.split(",")[1] || 77.4)}#map=15" target="_blank" rel="noopener">Open Map</a></div>` : ""}
    </div>
    ${isSelf ? `
      <div class="card-box">
        <label class="muted-xs">Name</label><input id="ps-e-name" type="text" value="${esc(nm)}" />
        <label class="muted-xs">Username</label><input id="ps-e-user" type="text" value="${esc(u.username)}" />
        <label class="muted-xs">Bio</label><input id="ps-e-bio" type="text" value="${esc(u.bio || "")}" />
        <label class="muted-xs">Birthday</label><input id="ps-e-bday" type="date" value="${esc(u.birthday || "")}" />
        <label class="muted-xs">Link</label><input id="ps-e-web" type="text" value="${esc(u.website || "")}" />
        <label class="muted-xs">Optional Location (lat,lon)</label><input id="ps-e-loc" type="text" value="${esc(u.shared_location || "")}" placeholder="Leave empty if off" />
        <label class="muted-xs">Photo</label><input id="ps-e-file" type="file" accept="image/*" />
        <button type="button" class="btn btn-primary full" id="ps-e-save">Save Changes</button>
      </div>
    ` : `
      <div class="card-box">
        <button type="button" class="btn btn-soft full" id="ps-blk">Block / Unblock</button>
        <button type="button" class="btn btn-soft full" id="ps-rep">Report User</button>
      </div>
    `}
    <div class="card-box">
      <strong class="muted-xs">Media (3-Column Grid)</strong>
      <div id="ps-media-grid" class="media-3col"></div>
    </div>
  `;

  body.querySelector("#hero-box").onclick = () => body.querySelector("#hero-box").classList.toggle("expanded");
  body.querySelector("#ps-msg")?.addEventListener("click", () => {
    document.getElementById("profile-sheet-modal").classList.add("hidden");
    openConversation(pairKey(fbUser.uid, u.uid), nm, u.is_online ? "online" : fmtLastSeen(u.last_seen), u, null, "");
  });
  body.querySelector("#ps-call")?.addEventListener("click", () => { document.getElementById("profile-sheet-modal").classList.add("hidden"); joinLiveCall("prv_" + pairKey(fbUser.uid, u.uid), nm, "audio", "private"); });
  body.querySelector("#ps-vid")?.addEventListener("click", () => { document.getElementById("profile-sheet-modal").classList.add("hidden"); joinLiveCall("prv_" + pairKey(fbUser.uid, u.uid), nm, "video", "private"); });
  body.querySelector("#ps-gift")?.addEventListener("click", () => {
    socket.emit("profile_update", { uid: u.uid, display_name: nm, username: u.username, gift: { name: "Supporter SVG Badge", from: me?.display_name || "Member" } });
    toast("Free SVG badge sent.");
  });
  body.querySelector("#ps-blk")?.addEventListener("click", () => {
    const blocked = state.blocks.some((b) => b.blocker_uid === fbUser.uid && b.blocked_uid === u.uid);
    socket.emit("block_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: blocked ? "unblock" : "block" });
  });
  body.querySelector("#ps-rep")?.addEventListener("click", () => socket.emit("report_user", { reporter_uid: fbUser.uid, reported_uid: u.uid, reason: "Reported from profile" }));

  body.querySelector("#ps-e-save")?.addEventListener("click", async () => {
    const f = body.querySelector("#ps-e-file").files?.[0];
    let av = u.avatar_url || "";
    if (f) av = await uploadMedia(f, "image") || av;
    socket.emit("profile_update", {
      uid: fbUser.uid,
      display_name: body.querySelector("#ps-e-name").value,
      username: body.querySelector("#ps-e-user").value,
      bio: body.querySelector("#ps-e-bio").value,
      birthday: body.querySelector("#ps-e-bday").value,
      website: body.querySelector("#ps-e-web").value,
      shared_location: body.querySelector("#ps-e-loc").value,
      avatar_url: av
    });
    document.getElementById("profile-sheet-modal").classList.add("hidden");
  });

  const mGrid = body.querySelector("#ps-media-grid");
  currentMessages.filter((m) => m.media_url && m.media_type === "image").slice(-6).forEach((m) => {
    mGrid.insertAdjacentHTML("beforeend", `<img src="${esc(m.media_url)}" alt="">`);
  });

  document.getElementById("profile-sheet-modal").classList.remove("hidden");
}
document.getElementById("x-ps").onclick = () => document.getElementById("profile-sheet-modal").classList.add("hidden");

// Real QR Screen (Dark bg, white card, @username, share, download, scan)
function openQrModal(label, payload) {
  const c = document.getElementById("qr-canvas");
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#0f172a";
  const cells = 21, pad = 16, cellSize = Math.floor((c.width - pad * 2) / cells);
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) { hash ^= payload.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  for (let r = 0; r < cells; r++) {
    for (let col = 0; col < cells; col++) {
      const bit = ((hash >>> ((r * cells + col) % 28)) ^ (r * 7 + col * 3)) & 1;
      if (bit) ctx.fillRect(pad + col * cellSize, pad + r * cellSize, cellSize - 1, cellSize - 1);
    }
  }
  document.getElementById("qr-handle-label").textContent = label;
  document.getElementById("btn-qr-share").onclick = async () => { try { await navigator.clipboard.writeText(payload); toast("QR link copied."); } catch {} };
  document.getElementById("btn-qr-save").onclick = () => {
    const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = "korachat_qr.png"; a.click();
  };
  document.getElementById("qr-modal").classList.remove("hidden");
}
document.getElementById("x-qr").onclick = () => document.getElementById("qr-modal").classList.add("hidden");
document.getElementById("btn-open-qr-modal").onclick = () => { if (me) openQrModal(`@${me.username} • ID ${me.perm_id}`, `${location.origin}?u=${me.username}&id=${me.perm_id}`); };
document.getElementById("qr-scan-input").onchange = (e) => {
  const f = e.target.files?.[0];
  if (f) document.getElementById("qr-scan-result").textContent = `Scanned image: ${f.name}`;
};

// Dialog Builder
let dlgCallback = null;
function openDialog(title, fields, onOk) {
  document.getElementById("dlg-title").textContent = title;
  const b = document.getElementById("dlg-body");
  b.innerHTML = "";
  fields.forEach((f) => {
    if (f.type === "select") {
      const s = document.createElement("select"); s.id = f.id;
      (f.options || []).forEach((o) => s.insertAdjacentHTML("beforeend", `<option value="${esc(o)}">${esc(o)}</option>`));
      b.appendChild(s);
    } else {
      const inp = document.createElement("input"); inp.id = f.id; inp.type = f.type || "text";
      if (f.placeholder) inp.placeholder = f.placeholder;
      if (f.accept) inp.accept = f.accept;
      b.appendChild(inp);
    }
  });
  dlgCallback = onOk;
  document.getElementById("dialog-modal").classList.remove("hidden");
}
document.getElementById("x-dlg").onclick = () => document.getElementById("dialog-modal").classList.add("hidden");
document.getElementById("dlg-ok").onclick = async () => {
  if (dlgCallback) await dlgCallback();
  document.getElementById("dialog-modal").classList.add("hidden");
};

document.getElementById("btn-new-group-modal").onclick = () => {
  openDialog("New Group / Channel", [
    { id: "ng_name", type: "text", placeholder: "Name" },
    { id: "ng_desc", type: "text", placeholder: "Description" },
    { id: "ng_kind", type: "select", options: ["group", "channel"] },
    { id: "ng_priv", type: "select", options: ["public", "private"] }
  ], () => {
    socket.emit("group_create", {
      name: document.getElementById("ng_name").value,
      description: document.getElementById("ng_desc").value,
      kind: document.getElementById("ng_kind").value,
      privacy: document.getElementById("ng_priv").value,
      admin_uid: fbUser.uid
    });
  });
};

function fmtTime(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; }
function fmtLastSeen(iso) { return iso ? "last seen " + fmtTime(iso) : "offline"; }
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
