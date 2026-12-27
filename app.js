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

const RX_SET = [
  { key: "thumb", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>` },
  { key: "heart", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>` },
  { key: "star", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9"/></svg>` },
  { key: "check", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>` },
  { key: "bolt", svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>` }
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
  if (currentChatId && fbUser) socket.emit("chat_join", { chat_id: currentChatId, viewer_uid: fbUser.uid });
});
socket.on("disconnect", () => { if (fbUser) document.getElementById("conn-banner").classList.remove("hidden"); });
document.getElementById("btn-retry-conn").onclick = () => { socket.connect(); syncIdentity(); };
socket.on("app_toast", (m) => toast(m));

socket.on("profile_ready", (p) => {
  if (!p) return;
  me = p;
  rememberAccount(p);
  if (currentTab === "profile") renderProfile();
});

socket.on("app_state", (next) => {
  store = { ...store, ...next };
  renderFolders();
  renderChats();
  renderCalls();
  renderUpdates();
  renderContacts();
  if (currentTab === "profile") renderProfile();
  if (currentTab === "settings") renderSettings();
  if (currentPeer) {
    const fresh = store.users.find((u) => u.uid === currentPeer.uid);
    if (fresh) { currentPeer = fresh; document.getElementById("room-sub").textContent = fresh.is_online ? "online" : fmtLastSeen(fresh.last_seen); }
  }
});

function pairKey(a, b) { return [String(a), String(b)].sort().join("__"); }
function getMeta(cid) { return store.chatMeta.find((m) => m.owner_uid === fbUser?.uid && m.chat_id === cid) || {}; }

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

function renderChats() {
  if (!fbUser) return;
  const q = document.getElementById("chat-search").value.trim().toLowerCase();
  const all = getConversations();
  document.getElementById("archive-count").textContent = all.filter((c) => getMeta(c.id).archived).length;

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
  pill.textContent = totalUnread > 99 ? "99+" : totalUnread;
  pill.classList.toggle("hidden", totalUnread === 0);

  // Pinned first, then most recent message timestamp on top
  list.sort((a, b) => {
    const pinDiff = Number(Boolean(getMeta(b.id).pinned)) - Number(Boolean(getMeta(a.id).pinned));
    if (pinDiff !== 0) return pinDiff;
    const ta = getChatSummary(a.id).last_at ? new Date(getChatSummary(a.id).last_at).getTime() : 0;
    const tb = getChatSummary(b.id).last_at ? new Date(getChatSummary(b.id).last_at).getTime() : 0;
    return tb - ta;
  });

  const wrap = document.getElementById("chat-list");
  wrap.innerHTML = "";
  list.forEach((c) => {
    const m = getMeta(c.id);
    const sum = getChatSummary(c.id);
    const uCount = Number(sum.unread_count || 0) || (m.unread ? 1 : 0);
    const preview = m.draft ? ("Draft: " + m.draft) : (sum.last_text ? ((sum.last_sender_uid === fbUser.uid ? "You: " : "") + sum.last_text) : c.sub);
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
    wrap.appendChild(row);
  });
}

document.getElementById("chat-search").oninput = renderChats;
document.getElementById("btn-archived-toggle").onclick = () => { activeFolder = activeFolder === "archived" ? "all" : "archived"; renderChats(); };
document.getElementById("btn-open-saved").onclick = () => { if (fbUser) openChatRoom({ id: "saved_" + fbUser.uid, title: "Saved Messages", sub: "Notes", isSaved: true }); };
document.getElementById("btn-fab-new").onclick = () => { currentTab = "contacts"; document.querySelectorAll(".bnav").forEach((x) => x.classList.toggle("active", x.dataset.tab === "contacts")); openScreen("view-contacts", true); };
document.getElementById("btn-fab-cam").onclick = () => { if (fbUser) openChatRoom({ id: "saved_" + fbUser.uid, title: "Saved Messages", sub: "Notes", isSaved: true }); document.getElementById("chat-attach-input").click(); };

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
  syncMicSend();

  openScreen("view-chat-room", false);
  socket.emit("chat_join", { chat_id: conv.id, viewer_uid: fbUser.uid });
}

document.getElementById("btn-chat-back").onclick = () => {
  if (currentChatId && fbUser) {
    socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { draft: document.getElementById("chat-text-input").value } });
  }
  currentChatId = null; currentPeer = null;
  openScreen("view-" + currentTab, true);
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
      if (!store.chatSummaries) store.chatSummaries = {};
      store.chatSummaries[currentChatId] = {
        last_at: nowIso,
        last_text: txt.slice(0, 60),
        last_sender_uid: fbUser.uid,
        unread_count: 0
      };
      renderMessages();
      renderChats();
      const feedEl = document.getElementById("room-feed");
      if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;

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
  currentMessages = (messages || []).filter((m) => !(m.deleted_for || []).includes(fbUser?.uid));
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

function tickText(m) {
  if (m.sender_uid !== fbUser?.uid) return "";
  if (m.pending) {
    return `<span title="Sending" style="display:inline-flex;align-items:center;vertical-align:middle;opacity:0.78;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg></span>`;
  }
  if ((m.read_by || []).some((x) => x !== fbUser.uid)) {
    return `<span title="Seen" style="display:inline-flex;align-items:center;vertical-align:middle;color:#38bdf8;"><svg width="16" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L7 17l-5-5"/><path d="M22 10l-7.5 7.5L13 16"/></svg></span>`;
  }
  return `<span title="Sent" style="display:inline-flex;align-items:center;vertical-align:middle;opacity:0.82;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`;
}

function renderMessages() {
  const pin = currentMessages.find((m) => m.is_pinned);
  const pinBar = document.getElementById("room-pin-bar");
  if (pin) { pinBar.classList.remove("hidden"); pinBar.textContent = "Pinned: " + (pin.text || "Media"); }
  else pinBar.classList.add("hidden");

  const feed = document.getElementById("room-feed");
  feed.innerHTML = "";
  currentMessages.forEach((m) => {
    const mine = m.sender_uid === fbUser?.uid;
    const card = document.createElement("div");
    card.className = "msg-card" + (mine ? " mine" : "") + (searchMatches[searchCursor] === m.id ? " match" : "");
    card.dataset.mid = m.id;

    let mediaHtml = "";
    if (m.media_url && m.media_type === "image") mediaHtml = `<img class="m-img" src="${esc(m.media_url)}" alt="">`;
    else if (m.media_url && m.media_type === "video") mediaHtml = `<video class="m-img" src="${esc(m.media_url)}" controls playsinline></video>`;
    else if (m.media_url && m.media_type === "audio") mediaHtml = `<audio src="${esc(m.media_url)}" controls></audio>`;

    const rx = m.reactions || {};
    const rxHtml = Object.keys(rx).filter((k) => (rx[k] || []).length > 0).map((k) =>
      `<button type="button" class="rx-pill" data-k="${esc(k)}">${rxSvg(k)}<span>${rx[k].length}</span></button>`
    ).join("");

    card.innerHTML = `
      <div class="m-meta"><span>${mine ? "You" : esc(m.sender_name || "Guest")}${m.is_edited ? " • edited" : ""}</span><span>${fmtTime(m.created_at)} • ${tickText(m)}</span></div>
      ${m.reply_preview ? `<div class="sub-txt">${esc(m.reply_preview)}</div>` : ""}
      ${m.text ? `<div class="m-body selectable">${formatRich(m.text)}</div>` : ""}
      ${mediaHtml}
      ${rxHtml ? `<div class="m-rx">${rxHtml}</div>` : ""}
    `;

    card.querySelectorAll(".rx-pill").forEach((b) => {
      b.onclick = () => socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, react_key: b.dataset.k });
    });

    let t = null;
    card.addEventListener("touchstart", () => { t = setTimeout(() => openMsgActions(m), 400); }, { passive: true });
    card.addEventListener("touchend", () => clearTimeout(t));
    card.addEventListener("contextmenu", (ev) => { ev.preventDefault(); openMsgActions(m); });

    feed.appendChild(card);
  });
  feed.scrollTop = feed.scrollHeight;
}

function openMsgActions(m) {
  const mine = m.sender_uid === fbUser?.uid;
  openSheet("Message", (box, close) => {
    const rxRow = document.createElement("div");
    rxRow.className = "row";
    rxRow.style.justifyContent = "space-between";
    RX_SET.forEach((r) => {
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
    ["Video Call", () => startCall(currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId, document.getElementById("room-title").textContent, "video")],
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

document.getElementById("chat-attach-input").onchange = async (e) => {
  for (const f of Array.from(e.target.files || [])) {
    const mtype = f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "image";
    const url = await uploadFile(f, mtype === "image" ? "image" : "video");
    if (url) socket.emit("chat_send", { chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: me?.display_name || "Guest", text: "", media_url: url, media_type: mtype });
  }
  e.target.value = "";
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
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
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
  const rows = [
    { t: "Account", s: me ? `@${me.username}` : "Guest", cls: "c-blue", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`, fn: openEditView },
    { t: "Guest Sessions", s: `${known.length} saved`, cls: "c-teal", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/></svg>`, fn: () => openSheet("Guest Sessions", (box, close) => {
      known.forEach((a) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-soft full"; b.textContent = a.name; b.onclick = () => { close(); logoutGuestSession(); }; box.appendChild(b); });
    })},
    { t: "Privacy & Security", s: "Visibility & sessions", cls: "c-green", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`, fn: () => toast("Synced") },
    { t: "Notifications", s: "Alerts & sound", cls: "c-rose", svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/></svg>`, fn: () => toast("Synced") },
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

document.getElementById("btn-open-creator").onclick = () => {
  creatorKind = "group"; creatorPickedUids.clear();
  document.getElementById("creator-name").value = "";
  const box = document.getElementById("creator-members-box");
  box.innerHTML = "";
  store.users.filter((u) => u.uid !== fbUser?.uid).forEach((u, idx) => {
    if (idx > 0) box.insertAdjacentHTML("beforeend", `<div class="sep-line"></div>`);
    const row = document.createElement("div"); row.className = "switch-row";
    row.innerHTML = `<span>${esc(u.display_name || u.username)}</span><label class="switch"><input type="checkbox" data-u="${esc(u.uid)}" /><span class="slider"></span></label>`;
    row.querySelector("input").onchange = (ev) => { if (ev.target.checked) creatorPickedUids.add(u.uid); else creatorPickedUids.delete(u.uid); };
    box.appendChild(row);
  });
  openScreen("view-creator", false);
};
document.getElementById("btn-creator-back").onclick = () => openScreen("view-" + currentTab, true);
document.getElementById("creator-photo-circle").onclick = () => document.getElementById("creator-file").click();
document.querySelectorAll("#creator-type-seg .seg-btn").forEach((b) => {
  b.onclick = () => { creatorKind = b.dataset.val; document.querySelectorAll("#creator-type-seg .seg-btn").forEach((x) => x.classList.toggle("active", x === b)); };
});
document.getElementById("btn-creator-next").onclick = async () => {
  const name = document.getElementById("creator-name").value.trim() || "Room";
  const isPub = document.getElementById("creator-public-switch").checked;
  const f = document.getElementById("creator-file").files?.[0];
  const av = f ? (await uploadFile(f, "image") || "") : "";
  if (creatorKind === "call") {
    const rid = (isPub ? "pub_" : "prv_") + Date.now();
    socket.emit("call_log_add", { room_id: rid, title: name, call_type: "video", visibility: isPub ? "public" : "private", host_uid: fbUser.uid, host_name: me?.display_name || "Guest", status: "live" });
    startCall(rid, name, "video");
    return;
  }
  socket.emit("group_create", { name, avatar_url: av, kind: creatorKind, privacy: isPub ? "public" : "private", admin_uid: fbUser.uid, members: Array.from(creatorPickedUids) });
  openScreen("view-chats", true);
};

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

function renderContacts() {
  const q = document.getElementById("contact-search").value.trim().toLowerCase();
  const wrap = document.getElementById("contacts-list"); wrap.innerHTML = "";
  store.users.filter((u) => u.uid !== fbUser?.uid && (!q || (u.display_name || "").toLowerCase().includes(q) || (u.username || "").toLowerCase().includes(q) || String(u.perm_id || "").includes(q))).forEach((u) => {
    const nm = u.display_name || u.name || u.username || "Member";
    const row = document.createElement("div"); row.className = "chat-row";
    row.innerHTML = `<div class="avatar">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="">` : esc(nm[0].toUpperCase())}<span class="sdot ${u.is_online ? "on" : ""}"></span></div><div class="flex-1 min-w-0"><strong>${esc(nm)}</strong><span class="sub-txt">${u.is_online ? "online" : fmtLastSeen(u.last_seen)}</span></div>`;
    row.onclick = () => openChatRoom({ id: pairKey(fbUser.uid, u.uid), title: nm, sub: u.is_online ? "online" : fmtLastSeen(u.last_seen), avatarUrl: u.avatar_url || "", peer: u });
    wrap.appendChild(row);
  });
}
document.getElementById("contact-search").oninput = renderContacts;
document.getElementById("btn-invite-share").onclick = async () => { try { await navigator.clipboard.writeText(location.origin); toast("Copied"); } catch {} };

function renderUpdates() {
  const wrap = document.getElementById("updates-list"); wrap.innerHTML = "";
  store.statuses.forEach((s) => {
    const c = document.createElement("div"); c.className = "group-card";
    c.innerHTML = `<strong>${esc(s.user_name)}</strong>${s.media_url ? `<img class="m-img" src="${esc(s.media_url)}" alt="">` : ""}${s.caption ? `<div>${esc(s.caption)}</div>` : ""}`;
    wrap.appendChild(c);
  });
}
document.getElementById("btn-add-status").onclick = () => {
  openSheet("Status", (box, close) => {
    box.innerHTML = `<input id="s_in" type="text" placeholder="Name" /><button id="s_go" type="button" class="btn btn-primary full">Post</button>`;
    box.querySelector("#s_go").onclick = () => { const v = box.querySelector("#s_in").value.trim(); if (v) socket.emit("status_post", { user_uid: fbUser.uid, user_name: me?.display_name || "Guest", kind: "text", caption: v }); close(); };
  });
};

function renderCalls() {
  const wrap = document.getElementById("calls-list"); wrap.innerHTML = "";
  store.callHistory.forEach((c) => {
    const r = document.createElement("div"); r.className = "chat-row";
    r.innerHTML = `<div class="avatar">C</div><div class="flex-1"><strong>${esc(c.title)}</strong><span class="sub-txt">${esc(c.visibility)} • ${fmtTime(c.created_at)}</span></div><button type="button" class="btn btn-primary xs">Join</button>`;
    r.querySelector("button").onclick = () => startCall(c.room_id, c.title, c.call_type);
    wrap.appendChild(r);
  });
}
document.getElementById("btn-call-quick-start").onclick = () => document.getElementById("btn-open-creator").click();
document.getElementById("btn-call-quick-link").onclick = async () => { try { await navigator.clipboard.writeText(location.origin); toast("Copied"); } catch {} };
document.getElementById("btn-room-call").onclick = () => startCall(currentPeer ? "prv_" + pairKey(fbUser.uid, currentPeer.uid) : "pub_" + currentChatId, document.getElementById("room-title").textContent, "audio");

async function startCall(roomId, title, type = "video") {
  activeCallId = roomId;
  document.getElementById("call-title").textContent = title;
  document.getElementById("call-state-txt").textContent = "Connecting...";
  document.getElementById("call-screen").classList.remove("hidden");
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
        const el = track.attach();
        if (track.kind === "audio") { document.body.appendChild(el); el.play().catch(() => document.getElementById("btn-start-audio-unlock").classList.remove("hidden")); }
        else { const t = document.createElement("div"); t.className = "call-card-tile"; t.appendChild(el); document.getElementById("call-grid").appendChild(t); }
      });
      await lkRoom.connect(data.url, data.token);
      if (callStream) for (const tr of callStream.getTracks()) await lkRoom.localParticipant.publishTrack(tr);
      document.getElementById("call-state-txt").textContent = "LiveKit Connected";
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
  document.getElementById("call-state-txt").textContent = `${peers.length + 1} connected`;
  for (const p of peers) {
    const pc = ensurePc(p.socketId, p.name);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_signal", { to: p.socketId, signal: { sdp: pc.localDescription } });
  }
});
socket.on("peer_joined_call", ({ socketId, name }) => ensurePc(socketId, name));
socket.on("webrtc_signal", async ({ from, signal }) => {
  const pc = ensurePc(from, "Peer");
  if (signal.sdp) { await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp)); if (signal.sdp.type === "offer") { const ans = await pc.createAnswer(); await pc.setLocalDescription(ans); socket.emit("webrtc_signal", { to: from, signal: { sdp: pc.localDescription } }); } }
  else if (signal.candidate) await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
});
socket.on("peer_left_call", ({ socketId }) => { callPcs.get(socketId)?.close(); callPcs.delete(socketId); document.getElementById("ct_" + socketId)?.remove(); });

function ensurePc(sid, name) {
  if (callPcs.has(sid)) return callPcs.get(sid);
  const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  callPcs.set(sid, pc);
  if (callStream) callStream.getTracks().forEach((tr) => pc.addTrack(tr, callStream));
  pc.onicecandidate = (e) => { if (e.candidate) socket.emit("webrtc_signal", { to: sid, signal: { candidate: e.candidate } }); };
  pc.ontrack = (e) => {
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
    box.querySelector("#ps_call_btn").onclick = () => { close(); startCall("prv_" + pairKey(fbUser.uid, u.uid), u.display_name || u.username, "video"); };
  });
}

function fmtTime(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; }
function fmtLastSeen(iso) { return iso ? "last seen " + fmtTime(iso) : "offline"; }
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
