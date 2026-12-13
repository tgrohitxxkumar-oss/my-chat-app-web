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
let myProfile = null;
let allUsers = [];
let friendships = [];
let blocks = [];
let favourites = [];
let groups = [];
let chatMeta = [];

let activeFolder = "all";
let currentChatId = null;
let currentChatTitle = "";
let currentChatSub = "";
let currentMessages = [];
let selectedMsgIds = new Set();

let replyTarget = null;
let editTarget = null;
let forwardTarget = null;
let lastDeletedBackup = null;
let silentMode = false;

let cropImg = null;
let cropDataUrl = "";
let removeAvFlag = false;

const SESSION_KEY = "pulse_sid_p3";
function getSid() {
  let s = localStorage.getItem(SESSION_KEY);
  if (!s) { s = "s_" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem(SESSION_KEY, s); }
  return s;
}

const authScreen = document.getElementById("auth-screen");
const appScreen = document.getElementById("app-screen");
const viewChats = document.getElementById("view-chats");
const viewRoom = document.getElementById("view-room");
const msgsFeed = document.getElementById("messages-feed");
const msgInput = document.getElementById("msg-input");

function notify(msg) {
  const bar = document.getElementById("toast-bar");
  bar.textContent = msg;
  bar.classList.remove("hidden");
  clearTimeout(notify._t);
  notify._t = setTimeout(() => bar.classList.add("hidden"), 2500);
}

function registerSession() {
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

// Auth Handlers
document.getElementById("btn-google").onclick = async () => {
  try { await signInWithPopup(auth, googleProvider); }
  catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-guest").onclick = async () => {
  try { await signInAnonymously(auth); }
  catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-login").onclick = async () => {
  try { await signInWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value); }
  catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-signup").onclick = async () => {
  const em = document.getElementById("auth-email").value.trim();
  const pw = document.getElementById("auth-pass").value;
  try {
    const c = await createUserWithEmailAndPassword(auth, em, pw);
    if (c.user) await sendEmailVerification(c.user);
    document.getElementById("auth-msg").textContent = "Account created. Verification email sent.";
  } catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-reset-pass").onclick = async () => {
  const em = document.getElementById("auth-email").value.trim();
  if (!em) return;
  try { await sendPasswordResetEmail(auth, em); document.getElementById("auth-msg").textContent = "Reset link sent."; }
  catch (e) { document.getElementById("auth-msg").textContent = e.message; }
};
document.getElementById("btn-upgrade-google").onclick = async () => {
  if (!fbUser?.isAnonymous) return;
  try {
    const res = await linkWithPopup(fbUser, googleProvider);
    fbUser = res.user;
    document.getElementById("guest-banner").classList.add("hidden");
    registerSession();
  } catch (e) { notify(e.message); }
};
document.getElementById("btn-logout").onclick = () => signOut(auth);

onAuthStateChanged(auth, (u) => {
  fbUser = u;
  if (u) {
    authScreen.classList.add("hidden");
    appScreen.classList.remove("hidden");
    document.getElementById("guest-banner").classList.toggle("hidden", !u.isAnonymous);
    if (socket.connected) {
      document.getElementById("conn-banner").classList.add("hidden");
      registerSession();
    } else {
      document.getElementById("conn-banner").classList.remove("hidden");
    }
  } else {
    myProfile = null;
    appScreen.classList.add("hidden");
    authScreen.classList.remove("hidden");
  }
});

socket.on("connect", () => {
  document.getElementById("conn-banner").classList.add("hidden");
  registerSession();
  if (currentChatId && fbUser) {
    socket.emit("chat_join", { chat_id: currentChatId, viewer_uid: fbUser.uid });
  }
});
socket.on("disconnect", () => {
  if (fbUser) {
    document.getElementById("conn-banner").classList.remove("hidden");
    document.getElementById("conn-text").textContent = "Disconnected. Reconnecting...";
  }
});
document.getElementById("btn-retry-conn").onclick = () => { socket.connect(); registerSession(); };
socket.on("contact_feedback", (m) => notify(m));

socket.on("profile_ready", (p) => {
  if (!p) return;
  myProfile = p;
  const n = p.display_name || p.name || p.username || "Member";
  document.getElementById("me-header-sub").textContent = `${n} • @${p.username} • ID ${p.perm_id}`;
  renderProfileSheet();
});

socket.on("contacts_state", (st) => {
  allUsers = st.users || [];
  friendships = st.friendships || [];
  blocks = st.blocks || [];
  favourites = st.favourites || [];
  groups = st.groups || [];
  chatMeta = st.chatMeta || [];
  renderChatList();
});

function pairKey(a, b) { return [String(a), String(b)].sort().join("__"); }
function getMeta(chatId) {
  return chatMeta.find((m) => m.owner_uid === fbUser?.uid && m.chat_id === chatId) || {};
}

function buildChatEntries() {
  if (!fbUser) return [];
  const entries = [];

  entries.push({
    chatId: "saved_" + fbUser.uid,
    title: "Saved Messages",
    sub: "Personal notes & bookmarks",
    avatarText: "S",
    online: true,
    isFriend: true,
    raw: null
  });

  entries.push({
    chatId: "global",
    title: "Global Community",
    sub: `${allUsers.length} members`,
    avatarText: "G",
    online: false,
    isFriend: false,
    raw: null
  });

  allUsers.filter((u) => u.uid !== fbUser.uid).forEach((u) => {
    const rel = friendships.find((f) => f.pair_key === pairKey(fbUser.uid, u.uid));
    const nm = u.display_name || u.name || u.username || "Member";
    entries.push({
      chatId: pairKey(fbUser.uid, u.uid),
      title: nm,
      sub: `${u.is_online ? "Online" : "Offline"} • @${u.username} • ID ${u.perm_id}`,
      avatarText: nm[0].toUpperCase(),
      avatarUrl: u.avatar_url || "",
      online: Boolean(u.is_online),
      isFriend: rel?.status === "accepted",
      raw: u
    });
  });

  groups.forEach((g) => {
    entries.push({
      chatId: g.id,
      title: g.name,
      sub: `${g.privacy.toUpperCase()} • ${(g.members || []).length} members`,
      avatarText: (g.name || "G")[0].toUpperCase(),
      online: false,
      isFriend: false,
      raw: g
    });
  });

  return entries;
}

function renderChatList() {
  const q = document.getElementById("global-search-input").value.trim().toLowerCase();
  const listEl = document.getElementById("chat-list-container");
  listEl.innerHTML = "";

  const items = buildChatEntries().filter((it) => {
    const meta = getMeta(it.chatId);
    if (activeFolder === "unread" && !meta.unread) return false;
    if (activeFolder === "friends" && !it.isFriend) return false;
    if (activeFolder === "archived" && !meta.archived) return false;
    if (activeFolder === "hidden" && !meta.hidden) return false;
    if (activeFolder !== "hidden" && meta.hidden) return false;
    if (activeFolder !== "archived" && meta.archived) return false;

    if (!q) return true;
    return it.title.toLowerCase().includes(q) || it.sub.toLowerCase().includes(q) || (meta.draft || "").toLowerCase().includes(q);
  });

  items.sort((a, b) => Number(Boolean(getMeta(b.chatId).pinned)) - Number(Boolean(getMeta(a.chatId).pinned)));

  if (!items.length) {
    listEl.innerHTML = `<div class="chat-row"><div class="chat-row-main"><span class="muted-xs">No chats in this view.</span></div></div>`;
    return;
  }

  items.forEach((it) => {
    const meta = getMeta(it.chatId);
    const row = document.createElement("div");
    row.className = "chat-row";
    const av = document.createElement("div");
    av.className = "avatar";
    av.innerHTML = (it.avatarUrl ? `<img src="${esc(it.avatarUrl)}" alt="">` : esc(it.avatarText)) + (it.online ? `<span class="sdot on"></span>` : "");

    const main = document.createElement("div");
    main.className = "chat-row-main";
    const preview = meta.draft ? `Draft: ${meta.draft}` : it.sub;
    main.innerHTML = `
      <div class="chat-row-top">
        <strong>${esc(it.title)}</strong>
        <span class="badge-pill">${meta.pinned ? "Pinned" : meta.muted ? "Muted" : meta.unread ? "Unread" : "Chat"}</span>
      </div>
      <div class="chat-row-sub">${esc(preview)}</div>
    `;

    row.appendChild(av);
    row.appendChild(main);
    row.onclick = () => {
      if (meta.locked) {
        const pin = prompt("Enter chat lock PIN (any 4+ chars to unlock):");
        if (!pin || pin.length < 4) return;
      }
      if (meta.unread) {
        socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: it.chatId, patch: { unread: false } });
      }
      openRoom(it.chatId, it.title, it.sub, meta.draft || "");
    };
    listEl.appendChild(row);
  });
}

document.getElementById("global-search-input").oninput = renderChatList;

document.querySelectorAll(".fchip").forEach((ch) => {
  ch.onclick = () => {
    document.querySelectorAll(".fchip").forEach((x) => x.classList.remove("active"));
    ch.classList.add("active");
    activeFolder = ch.dataset.folder;
    renderChatList();
  };
});

document.getElementById("btn-saved-msgs").onclick = () => {
  if (!fbUser) return;
  openRoom("saved_" + fbUser.uid, "Saved Messages", "Personal notes & bookmarks", getMeta("saved_" + fbUser.uid).draft || "");
};

function openRoom(chatId, title, sub, draftText) {
  currentChatId = chatId;
  currentChatTitle = title;
  currentChatSub = sub;
  selectedMsgIds.clear();
  updateMultiBar();
  replyTarget = null;
  editTarget = null;
  document.getElementById("composer-context").classList.add("hidden");

  document.getElementById("room-title").textContent = title;
  document.getElementById("room-sub").textContent = sub;
  document.getElementById("room-av").textContent = (title || "C")[0].toUpperCase();
  msgInput.value = draftText || "";

  viewChats.classList.add("hidden");
  document.getElementById("bottom-nav").classList.add("hidden");
  viewRoom.classList.remove("hidden");

  socket.emit("chat_join", { chat_id: chatId, viewer_uid: fbUser.uid });
}

document.getElementById("btn-room-back").onclick = () => {
  if (currentChatId && fbUser) {
    socket.emit("chat_meta_update", {
      owner_uid: fbUser.uid,
      chat_id: currentChatId,
      patch: { draft: msgInput.value }
    });
  }
  currentChatId = null;
  viewRoom.classList.add("hidden");
  viewChats.classList.remove("hidden");
  document.getElementById("bottom-nav").classList.remove("hidden");
};

// Messages Sync & Rendering
socket.on("chat_messages_sync", ({ chatId, messages }) => {
  if (chatId !== currentChatId) return;
  currentMessages = (messages || []).filter((m) => !(m.deleted_for || []).includes(fbUser?.uid));
  renderMessages();
});

socket.on("chat_activity", ({ chat_id, sender_name, mode, active }) => {
  if (chat_id !== currentChatId) return;
  document.getElementById("room-sub").textContent = active
    ? `${sender_name} is ${mode === "recording" ? "recording audio" : "typing"}...`
    : currentChatSub;
});

function formatRichText(raw) {
  let s = esc(raw || "");
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*(.+?)\*/g, "<em>$1</em>");
  s = s.replace(/`([^`]+?)`/g, "<code>$1</code>");
  s = s.replace(/\|\|(.+?)\|\|/g, `<span class="spoiler" onclick="this.classList.toggle('revealed')">$1</span>`);
  s = s.replace(/(@[a-zA-Z0-9_]+|@everyone|#[a-zA-Z0-9_]+)/g, "<strong>$1</strong>");
  s = s.replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" target="_blank" rel="noopener">$1</a>`);
  return s;
}

function tickLabel(m) {
  if (m.sender_uid !== fbUser?.uid) return "";
  if ((m.read_by || []).some((id) => id !== fbUser.uid)) return "Read";
  if ((m.delivered_to || []).some((id) => id !== fbUser.uid)) return "Delivered";
  return "Sent";
}

function renderMessages() {
  const q = document.getElementById("inchat-q").value.trim().toLowerCase();
  const kind = document.getElementById("inchat-kind").value;
  const dateVal = document.getElementById("inchat-date").value;

  const pinned = currentMessages.find((m) => m.is_pinned);
  const pinBar = document.getElementById("pinned-banner");
  if (pinned) {
    pinBar.classList.remove("hidden");
    document.getElementById("pinned-text").textContent = "Pinned: " + (pinned.text || "Shared item");
  } else {
    pinBar.classList.add("hidden");
  }

  const list = currentMessages.filter((m) => {
    if (kind === "link" && !/https?:\/\//i.test(m.text || "")) return false;
    if (kind === "poll" && !m.poll_data) return false;
    if (kind === "checklist" && !m.checklist_data) return false;
    if (kind === "event" && !m.event_data) return false;
    if (dateVal && !String(m.created_at || "").startsWith(dateVal)) return false;
    if (!q) return true;
    return (m.text || "").toLowerCase().includes(q) || (m.sender_name || "").toLowerCase().includes(q);
  });

  msgsFeed.innerHTML = "";
  list.forEach((m) => {
    const mine = m.sender_uid === fbUser?.uid;
    const card = document.createElement("div");
    card.className = "bubble" + (mine ? " mine" : "");

    let extraHtml = "";
    if (m.view_once && !(m.viewed_by || []).includes(fbUser.uid)) {
      extraHtml += `<button class="btn btn-soft sm vo-open" type="button">Open View-Once</button>`;
    } else if (m.view_once) {
      extraHtml += `<span class="muted-xs">View-Once opened</span>`;
    }

    if (m.poll_data) {
      const opts = m.poll_data.options || [];
      extraHtml += `<div class="info-card"><strong>${esc(m.poll_data.question)}</strong>` +
        opts.map((o, idx) => `<button class="btn btn-soft sm vote-btn" data-idx="${idx}" type="button">${esc(o.label)} (${(o.voters || []).length})</button>`).join("") +
        `</div>`;
    }

    if (m.checklist_data) {
      const items = m.checklist_data.items || [];
      extraHtml += `<div class="info-card"><strong>${esc(m.checklist_data.title || "Checklist")}</strong>` +
        items.map((it, idx) => `<button class="btn btn-soft sm chk-btn" data-idx="${idx}" type="button">${it.done ? "[x]" : "[ ]"} ${esc(it.label)}</button>`).join("") +
        `</div>`;
    }

    if (m.event_data) {
      extraHtml += `<div class="info-card"><strong>Event: ${esc(m.event_data.title)}</strong><span class="muted-xs">${esc(m.event_data.time || "")}</span></div>`;
    }

    const rxObj = m.reactions || {};
    const rxHtml = Object.keys(rxObj).filter((k) => (rxObj[k] || []).length > 0).map((k) =>
      `<button class="rx-tag" data-rx="${esc(k)}" type="button">${esc(k)} ${rxObj[k].length}</button>`
    ).join("");

    card.innerHTML = `
      <div class="b-head">
        <span>${mine ? "You" : esc(m.sender_name || "Member")}${m.forward_from ? " • Forwarded" : ""}${m.is_edited ? " • Edited" : ""}</span>
        <span>${fmtTime(m.created_at)}</span>
      </div>
      ${m.reply_preview ? `<div class="b-quote">${esc(m.reply_preview)}</div>` : ""}
      <div class="b-text">${formatRichText(m.text)}</div>
      ${extraHtml}
      ${rxHtml ? `<div class="b-reacts">${rxHtml}</div>` : ""}
      <div class="b-foot">
        <span>${esc(tickLabel(m))}</span>
        <div class="b-tools">
          <button class="pill-btn act-sel" type="button">${selectedMsgIds.has(m.id) ? "Selected" : "Select"}</button>
          <button class="pill-btn act-rep" type="button">Reply</button>
          <button class="pill-btn act-fwd" type="button">Forward</button>
          <button class="pill-btn act-cpy" type="button">Copy</button>
          <button class="pill-btn act-rx" type="button">Like</button>
          <button class="pill-btn act-pin" type="button">${m.is_pinned ? "Unpin" : "Pin"}</button>
          <button class="pill-btn act-star" type="button">${(m.starred_by || []).includes(fbUser.uid) ? "Starred" : "Star"}</button>
          <button class="pill-btn act-tr" type="button">Translate</button>
          ${mine && !m.is_deleted ? `<button class="pill-btn act-edit" type="button">Edit</button>` : ""}
          <button class="pill-btn act-del-me" type="button">Del Me</button>
          ${mine && !m.is_deleted ? `<button class="pill-btn act-del-all" type="button">Del All</button>` : ""}
          ${!mine ? `<button class="pill-btn act-rep-msg" type="button">Report</button>` : ""}
        </div>
      </div>
    `;

    card.querySelector(".vo-open")?.addEventListener("click", () => {
      socket.emit("msg_view_once_open", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid });
    });

    card.querySelectorAll(".vote-btn").forEach((b) => {
      b.onclick = () => socket.emit("poll_vote", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, option_idx: b.dataset.idx });
    });

    card.querySelectorAll(".chk-btn").forEach((b) => {
      b.onclick = () => socket.emit("checklist_toggle", { message_id: m.id, chat_id: currentChatId, item_idx: b.dataset.idx });
    });

    card.querySelectorAll(".rx-tag").forEach((b) => {
      b.onclick = () => socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, emoji_code: b.dataset.rx });
    });

    card.querySelector(".act-sel").onclick = () => {
      if (selectedMsgIds.has(m.id)) selectedMsgIds.delete(m.id);
      else selectedMsgIds.add(m.id);
      updateMultiBar();
      renderMessages();
    };

    card.querySelector(".act-rep").onclick = () => {
      editTarget = null;
      replyTarget = { id: m.id, preview: m.text || "Message" };
      document.getElementById("ctx-text").textContent = "Replying to: " + replyTarget.preview;
      document.getElementById("composer-context").classList.remove("hidden");
      msgInput.focus();
    };

    card.querySelector(".act-fwd").onclick = () => {
      forwardTarget = { text: m.text || "", from: m.sender_name || "Member" };
      notify("Forward ready. Open any chat and tap Send or pick Saved.");
    };

    card.querySelector(".act-cpy").onclick = async () => {
      try { await navigator.clipboard.writeText(m.text || ""); notify("Copied."); }
      catch { notify("Select text manually to copy."); }
    };

    card.querySelector(".act-rx").onclick = () => {
      socket.emit("msg_react", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, emoji_code: "UPVOTE" });
    };

    card.querySelector(".act-pin").onclick = () => socket.emit("msg_pin", { message_id: m.id, chat_id: currentChatId });
    card.querySelector(".act-star").onclick = () => socket.emit("msg_star", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid });

    card.querySelector(".act-tr").onclick = () => {
      const txtEl = card.querySelector(".b-text");
      txtEl.insertAdjacentHTML("beforeend", `<div class="muted-xs">[EN]: ${esc(m.text || "")}</div>`);
    };

    card.querySelector(".act-edit")?.addEventListener("click", () => {
      replyTarget = null;
      editTarget = m;
      msgInput.value = m.text || "";
      document.getElementById("ctx-text").textContent = "Editing message";
      document.getElementById("composer-context").classList.remove("hidden");
      msgInput.focus();
    });

    card.querySelector(".act-del-me").onclick = () => {
      lastDeletedBackup = { message_id: m.id, chat_id: currentChatId, prev_text: m.text, prev_deleted: m.is_deleted };
      socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "me" });
      notify("Deleted for you. Tap context bar to undo.");
      document.getElementById("ctx-text").textContent = "Deleted. Click X or Send after Undo";
    };

    card.querySelector(".act-del-all")?.addEventListener("click", () => {
      lastDeletedBackup = { message_id: m.id, chat_id: currentChatId, prev_text: m.text, prev_deleted: m.is_deleted };
      socket.emit("msg_delete", { message_id: m.id, chat_id: currentChatId, uid: fbUser.uid, scope: "everyone" });
      notify("Deleted for everyone.");
    });

    card.querySelector(".act-rep-msg")?.addEventListener("click", () => {
      const rsn = prompt("Reason to report message:") || "Spam";
      socket.emit("msg_report", { message_id: m.id, chat_id: currentChatId, reporter_uid: fbUser.uid, reason: rsn });
    });

    msgsFeed.appendChild(card);
  });
  msgsFeed.scrollTop = msgsFeed.scrollHeight;
}

function updateMultiBar() {
  const bar = document.getElementById("multi-bar");
  if (selectedMsgIds.size > 0) {
    bar.classList.remove("hidden");
    document.getElementById("multi-cnt").textContent = `${selectedMsgIds.size} selected`;
  } else {
    bar.classList.add("hidden");
  }
}

document.getElementById("btn-bulk-delete").onclick = () => {
  selectedMsgIds.forEach((id) => socket.emit("msg_delete", { message_id: id, chat_id: currentChatId, uid: fbUser.uid, scope: "me" }));
  selectedMsgIds.clear();
  updateMultiBar();
};
document.getElementById("btn-bulk-clear").onclick = () => { selectedMsgIds.clear(); updateMultiBar(); renderMessages(); };

document.getElementById("btn-inchat-search").onclick = () => document.getElementById("inchat-search-bar").classList.toggle("hidden");
document.getElementById("inchat-q").oninput = renderMessages;
document.getElementById("inchat-kind").onchange = renderMessages;
document.getElementById("inchat-date").onchange = renderMessages;

document.getElementById("btn-toggle-extras").onclick = () => document.getElementById("extras-drawer").classList.toggle("hidden");
document.getElementById("btn-opt-silent").onclick = (e) => {
  silentMode = !silentMode;
  e.currentTarget.classList.toggle("active", silentMode);
};

document.getElementById("btn-clear-ctx").onclick = () => {
  if (lastDeletedBackup) {
    socket.emit("msg_restore", { ...lastDeletedBackup, uid: fbUser.uid });
    lastDeletedBackup = null;
  }
  replyTarget = null;
  editTarget = null;
  forwardTarget = null;
  document.getElementById("composer-context").classList.add("hidden");
};

msgInput.oninput = () => {
  if (!currentChatId || !myProfile) return;
  socket.emit("chat_activity", { chat_id: currentChatId, sender_name: myProfile.display_name || myProfile.username, mode: "typing", active: true });
  clearTimeout(msgInput._t);
  msgInput._t = setTimeout(() => {
    socket.emit("chat_activity", { chat_id: currentChatId, sender_name: myProfile.display_name || myProfile.username, mode: "typing", active: false });
  }, 1200);
};

function submitComposer() {
  if (!currentChatId || !fbUser) return;
  const txt = msgInput.value.trim();

  if (editTarget) {
    if (!txt) return;
    socket.emit("msg_edit", { message_id: editTarget.id, chat_id: currentChatId, uid: fbUser.uid, text: txt });
    editTarget = null;
    msgInput.value = "";
    document.getElementById("composer-context").classList.add("hidden");
    return;
  }

  const payloadText = txt || (forwardTarget ? forwardTarget.text : "");
  if (!payloadText) return;

  socket.emit("chat_send", {
    chat_id: currentChatId,
    sender_uid: fbUser.uid,
    sender_name: myProfile?.display_name || myProfile?.username || "Member",
    text: payloadText,
    reply_to_id: replyTarget?.id || null,
    reply_preview: replyTarget?.preview || null,
    forward_from: forwardTarget?.from || null,
    silent: silentMode,
    disappear_sec: Number(document.getElementById("opt-disappear").value || 0),
    schedule_delay_sec: Number(document.getElementById("opt-schedule").value || 0)
  });

  msgInput.value = "";
  replyTarget = null;
  forwardTarget = null;
  lastDeletedBackup = null;
  document.getElementById("composer-context").classList.add("hidden");
}

document.getElementById("btn-send-msg").onclick = submitComposer;
msgInput.onkeydown = (e) => { if (e.key === "Enter") submitComposer(); };

// Builder Modal (Poll / Checklist / Event)
let builderMode = null;
document.getElementById("btn-open-poll").onclick = () => {
  builderMode = "poll";
  document.getElementById("builder-title").textContent = "Create Poll";
  document.getElementById("builder-body").innerHTML = `
    <input id="b-q" type="text" placeholder="Question" />
    <input id="b-o1" type="text" placeholder="Option 1" />
    <input id="b-o2" type="text" placeholder="Option 2" />
  `;
  document.getElementById("builder-modal").classList.remove("hidden");
};
document.getElementById("btn-open-check").onclick = () => {
  builderMode = "checklist";
  document.getElementById("builder-title").textContent = "Create Checklist";
  document.getElementById("builder-body").innerHTML = `
    <input id="b-ctitle" type="text" placeholder="Checklist title" />
    <input id="b-citems" type="text" placeholder="Items separated by comma" />
  `;
  document.getElementById("builder-modal").classList.remove("hidden");
};
document.getElementById("btn-open-event").onclick = () => {
  builderMode = "event";
  document.getElementById("builder-title").textContent = "Create Event";
  document.getElementById("builder-body").innerHTML = `
    <input id="b-etitle" type="text" placeholder="Event title" />
    <input id="b-etime" type="datetime-local" />
  `;
  document.getElementById("builder-modal").classList.remove("hidden");
};
document.getElementById("close-builder").onclick = () => document.getElementById("builder-modal").classList.add("hidden");

document.getElementById("builder-submit").onclick = () => {
  if (!currentChatId || !fbUser) return;
  if (builderMode === "poll") {
    const q = document.getElementById("b-q").value.trim();
    const o1 = document.getElementById("b-o1").value.trim() || "Yes";
    const o2 = document.getElementById("b-o2").value.trim() || "No";
    if (!q) return;
    socket.emit("chat_send", {
      chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: myProfile?.display_name || "Member",
      text: q, poll_data: { question: q, options: [{ label: o1, voters: [] }, { label: o2, voters: [] }] }
    });
  } else if (builderMode === "checklist") {
    const title = document.getElementById("b-ctitle").value.trim() || "Checklist";
    const items = (document.getElementById("b-citems").value || "Item 1,Item 2").split(",").map((x) => ({ label: x.trim(), done: false })).filter((x) => x.label);
    socket.emit("chat_send", {
      chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: myProfile?.display_name || "Member",
      text: title, checklist_data: { title, items }
    });
  } else if (builderMode === "event") {
    const title = document.getElementById("b-etitle").value.trim() || "Event";
    const time = document.getElementById("b-etime").value || "";
    socket.emit("chat_send", {
      chat_id: currentChatId, sender_uid: fbUser.uid, sender_name: myProfile?.display_name || "Member",
      text: `${title} (${time})`, event_data: { title, time }
    });
  }
  document.getElementById("builder-modal").classList.add("hidden");
};

// Chat Options Menu
document.getElementById("btn-room-menu").onclick = () => {
  if (!currentChatId || !fbUser) return;
  const meta = getMeta(currentChatId);
  const box = document.getElementById("chat-actions-list");
  box.innerHTML = "";

  const addAct = (label, fn) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-soft full";
    b.textContent = label;
    b.onclick = () => { fn(); document.getElementById("chat-actions-modal").classList.add("hidden"); };
    box.appendChild(b);
  };

  addAct(meta.pinned ? "Unpin Chat" : "Pin Chat", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { pinned: !meta.pinned } }));
  addAct(meta.muted ? "Unmute Chat" : "Mute Chat", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { muted: !meta.muted } }));
  addAct(meta.archived ? "Unarchive Chat" : "Archive Chat", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { archived: !meta.archived } }));
  addAct("Mark Unread", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { unread: true } }));
  addAct(meta.locked ? "Unlock Chat" : "Lock Chat", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { locked: !meta.locked } }));
  addAct(meta.hidden ? "Unhide Chat" : "Hide Chat", () => socket.emit("chat_meta_update", { owner_uid: fbUser.uid, chat_id: currentChatId, patch: { hidden: !meta.hidden } }));
  addAct("Clear Chat History (For Me)", () => socket.emit("chat_clear", { chat_id: currentChatId, uid: fbUser.uid }));
  addAct("Export Chat (.json)", () => {
    const blob = new Blob([JSON.stringify(currentMessages, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${currentChatTitle || "chat"}_export.json`;
    a.click();
  });

  document.getElementById("chat-actions-modal").classList.remove("hidden");
};
document.getElementById("close-chat-actions").onclick = () => document.getElementById("chat-actions-modal").classList.add("hidden");

// Reference Card Profile Sheet
function renderProfileSheet() {
  if (!myProfile) return;
  const nm = myProfile.display_name || myProfile.name || myProfile.username || "Member";
  document.getElementById("sheet-display-name").textContent = nm;
  document.getElementById("sheet-presence").textContent = myProfile.is_online ? "online" : "offline";
  document.getElementById("info-perm-id").textContent = myProfile.perm_id;
  document.getElementById("info-bio").textContent = myProfile.bio || "-";
  document.getElementById("info-username").textContent = "@" + (myProfile.username || "user");
  document.getElementById("info-birthday").textContent = myProfile.birthday || "-";
  document.getElementById("info-website").textContent = myProfile.website || "-";

  const av = document.getElementById("sheet-avatar");
  av.innerHTML = myProfile.avatar_url ? `<img src="${esc(myProfile.avatar_url)}" alt="">` : esc(nm[0].toUpperCase());

  document.getElementById("f-name").value = nm;
  document.getElementById("f-username").value = myProfile.username || "";
  document.getElementById("f-bio").value = myProfile.bio || "";
  document.getElementById("f-birthday").value = myProfile.birthday || "";
  document.getElementById("f-website").value = myProfile.website || "";
}

document.getElementById("btn-open-profile-card").onclick = () => {
  renderProfileSheet();
  document.getElementById("edit-fields-card").classList.add("hidden");
  document.getElementById("profile-modal").classList.remove("hidden");
};
document.getElementById("close-profile-modal").onclick = () => document.getElementById("profile-modal").classList.add("hidden");
document.getElementById("btn-toggle-edit-fields").onclick = () => document.getElementById("edit-fields-card").classList.toggle("hidden");

document.getElementById("btn-profile-qr").onclick = () => {
  if (!myProfile) return;
  const link = `${location.origin}${location.pathname}?u=${encodeURIComponent(myProfile.username)}&id=${myProfile.perm_id}`;
  prompt("Profile QR / Deep Link:", link);
};

document.getElementById("btn-share-my-link").onclick = async () => {
  if (!myProfile) return;
  const link = `${location.origin}${location.pathname}?u=${encodeURIComponent(myProfile.username)}&id=${myProfile.perm_id}`;
  try { await navigator.clipboard.writeText(link); notify("Profile link copied."); }
  catch { prompt("Share link:", link); }
};

const cropCanvas = document.getElementById("crop-canvas");
const cropCtx = cropCanvas.getContext("2d");
function paintCrop() {
  if (!cropImg) return;
  const z = parseFloat(document.getElementById("crop-zoom").value || "1");
  const side = Math.min(cropImg.width, cropImg.height) / z;
  cropCtx.clearRect(0, 0, cropCanvas.width, cropCanvas.height);
  cropCtx.drawImage(cropImg, (cropImg.width - side) / 2, (cropImg.height - side) / 2, side, side, 0, 0, cropCanvas.width, cropCanvas.height);
  cropDataUrl = cropCanvas.toDataURL("image/jpeg", 0.85);
}

document.getElementById("sheet-photo-input").onchange = (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  removeAvFlag = false;
  document.getElementById("edit-fields-card").classList.remove("hidden");
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      cropImg = im;
      cropCanvas.classList.remove("hidden");
      document.getElementById("crop-zoom-wrap").classList.remove("hidden");
      paintCrop();
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
};
document.getElementById("crop-zoom").oninput = paintCrop;
document.getElementById("btn-remove-av").onclick = () => {
  removeAvFlag = true;
  cropDataUrl = "";
  cropCanvas.classList.add("hidden");
  document.getElementById("crop-zoom-wrap").classList.add("hidden");
};

document.getElementById("btn-save-sheet").onclick = () => {
  if (!fbUser) return;
  socket.emit("profile_update", {
    uid: fbUser.uid,
    display_name: document.getElementById("f-name").value,
    username: document.getElementById("f-username").value,
    bio: document.getElementById("f-bio").value,
    birthday: document.getElementById("f-birthday").value,
    website: document.getElementById("f-website").value,
    avatar_url: removeAvFlag ? "" : (cropDataUrl || myProfile?.avatar_url || ""),
    remove_avatar: removeAvFlag
  });
};

socket.on("profile_result", (res) => {
  const el = document.getElementById("sheet-feedback");
  if (res?.ok) {
    el.textContent = res.message || "Saved.";
    setTimeout(() => document.getElementById("edit-fields-card").classList.add("hidden"), 400);
  } else {
    el.textContent = res?.error || "Could not save.";
  }
});

document.querySelectorAll(".bnav").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".bnav").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    if (b.dataset.tab !== "chats") notify(`${b.dataset.tab.toUpperCase()} module is in upcoming phases.`);
  };
});

function fmtTime(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; }
function esc(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
