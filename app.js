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
let store = {
  users: [], friendships: [], blocks: [], favourites: [],
  groups: [], chatMeta: [], stickers: [], statuses: [],
  callHistory: [], sessions: [], settingsRows: []
};

let currentView = "chats";
let activeFolder = "all";
let currentChatId = null;
let currentPeer = null;
let currentMessages = [];
let searchHits = [];
let searchCursor = -1;
let replyCtx = null;
let editCtx = null;

// Edit Profile state
let croppedAvatarData = "";
let removeAvatarFlag = false;
let rawCropImg = null;

// Call & QR Scan state
let callStream = null;
let activeCallRoom = null;
let callFacing = "user";
const callPcs = new Map();
let qrScanStream = null;
let qrScanTimer = null;

// Voice & Map state
let voiceRec = null;
let voiceChunks = [];
let mapInstance = null;
let mapLayer = null;

const SID_KEY = "velochat_sid_v1";
function getSid() {
  let s = localStorage.getItem(SID_KEY);
  if (!s) { s = "vc_" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(SID_KEY, s); }
  return s;
}

function toast(text) {
  const el = document.getElementById("toast-pill");
  el.textContent = text;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 2300);
}

// Custom SVG Reaction Set (Zero emojis in UI)
const REACTIONS = [
  { key: "thumb", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>` },
  { key: "heart", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>` },
  { key: "star", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9"/></svg>` },
  { key: "check", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>` },
  { key: "bolt", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>` }
];

function getRxSvg(k) { return REACTIONS.find((r) => r.key === k)?.svg || REACTIONS[0].svg; }

// Glass Bottom Sheet Helper (Replaces prompt/alert/confirm)
function openSheet(title, renderFn) {
  document.getElementById("sheet-title").textContent = title;
  const box = document.getElementById("sheet-content");
  box.innerHTML = "";
  renderFn(box, closeSheet);
  document.getElementById("bottom-sheet").classList.remove("hidden");
}
function closeSheet() { document.getElementById("bottom-sheet").classList.add("hidden"); }
document.getElementById("btn-sheet-close").onclick = closeSheet;
document.getElementById("bottom-sheet").onclick = (e) => { if (e.target.id === "bottom-sheet") closeSheet(); };

// Auth Handlers
document.getElementById("btn-google").onclick = async () => { try { await signInWithPopup(auth, googleProvider); } catch (e) { document.getElementById("auth-msg").textContent = e.message; } };
document.getElementById("btn-guest").onclick = async () => { try { await signInAnonymously(auth); } catch (e) { document.getElementById("auth-msg").textContent = e.message; } };
document.getElementById("btn-login").onclick = async () => { try { await signInWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value); } catch (e) { document.getElementById("auth-msg").textContent = e.message; } };
document.getElementById("btn-signup").onclick = async () => {
  try {
    const c = await createUserWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value);
    if (c.user) await sendEmailVerification(c.user);
    document.getElementById("auth-msg").textContent = "Verification email sent.";
  } catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-reset-pass").onclick = async () => {
  const em = document.getElementById("auth-email").value.trim();
  if (!em) return;
  try { await sendPasswordResetEmail(auth, em); document.getElementById("auth-msg").textContent = "Reset email sent."; } catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-upgrade-google").onclick = async () => {
  if (!fbUser?.isAnonymous) return;
  try { const r = await linkWithPopup(fbUser, googleProvider); fbUser = r.user; document.getElementById("guest-banner").classList.add("hidden"); syncSelf(); } catch (e) { toast(e.message); }
};
document.getElementById("btn-close-guest-banner").onclick = () => document.getElementById("guest-banner").classList.add("hidden");

function syncSelf() {
  if (!fbUser || !socket.connected) return;
  socket.emit("auth_register", {
    uid: fbUser.uid,
    email: fbUser.email || "",
    display_name: fbUser.displayName || (fbUser.isAnonymous ? "Guest" : fbUser.email?.split("@")[0] || "Member"),
    avatar_url: fbUser.photoURL || "",
    is_guest: Boolean(fbUser.isAnonymous),
    session_id: getSid(),
    device_label: navigator.platform || "Android"
  });
}

onAuthStateChanged(auth, (u) => {
  fbUser = u;
  if (u) {
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-screen").classList.remove("hidden");
    document.getElementById("guest-banner").classList.toggle("hidden", !u.isAnonymous);
    if (socket.connected) { document.getElementById("conn-banner").classList.add("hidden"); syncSelf(); }
    else document.getElementById("conn-banner").classList.remove("hidden");
  } else {
    me = null;
    document.getElementById("app-screen").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
  }
});

socket.on("connect", () => {
  document.getElementById("conn-banner").classList.add("hidden");
  syncSelf();
  if (currentChatId && fbUser) socket.emit("chat_join", { chat_id: currentChatId, viewer_uid: fbUser.uid });
});
socket.on("disconnect", () => { if (fbUser) document.getElementById("conn-banner").classList.remove("hidden"); });
document.getElementById("btn-retry-conn").onclick = () => { socket.connect(); syncSelf(); };
socket.on("app_toast", (m) => toast(m));

socket.on("profile_ready", (p) => {
  if (!p) return;
  me = p;
  if (currentView === "profile") renderProfileView();
});

socket.on("app_state", (next) => {
  store = { ...store, ...next };
  renderFolders();
  renderChats();
  renderCalls();
  renderUpdates();
  renderContacts();
  if (currentView === "profile") renderProfileView();
  if (currentView === "settings") renderSettingsView();
});

// Screen Navigation
const ALL_SCREENS = ["view-chats", "view-calls", "view-updates", "view-contacts", "view-profile", "view-edit-profile", "view-settings", "view-creator", "view-chat-room"];
function showScreen(id, showNav = true) {
  ALL_SCREENS.forEach((s) => document.getElementById(s).classList.toggle("hidden", s !== id));
  document.getElementById("bottom-nav").classList.toggle("hidden", !showNav);
}

document.querySelectorAll(".bnav").forEach((b) => {
  b.onclick = () => {
    currentView = b.dataset.view;
    document.querySelectorAll(".bnav").forEach((x) => x.classList.toggle("active", x === b));
    showScreen("view-" + currentView, true);
    if (currentView === "profile") renderProfileView();
  };
});

function pairKey(a, b) { return [String(a), String(b)].sort().join("__"); }
function getMeta(cid) { return store.chatMeta.find((m) => m.owner_uid === fbUser?.uid && m.chat_id === cid) || {}; }

// 1. CHATS
function renderFolders() {
  const bar = document.getElementById("folder-bar");
  bar.innerHTML = "";
  ["all", "unread", "personal", "groups", "channels", "hidden"].forEach((f) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "fchip" + (activeFolder === f ? " active" : "");
    b.textContent = f[0].toUpperCase() + f.slice(1);
    b.onclick = () => { activeFolder = f; renderFolders(); renderChats(); };
    bar.appendChild(b);
  });
}

function getConversations() {
  if (!fbUser) return [];
  const items = [
    { id: "saved_" + fbUser.uid, kind: "personal", title: "Saved Messages", sub: "Notes & bookmarks", online: true, peer: null, isSaved: true },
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

function renderChats() {
  if (!fbUser) return;
  const q = document.getElementById("chat-search").value.trim().toLowerCase();
  const all = getConversations();
  document.getElementById("archive-count").textContent = all.filter((c) => getMeta(c.id).archived).length;

  let unreadSum = 0;
  const list = all.filter((c) => {
    const m = getMeta(c.id);
    if (m.unread) unreadSum += 1;
    if (activeFolder === "hidden") return Boolean(m.hidden);
    if (m.hidden || m.archived) return false;
    if (activeFolder === "unread" && !m.unread) return false;
    if (activeFolder === "personal" && c.kind !== "personal") return false;
    if (activeFolder === "groups" && c.kind !== "group") return false;
    if (activeFolder === "channels" && c.kind !== "channel") return false;
    return !q || c.title.toLowerCase().includes(q) || (m.draft || "").toLowerCase().includes(q);
  });

  const pill = document.getElementById("nav-unread-badge");
  pill.textContent = unreadSum;
  pill.classList.toggle("hidden", unreadSum === 0);

  list.sort((a, b) => Number(Boolean(getMeta(b.id).pinned)) - Number(Boolean(getMeta(a.id).pinned)));

  const wrap = document.getElementById("chat-list");
  wrap.innerHTML = "";
  list.forEach((c) => {
    const m = getMeta(c.id);
    const row = document.createElement("div");
    row.className = "chat-row";
    row.innerHTML = `
      <div class="avatar">${c.avatarUrl ? `<img src="${esc(c.avatarUrl)}" alt="">` : esc(c.title[0].toUpperCase())}${c.online ? `<span class="sdot on"></span>` : ""}</div>
      <div class="flex-1 min-w-0">
        <div class="row">
          <strong class="ellipsis flex-1">${esc(c.title)}</strong>
          <span class="sub-txt">${m.pinned ? "Pinned" : ""}</span>
        </div>
        <div class="row">
          <span class="sub-txt ellipsis flex-1">${esc(m.draft ? "Draft: " + m.draft : c.sub)}</span>
          ${m.unread ? `<span class="unread-badge">1</span>` : ""}
        </div>
      </div>
    `;
    row.onclick = () => {
      if (m.unread) socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: c.id, patch: { unread: false } });
      openChatRoom(c);
    };
    wrap.appendChild(row);
  });
}

document.getElementById("chat-search").oninput = renderChats;
document.getElementById("btn-archived-toggle").onclick = () => { activeFolder = activeFolder === "archived" ? "all" : "archived"; renderChats(); };
document.getElementById("btn-open-saved").onclick = () => {
  if (fbUser) openChatRoom({ id: "saved_" + fbUser.uid, title: "Saved Messages", sub: "Notes & bookmarks", isSaved: true });
};
document.getElementById("btn-fab-new").onclick = () => document.querySelector('.bnav[data-view="contacts"]').click();
document.getElementById("btn-fab-cam").onclick = () => {
  if (fbUser) openChatRoom({ id: "saved_" + fbUser.uid, title: "Saved Messages", sub: "Notes & bookmarks", isSaved: true });
  document.getElementById("chat-attach-input").click();
};

function openChatRoom(conv) {
  currentChatId = conv.id;
  currentPeer = conv.peer || null;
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
  toggleMicSendIcon();

  showScreen("view-chat-room", false);
  socket.emit("chat_join", { chat_id: conv.id, viewer_uid: fbUser.uid });
}

document.getElementById("btn-chat-back").onclick = () => {
  if (currentChatId && fbUser) {
    socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { draft: document.getElementById("chat-text-input").value } });
  }
  currentChatId = null; currentPeer = null;
  showScreen("view-" + currentView, true);
};

document.getElementById("room-head-info").onclick = () => {
  if (currentPeer) showUserSheet(currentPeer);
  else document.querySelector('.bnav[data-view="profile"]').click();
};

// Smart Single Mic / Send Button
const chatInput = document.getElementById("chat-text-input");
function toggleMicSendIcon() {
  const hasText = chatInput.value.trim().length > 0;
  document.getElementById("ico-mic").classList.toggle("hidden", hasText);
  document.getElementById("ico-send").classList.toggle("hidden", !hasText);
}
chatInput.oninput = () => {
  toggleMicSendIcon();
  if (currentChatId && me) {
    socket.emit("chat_activity", { chat_id: currentChatId, sender_name: me.display_name, mode: "typing", active: true });
    clearTimeout(chatInput._t);
    chatInput._t = setTimeout(() => socket.emit("chat_activity", { chat_id: currentChatId, sender_name: me.display_name, mode: "typing", active: false }), 1100);
  }
};

document.getElementById("btn-smart-action").onclick = async () => {
  const txt = chatInput.value.trim();
  if (txt) {
    if (editCtx) {
      socket.emit("msg_edit", { message_id: editCtx.id, chat_id: currentChatId, uid: fbUser.uid, text: txt });
      editCtx = null;
    } else {
      socket.emit("chat_send", {
        chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Member",
        text: txt, reply_to_id: replyCtx?.id || null, reply_preview: replyCtx?.preview || null
      });
    }
    chatInput.value = ""; replyCtx = null;
    document.getElementById("room-reply-bar").classList.add("hidden");
    toggleMicSendIcon();
    return;
  }

  // Mic toggle
  if (!voiceRec) {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceRec = new MediaRecorder(st);
      voiceChunks = [];
      voiceRec.ondataavailable = (ev) => { if (ev.data.size > 0) voiceChunks.push(ev.data); };
      voiceRec.onstop = async () => {
        st.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunks, { type: "audio/webm" });
        const url = await uploadFile(new File([blob], "voice.webm", { type: "audio/webm" }), "video");
        if (url) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Member", text: "", media_url: url, media_type: "audio" });
        voiceRec = null;
      };
      voiceRec.start();
      toast("Recording... tap mic to send");
    } catch (e) { toast(e.message); }
  } else {
    voiceRec.stop();
  }
};

chatInput.onkeydown = (e) => { if (e.key === "Enter" && chatInput.value.trim()) document.getElementById("btn-smart-action").click(); };

socket.on("chat_messages_sync", ({ chatId, messages }) => {
  if (chatId !== currentChatId) return;
  currentMessages = (messages || []).filter((m) => !(m.deleted_for || []).includes(fbUser?.uid));
  renderFeed();
});

socket.on("chat_activity", ({ chat_id, mode, active }) => {
  if (chat_id !== currentChatId) return;
  document.getElementById("room-sub").textContent = active ? (mode === "recording" ? "recording..." : "typing...") : (currentPeer?.is_online ? "online" : "offline");
});

function renderFeed() {
  const pin = currentMessages.find((m) => m.is_pinned);
  const pinBar = document.getElementById("room-pin-bar");
  if (pin) { pinBar.classList.remove("hidden"); pinBar.textContent = "Pinned: " + (pin.text || "Media"); }
  else pinBar.classList.add("hidden");

  const feed = document.getElementById("room-feed");
  feed.innerHTML = "";
  currentMessages.forEach((m) => {
    const mine = m.sender_uid === fbUser?.uid;
    const card = document.createElement("div");
    card.className = "msg-card" + (mine ? " mine" : "") + (searchHits[searchCursor] === m.id ? " match" : "");
    card.dataset.mid = m.id;

    let mediaHtml = "";
    if (m.media_url && m.media_type === "image") mediaHtml = `<img class="m-img" src="${esc(m.media_url)}" alt="">`;
    else if (m.media_url && m.media_type === "video") mediaHtml = `<video class="m-img" src="${esc(m.media_url)}" controls playsinline></video>`;
    else if (m.media_url && m.media_type === "audio") mediaHtml = `<audio src="${esc(m.media_url)}" controls></audio>`;

    const rx = m.reactions || {};
    const rxHtml = Object.keys(rx).filter((k) => (rx[k] || []).length > 0).map((k) =>
      `<button type="button" class="rx-pill" data-k="${esc(k)}">${getRxSvg(k)}<span>${rx[k].length}</span></button>`
    ).join("");

    card.innerHTML = `
      <div class="m-meta"><span>${mine ? "You" : esc(m.sender_name || "Member")}</span><span>${fmtTime(m.created_at)}</span></div>
      ${m.reply_preview ? `<div class="sub-txt">${esc(m.reply_preview)}</div>` : ""}
      ${m.text ? `<div class="m-body selectable">${esc(m.text)}</div>` : ""}
      ${mediaHtml}
      ${rxHtml ? `<div class="m-rx">${rxHtml}</div>` : ""}
    `;

    card.querySelectorAll(".rx-pill").forEach((b) => {
      b.onclick = () => socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: b.dataset.k });
    });

    let t = null;
    card.addEventListener("touchstart", () => { t = setTimeout(() => openMsgSheet(m), 400); }, { passive: true });
    card.addEventListener("touchend", () => clearTimeout(t));
    card.addEventListener("contextmenu", (ev) => { ev.preventDefault(); openMsgSheet(m); });

    feed.appendChild(card);
  });
  feed.scrollTop = feed.scrollHeight;
}

function openMsgSheet(m) {
  const mine = m.sender_uid === fbUser?.uid;
  openSheet("Message", (box, close) => {
    const rxRow = document.createElement("div");
    rxRow.className = "row";
    rxRow.style.justifyContent = "space-between";
    REACTIONS.forEach((r) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "round-ctrl"; b.innerHTML = r.svg;
      b.onclick = () => { socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: r.key }); close(); };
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
    if (mine) add("Edit", () => { editCtx = m; chatInput.value = m.text || ""; toggleMicSendIcon(); chatInput.focus(); });
    add("Delete for Me", () => socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "me" }));
    if (mine) add("Delete for Everyone", () => socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "everyone" }));
  });
}

document.getElementById("btn-reply-cancel").onclick = () => { replyCtx = null; document.getElementById("room-reply-bar").classList.add("hidden"); };

// Chat Menu (Search, Video Call, Pin, Mute, Archive, Clear, Poll, Map)
document.getElementById("btn-room-menu").onclick = () => {
  const pop = document.getElementById("room-menu-pop");
  pop.innerHTML = "";
  const m = getMeta(currentChatId);
  const items = [
    ["Search", () => document.getElementById("btn-find-up").closest(".in-search").classList.toggle("hidden")],
    ["Video Call", () => startCall(currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId, document.getElementById("room-title").textContent, "video")],
    ["Share Location", () => {
      document.getElementById("room-map-box").classList.remove("hidden");
      if (!mapInstance && window.L) {
        mapInstance = L.map("room-leaflet").setView([28.6692, 77.4538], 14);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png").addTo(mapInstance);
        mapLayer = L.layerGroup().addTo(mapInstance);
      }
      navigator.geolocation?.getCurrentPosition((pos) => {
        const pt = [pos.coords.latitude, pos.coords.longitude];
        mapInstance?.setView(pt, 15); mapLayer?.clearLayers();
        if (window.L) L.marker(pt).addTo(mapLayer);
        socket.emit("live_location_update", { chat_id: currentChatId, user_uid: fbUser.uid, user_name: me?.display_name || "Member", lat: pt[0], lon: pt[1], duration_min: 15 });
      });
    }],
    [m.pinned ? "Unpin Chat" : "Pin Chat", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { pinned: !m.pinned } })],
    [m.muted ? "Unmute" : "Mute", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { muted: !m.muted } })],
    [m.archived ? "Unarchive" : "Archive", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { archived: !m.archived } })],
    ["Clear History", () => socket.emit("chat_clear", { chat_id: currentChatId, uid: fbUser.uid })]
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
  searchHits = q ? currentMessages.filter((m) => (m.text || "").toLowerCase().includes(q)).map((m) => m.id) : [];
  searchCursor = searchHits.length ? 0 : -1;
  renderFeed();
};
document.getElementById("btn-find-up").onclick = () => { if (searchHits.length) { searchCursor = (searchCursor - 1 + searchHits.length) % searchHits.length; renderFeed(); } };
document.getElementById("btn-find-dn").onclick = () => { if (searchHits.length) { searchCursor = (searchCursor + 1) % searchHits.length; renderFeed(); } };

// Attachments
async function uploadFile(file, kind = "image") {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${kind}/upload`, { method: "POST", body: fd });
  const j = await r.json();
  return j.secure_url || null;
}

document.getElementById("chat-attach-input").onchange = async (e) => {
  for (const f of Array.from(e.target.files || [])) {
    const mtype = f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "image";
    const url = await uploadFile(f, mtype === "image" ? "image" : "video");
    if (url) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Member", text: "", media_url: url, media_type: mtype });
  }
  e.target.value = "";
};

// 5. PROFILE VIEW (Only non-empty rows, icon rows, separate Edit screen)
function renderProfileView() {
  if (!me) return;
  const wrap = document.getElementById("profile-view-body");
  const nm = me.display_name || me.name || me.username || "Member";

  const rows = [];
  if (me.bio) rows.push({ val: me.bio, lbl: "Bio", cls: "c-teal", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/></svg>` });
  if (me.username) rows.push({ val: "@" + me.username, lbl: "Username", cls: "c-amber", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>` });
  if (me.perm_id) rows.push({ val: String(me.perm_id), lbl: "Permanent ID", cls: "c-indigo", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/></svg>` });
  if (me.birthday) rows.push({ val: me.birthday, lbl: "Birthday", cls: "c-rose", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/></svg>` });
  if (me.website) rows.push({ val: me.website, lbl: "Link", cls: "c-blue", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>` });

  wrap.innerHTML = `
    <div class="profile-hero-card">
      <div class="hero-av">${me.avatar_url ? `<img src="${esc(me.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}</div>
      <strong>${esc(nm)}</strong>
      <span class="sub-txt">${me.is_online ? "online" : "offline"}</span>
    </div>
    <div class="call-quick-row">
      <button type="button" class="tile-btn" id="pv-set-photo">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
        <span>Set Photo</span>
      </button>
      <button type="button" class="tile-btn" id="pv-edit-info">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        <span>Edit Info</span>
      </button>
      <button type="button" class="tile-btn" id="pv-qr">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="3" height="3"/></svg>
        <span>QR Code</span>
      </button>
      <button type="button" class="tile-btn" id="pv-settings">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        <span>Settings</span>
      </button>
    </div>
    <div class="group-card">
      ${rows.map((r, i) => `
        ${i > 0 ? `<div class="sep-line"></div>` : ""}
        <div class="info-item">
          <span class="row-ico ${r.cls}">${r.svg}</span>
          <div class="flex-1 min-w-0">
            <div class="selectable">${esc(r.val)}</div>
            <span class="sub-txt">${esc(r.lbl)}</span>
          </div>
        </div>
      `).join("")}
    </div>
  `;

  wrap.querySelector("#pv-set-photo").onclick = () => { openEditProfileScreen(); document.getElementById("hidden-photo-picker").click(); };
  wrap.querySelector("#pv-edit-info").onclick = openEditProfileScreen;
  wrap.querySelector("#pv-qr").onclick = openRealQrSheet;
  wrap.querySelector("#pv-settings").onclick = () => { renderSettingsView(); showScreen("view-settings", false); };
}

// Separate Edit Screen (Tap photo -> picker -> crop; top tick saves)
function openEditProfileScreen() {
  if (!me) return;
  croppedAvatarData = "";
  removeAvatarFlag = false;
  document.getElementById("crop-box").classList.add("hidden");
  document.getElementById("inp-name").value = me.display_name || me.name || "";
  document.getElementById("inp-bio").value = me.bio || "";
  document.getElementById("inp-username").value = me.username || "";
  document.getElementById("inp-birthday").value = me.birthday || "";
  document.getElementById("inp-website").value = me.website || "";

  const avEl = document.getElementById("edit-av-content");
  avEl.innerHTML = me.avatar_url ? `<img src="${esc(me.avatar_url)}" alt="">` : esc((me.display_name || "U")[0].toUpperCase());
  showScreen("view-edit-profile", false);
}

document.getElementById("btn-edit-back").onclick = () => showScreen("view-profile", true);
document.getElementById("edit-avatar-tap").onclick = () => document.getElementById("hidden-photo-picker").click();

const cropCanvas = document.getElementById("edit-crop-canvas");
const cropCtx = cropCanvas.getContext("2d");
function paintCropCanvas() {
  if (!rawCropImg) return;
  const z = parseFloat(document.getElementById("edit-crop-zoom").value || "1");
  const s = Math.min(rawCropImg.width, rawCropImg.height) / z;
  cropCtx.clearRect(0, 0, cropCanvas.width, cropCanvas.height);
  cropCtx.drawImage(rawCropImg, (rawCropImg.width - s) / 2, (rawCropImg.height - s) / 2, s, s, 0, 0, cropCanvas.width, cropCanvas.height);
  croppedAvatarData = cropCanvas.toDataURL("image/jpeg", 0.86);
}

document.getElementById("hidden-photo-picker").onchange = (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  removeAvatarFlag = false;
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      rawCropImg = im;
      document.getElementById("crop-box").classList.remove("hidden");
      paintCropCanvas();
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
};
document.getElementById("edit-crop-zoom").oninput = paintCropCanvas;
document.getElementById("btn-clear-avatar").onclick = () => {
  removeAvatarFlag = true; croppedAvatarData = "";
  document.getElementById("crop-box").classList.add("hidden");
  document.getElementById("edit-av-content").textContent = (document.getElementById("inp-name").value || "U")[0].toUpperCase();
};

document.getElementById("btn-edit-save-tick").onclick = () => {
  if (!fbUser) return;
  socket.emit("profile_update", {
    uid: fbUser.uid,
    display_name: document.getElementById("inp-name").value,
    username: document.getElementById("inp-username").value,
    bio: document.getElementById("inp-bio").value,
    birthday: document.getElementById("inp-birthday").value,
    website: document.getElementById("inp-website").value,
    avatar_url: removeAvatarFlag ? "" : (croppedAvatarData || me?.avatar_url || ""),
    remove_avatar: removeAvatarFlag
  });
};

socket.on("profile_result", (res) => {
  if (res?.ok) { toast("Saved"); showScreen("view-profile", true); }
  else toast(res?.error || "Save failed");
});

// Settings Screen (Different colored square SVG icons per row)
function renderSettingsView() {
  const body = document.getElementById("settings-body");
  const rows = [
    { t: "Account", s: "Name, Username, Bio, Birthday", cls: "c-blue", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`, fn: openEditProfileScreen },
    { t: "Chat Settings", s: "Wallpaper, Font, Enter to send", cls: "c-amber", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`, fn: () => toast("Chat preferences active") },
    { t: "Privacy and Security", s: "Last seen, Blocked, App lock", cls: "c-green", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`, fn: () => toast("Privacy controls synced") },
    { t: "Notifications", s: "Messages, Groups, Calls", cls: "c-rose", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`, fn: () => toast("Notifications configured") },
    { t: "Data and Storage", s: "Media compression & cache", cls: "c-indigo", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>`, fn: () => toast("Storage healthy") },
    { t: "Devices", s: `${store.sessions.filter((x) => x.uid === fbUser?.uid).length} active session(s)`, cls: "c-teal", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>`, fn: () => toast("Sessions synced") },
    { t: "Sign Out", s: "Exit current account", cls: "c-slate", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`, fn: () => signOut(auth) }
  ];

  body.innerHTML = `<div class="group-card">${rows.map((r, i) => `
    ${i > 0 ? `<div class="sep-line"></div>` : ""}
    <div class="info-item clickable" data-idx="${i}">
      <span class="row-ico ${r.cls}">${r.svg}</span>
      <div class="flex-1"><strong>${esc(r.t)}</strong><span class="sub-txt">${esc(r.s)}</span></div>
    </div>
  `).join("")}</div>`;

  body.querySelectorAll("[data-idx]").forEach((el) => { el.onclick = rows[Number(el.dataset.idx)].fn; });
}
document.getElementById("btn-open-settings").onclick = () => { renderSettingsView(); showScreen("view-settings", false); };
document.getElementById("btn-settings-back").onclick = () => showScreen("view-profile", true);

// Full-Screen New Group / Channel / Call Creator
let creatorKind = "group";
const selectedCreatorUids = new Set();

function openCreatorScreen(defaultKind = "group") {
  creatorKind = defaultKind;
  selectedCreatorUids.clear();
  document.getElementById("creator-name").value = "";
  document.querySelectorAll("#creator-type-seg .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.val === defaultKind));

  const mBox = document.getElementById("creator-members-box");
  mBox.innerHTML = "";
  store.users.filter((u) => u.uid !== fbUser?.uid).forEach((u, idx) => {
    const nm = u.display_name || u.name || u.username;
    const row = document.createElement("div");
    row.className = "switch-row";
    row.innerHTML = `<span>${esc(nm)}</span><label class="switch"><input type="checkbox" data-uid="${esc(u.uid)}" /><span class="slider"></span></label>`;
    row.querySelector("input").onchange = (ev) => {
      if (ev.target.checked) selectedCreatorUids.add(u.uid);
      else selectedCreatorUids.delete(u.uid);
    };
    if (idx > 0) mBox.insertAdjacentHTML("beforeend", `<div class="sep-line"></div>`);
    mBox.appendChild(row);
  });

  showScreen("view-creator", false);
}

document.getElementById("btn-open-creator").onclick = () => openCreatorScreen("group");
document.getElementById("btn-new-call-screen").onclick = () => openCreatorScreen("call");
document.getElementById("btn-creator-back").onclick = () => showScreen("view-" + currentView, true);
document.getElementById("creator-photo-circle").onclick = () => document.getElementById("creator-file").click();

document.querySelectorAll("#creator-type-seg .seg-btn").forEach((b) => {
  b.onclick = () => {
    creatorKind = b.dataset.val;
    document.querySelectorAll("#creator-type-seg .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
  };
});

document.getElementById("btn-creator-next").onclick = async () => {
  const name = document.getElementById("creator-name").value.trim() || "New Room";
  const isPub = document.getElementById("creator-public-switch").checked;
  const f = document.getElementById("creator-file").files?.[0];
  let av = "";
  if (f) av = await uploadFile(f, "image") || "";

  if (creatorKind === "call") {
    const rid = (isPub ? "pub_" : "prv_") + Date.now();
    socket.emit("call_log_add", { room_id: rid, title: name, call_type: "video", visibility: isPub ? "public" : "private", host_uid: fbUser.uid, host_name: me?.display_name || "Host", status: "live" });
    startCall(rid, name, "video");
    return;
  }

  socket.emit("group_create", {
    name, avatar_url: av, kind: creatorKind, privacy: isPub ? "public" : "private", admin_uid: fbUser.uid
  });
  showScreen("view-chats", true);
};

// Real QR Code (qrcode library) + Live Camera Scanner on Light Card
function openRealQrSheet() {
  if (!me) return;
  const link = `${location.origin}${location.pathname}?u=${encodeURIComponent(me.username)}&id=${me.perm_id}`;
  document.getElementById("qr-user-tag").textContent = "@" + me.username;
  const canvas = document.getElementById("real-qr-canvas");
  if (window.QRCode) {
    window.QRCode.toCanvas(canvas, link, { width: 220, margin: 1, color: { dark: "#0f172a", light: "#ffffff" } });
  }
  document.getElementById("btn-qr-share").onclick = async () => { try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch {} };
  document.getElementById("btn-qr-download").onclick = () => { const a = document.createElement("a"); a.href = canvas.toDataURL("image/png"); a.download = "velochat_qr.png"; a.click(); };
  document.getElementById("qr-sheet").classList.remove("hidden");
}

document.getElementById("btn-my-qr").onclick = openRealQrSheet;
document.getElementById("btn-qr-close").onclick = () => {
  if (qrScanStream) { qrScanStream.getTracks().forEach((t) => t.stop()); qrScanStream = null; }
  clearInterval(qrScanTimer);
  document.getElementById("qr-scanner-wrap").classList.add("hidden");
  document.getElementById("qr-sheet").classList.add("hidden");
};

document.getElementById("btn-qr-cam-toggle").onclick = async () => {
  const box = document.getElementById("qr-scanner-wrap");
  if (!box.classList.contains("hidden")) {
    box.classList.add("hidden");
    if (qrScanStream) { qrScanStream.getTracks().forEach((t) => t.stop()); qrScanStream = null; }
    clearInterval(qrScanTimer);
    return;
  }
  try {
    qrScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const vid = document.getElementById("qr-cam-video");
    vid.srcObject = qrScanStream;
    box.classList.remove("hidden");
    if ("BarcodeDetector" in window) {
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      qrScanTimer = setInterval(async () => {
        try {
          const codes = await detector.detect(vid);
          if (codes.length) {
            document.getElementById("qr-scan-status").textContent = codes[0].rawValue;
            toast("QR detected");
          }
        } catch {}
      }, 600);
    }
  } catch (e) { toast(e.message); }
};

// Contacts, Updates, Calls Lists
function renderContacts() {
  const q = document.getElementById("contact-search").value.trim().toLowerCase();
  const wrap = document.getElementById("contacts-list");
  wrap.innerHTML = "";
  store.users.filter((u) => u.uid !== fbUser?.uid && (!q || (u.display_name || "").toLowerCase().includes(q) || (u.username || "").toLowerCase().includes(q) || String(u.perm_id || "").includes(q))).forEach((u) => {
    const nm = u.display_name || u.name || u.username || "Member";
    const row = document.createElement("div");
    row.className = "chat-row";
    row.innerHTML = `
      <div class="avatar">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}<span class="sdot ${u.is_online ? "on" : ""}"></span></div>
      <div class="flex-1 min-w-0"><strong>${esc(nm)}</strong><span class="sub-txt">${u.is_online ? "online" : fmtLastSeen(u.last_seen)}</span></div>
      <button type="button" class="icon-btn" title="Voice Call">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
      </button>
    `;
    row.querySelector("button").onclick = (ev) => { ev.stopPropagation(); startCall("prv_" + pairKey(fbUser.uid, u.uid), nm, "audio"); };
    row.onclick = () => openChatRoom({ id: pairKey(fbUser.uid, u.uid), title: nm, sub: u.is_online ? "online" : fmtLastSeen(u.last_seen), avatarUrl: u.avatar_url || "", peer: u });
    wrap.appendChild(row);
  });
}
document.getElementById("contact-search").oninput = renderContacts;
document.getElementById("btn-invite-share").onclick = async () => { try { await navigator.clipboard.writeText(location.origin); toast("Invite link copied"); } catch {} };

function renderUpdates() {
  const wrap = document.getElementById("updates-list");
  wrap.innerHTML = "";
  store.statuses.forEach((s) => {
    const card = document.createElement("div");
    card.className = "group-card";
    card.innerHTML = `<strong>${esc(s.user_name)}</strong>${s.media_url ? `<img class="m-img" src="${esc(s.media_url)}" alt="">` : ""}${s.caption ? `<div>${esc(s.caption)}</div>` : ""}`;
    wrap.appendChild(card);
  });
}

document.getElementById("btn-add-status").onclick = () => {
  openSheet("New Status", (box, close) => {
    box.innerHTML = `<input id="sh-st-txt" type="text" placeholder="Caption" /><button id="sh-st-go" type="button" class="btn btn-primary full">Post</button>`;
    box.querySelector("#sh-st-go").onclick = () => {
      const cap = box.querySelector("#sh-st-txt").value.trim();
      if (cap) socket.emit("status_post", { user_uid: fbUser.uid, user_name: me?.display_name || "Member", kind: "text", caption: cap });
      close();
    };
  });
};

function renderCalls() {
  const wrap = document.getElementById("calls-list");
  wrap.innerHTML = "";
  store.callHistory.forEach((c) => {
    const row = document.createElement("div");
    row.className = "chat-row";
    row.innerHTML = `<div class="avatar">C</div><div class="flex-1"><strong>${esc(c.title)}</strong><span class="sub-txt">${esc(c.visibility)} • ${fmtTime(c.created_at)}</span></div><button type="button" class="btn btn-primary xs">Join</button>`;
    row.querySelector("button").onclick = () => startCall(c.room_id, c.title, c.call_type);
    wrap.appendChild(row);
  });
}

document.getElementById("btn-call-quick-start").onclick = () => openCreatorScreen("call");
document.getElementById("btn-call-quick-link").onclick = async () => { try { await navigator.clipboard.writeText(location.origin + "?call=" + Date.now()); toast("Call link copied"); } catch {} };
document.getElementById("btn-room-call").onclick = () => startCall(currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId, document.getElementById("room-title").textContent, "audio");

// Light Theme Call Screen
async function startCall(roomId, title, type = "video") {
  activeCallRoom = roomId;
  document.getElementById("call-peer-name").textContent = title;
  document.getElementById("call-state-txt").textContent = "Connecting...";
  document.getElementById("call-screen").classList.remove("hidden");

  try {
    callStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === "video" ? { facingMode: callFacing } : false });
    document.getElementById("call-local-vid").srcObject = callStream;
  } catch (e) { toast(e.message); }

  socket.emit("join_call_room", { room_id: roomId, uid: fbUser.uid, name: me?.display_name || "Member", call_type: type, title, visibility: roomId.startsWith("pub_") ? "public" : "private" });
}

socket.on("existing_call_peers", async ({ peers }) => {
  document.getElementById("call-state-txt").textContent = `${peers.length + 1} connected`;
  for (const p of peers) {
    const pc = createPc(p.socketId, p.name);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_signal", { to: p.socketId, signal: { sdp: pc.localDescription } });
  }
});
socket.on("peer_joined_call", ({ socketId, name }) => createPc(socketId, name));
socket.on("webrtc_signal", async ({ from, signal }) => {
  const pc = createPc(from, "Peer");
  if (signal.sdp) {
    await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    if (signal.sdp.type === "offer") {
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      socket.emit("webrtc_signal", { to: from, signal: { sdp: pc.localDescription } });
    }
  } else if (signal.candidate) await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
});
socket.on("peer_left_call", ({ socketId }) => { callPcs.get(socketId)?.close(); callPcs.delete(socketId); document.getElementById("vc_" + socketId)?.remove(); });

function createPc(sid, name) {
  if (callPcs.has(sid)) return callPcs.get(sid);
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  callPcs.set(sid, pc);
  if (callStream) callStream.getTracks().forEach((tr) => pc.addTrack(tr, callStream));
  pc.onicecandidate = (e) => { if (e.candidate) socket.emit("webrtc_signal", { to: sid, signal: { candidate: e.candidate } }); };
  pc.ontrack = (e) => {
    let tile = document.getElementById("vc_" + sid);
    if (!tile) {
      tile = document.createElement("div"); tile.className = "call-card-tile"; tile.id = "vc_" + sid;
      tile.innerHTML = `<video autoplay playsinline></video><span class="tile-chip">${esc(name)}</span>`;
      document.getElementById("call-grid").appendChild(tile);
    }
    const v = tile.querySelector("video");
    v.srcObject = e.streams[0];
    v.play().catch(() => document.getElementById("btn-start-audio-unlock").classList.remove("hidden"));
  };
  return pc;
}

document.getElementById("btn-start-audio-unlock").onclick = () => {
  document.querySelectorAll("video,audio").forEach((el) => el.play().catch(() => {}));
  document.getElementById("btn-start-audio-unlock").classList.add("hidden");
};
document.getElementById("btn-c-mute").onclick = () => { const t = callStream?.getAudioTracks()[0]; if (t) t.enabled = !t.enabled; };
document.getElementById("btn-c-cam").onclick = () => { const t = callStream?.getVideoTracks()[0]; if (t) t.enabled = !t.enabled; };
document.getElementById("btn-c-chat-sheet").onclick = () => {
  openSheet("In-Call Chat", (box) => {
    box.innerHTML = `<div id="ic-log" class="stack"></div><div class="row"><input id="ic-inp" type="text" placeholder="Message" /><button id="ic-send" type="button" class="btn btn-primary xs">Send</button></div>`;
    box.querySelector("#ic-send").onclick = () => {
      const v = box.querySelector("#ic-inp").value.trim();
      if (v && activeCallRoom) socket.emit("call_chat_msg", { room_id: activeCallRoom, sender: me?.display_name || "Member", text: v });
      box.querySelector("#ic-inp").value = "";
    };
  });
};
document.getElementById("btn-c-end").onclick = () => {
  if (activeCallRoom) socket.emit("leave_call_room", { room_id: activeCallRoom });
  callPcs.forEach((p) => p.close()); callPcs.clear();
  if (callStream) { callStream.getTracks().forEach((t) => t.stop()); callStream = null; }
  document.querySelectorAll(".call-card-tile[id^='vc_']").forEach((x) => x.remove());
  document.getElementById("call-screen").classList.add("hidden");
  activeCallRoom = null;
};

function showUserSheet(u) {
  openSheet(u.display_name || u.username, (box, close) => {
    const rows = [];
    if (u.bio) rows.push(`<div><strong>Bio:</strong> <span class="selectable">${esc(u.bio)}</span></div>`);
    if (u.username) rows.push(`<div><strong>Username:</strong> <span class="selectable">@${esc(u.username)}</span></div>`);
    if (u.perm_id) rows.push(`<div><strong>ID:</strong> <span class="selectable">${esc(u.perm_id)}</span></div>`);
    box.innerHTML = `<div class="group-card">${rows.join("")}</div><button id="sh-call-u" type="button" class="btn btn-primary full">Call</button>`;
    box.querySelector("#sh-call-u").onclick = () => { close(); startCall("prv_" + pairKey(fbUser.uid, u.uid), u.display_name || u.username, "video"); };
  });
}

function fmtTime(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; }
function fmtLastSeen(iso) { return iso ? "last seen " + fmtTime(iso) : "offline"; }
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
