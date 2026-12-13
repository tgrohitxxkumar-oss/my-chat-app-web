import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInAnonymously,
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
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const gProv = new GoogleAuthProvider();
const socket = io(RENDER_SERVER_URL, { transports: ["websocket", "polling"] });

let authUser = null;
let me = null;
let users = [];
let groups = [];
let friendships = [];
let blocks = [];
let statuses = [];

let activeChat = "global";
let activePeer = null;
let activeGroup = null;
let replyCtx = null;
let viewOnce = false;
let typingTimer = null;

let rec = null;
let chunks = [];
let recording = false;

let localStream = null;
let activeCall = null;
const pcs = new Map();
let incCall = null;

const authView = document.getElementById("auth-view");
const appView = document.getElementById("app-view");
const authMsg = document.getElementById("auth-msg");
const msgsEl = document.getElementById("msgs");
const msgBox = document.getElementById("msg-box");

document.getElementById("btn-google").onclick = async () => {
  try { authMsg.textContent = "Signing in..."; await signInWithPopup(auth, gProv); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-guest").onclick = async () => {
  try { authMsg.textContent = "Guest login..."; await signInAnonymously(auth); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-login").onclick = async () => {
  try { authMsg.textContent = "Signing in..."; await signInWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-signup").onclick = async () => {
  try { authMsg.textContent = "Creating..."; await createUserWithEmailAndPassword(auth, document.getElementById("auth-email").value.trim(), document.getElementById("auth-pass").value); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-logout").onclick = () => signOut(auth);

function registerMe() {
  if (!authUser) return;
  socket.emit("register_user", {
    uid: authUser.uid,
    email: authUser.email || "",
    display_name: authUser.displayName || (authUser.isAnonymous ? "Guest" : authUser.email?.split("@")[0] || "Member"),
    avatar_url: authUser.photoURL || ""
  });
}

onAuthStateChanged(auth, (u) => {
  authUser = u;
  if (u) {
    authView.classList.add("hidden");
    appView.classList.remove("hidden");
    registerMe();
    openChat("global", null, null);
  } else {
    appView.classList.add("hidden");
    authView.classList.remove("hidden");
    authMsg.textContent = "";
  }
});

socket.on("connect", () => {
  registerMe();
  if (authUser) socket.emit("join_chat", activeChat);
});

socket.on("self_profile", (p) => {
  if (!p) return;
  me = p;
  document.getElementById("me-name").textContent = p.display_name || "Member";
  document.getElementById("me-meta").textContent = `@${p.username} • ID: ${p.perm_id}`;
  paintAv(document.getElementById("me-av"), p.display_name, p.avatar_url, true);
});

socket.on("state_sync", (s) => {
  users = s.users || [];
  groups = s.groups || [];
  friendships = s.friendships || [];
  blocks = s.blocks || [];
  statuses = s.statuses || [];
  renderPeople();
  renderGroups();
  renderStatuses();
  refreshHeaderButtons();
});

socket.on("call_rooms_update", (rooms) => {
  document.getElementById("cnt-calls").textContent = (rooms || []).length;
  const el = document.getElementById("list-calls");
  el.innerHTML = "";
  (rooms || []).forEach((r) => {
    const d = document.createElement("div");
    d.className = "item";
    d.innerHTML = `<div class="av">C</div><div class="item-body"><div class="item-top"><strong>${esc(r.title)}</strong><span class="chip">${r.count} live</span></div><span class="sub">${esc(r.host_name)} • ${r.call_type}</span></div>`;
    d.onclick = () => joinCall(r.room_id, r.title, r.call_type, r.host_name);
    el.appendChild(d);
  });
});

function getFriendStatus(otherUid) {
  if (!authUser) return "none";
  const id = [authUser.uid, otherUid].sort().join("__");
  const f = friendships.find((x) => x.id === id);
  if (!f) return "none";
  if (f.status === "accepted") return "friends";
  if (f.status === "pending") return f.requester_uid === authUser.uid ? "sent" : "incoming";
  return "none";
}

function isBlocked(otherUid) {
  if (!authUser) return false;
  return blocks.some((b) => b.blocker_uid === authUser.uid && b.blocked_uid === otherUid);
}

function renderPeople() {
  const q = document.getElementById("search-box").value.trim().toLowerCase();
  document.getElementById("cnt-people").textContent = users.length;
  const el = document.getElementById("list-people");
  el.innerHTML = "";

  users.filter((u) => {
    if (authUser && u.uid === authUser.uid) return false;
    if (!q) return true;
    return (u.display_name || "").toLowerCase().includes(q) || (u.username || "").toLowerCase().includes(q) || String(u.perm_id || "").includes(q);
  }).forEach((u) => {
    const fs = getFriendStatus(u.uid);
    const bl = isBlocked(u.uid);
    const d = document.createElement("div");
    d.className = "item" + (activePeer && activePeer.uid === u.uid ? " active" : "");
    d.innerHTML = `
      <div class="av">${u.avatar_url ? `<img src="${u.avatar_url}" alt="">` : (u.display_name || "U")[0].toUpperCase()}<span class="dot ${u.is_online ? "on" : ""}"></span></div>
      <div class="item-body">
        <div class="item-top"><strong>${esc(u.display_name || u.username)}</strong><span class="chip">${bl ? "Blocked" : fs === "friends" ? "Friend" : "ID " + u.perm_id}</span></div>
        <span class="sub">@${esc(u.username || "user")} • ${u.is_online ? "Online" : "Offline"}</span>
      </div>
    `;
    d.onclick = () => openChat([authUser.uid, u.uid].sort().join("__"), u, null);
    el.appendChild(d);
  });
}

function renderGroups() {
  document.getElementById("cnt-groups").textContent = groups.length;
  const el = document.getElementById("list-groups");
  el.innerHTML = "";
  groups.forEach((g) => {
    const role = g.admin_uid === authUser?.uid || (g.admins || []).includes(authUser?.uid) ? "Admin" : g.privacy;
    const d = document.createElement("div");
    d.className = "item" + (activeGroup && activeGroup.id === g.id ? " active" : "");
    d.innerHTML = `<div class="av">G</div><div class="item-body"><div class="item-top"><strong>${esc(g.name)}</strong><span class="chip">${role}</span></div><span class="sub">${esc(g.description || "Group")} • ${(g.members || []).length} members</span></div>`;
    d.onclick = () => {
      if (!(g.members || []).includes(authUser.uid)) {
        socket.emit("join_group", { group_id: g.id, uid: authUser.uid });
      }
      openChat(g.id, null, g);
    };
    el.appendChild(d);
  });
}

function renderStatuses() {
  document.getElementById("cnt-status").textContent = statuses.length;
  const el = document.getElementById("list-status");
  el.innerHTML = "";
  statuses.forEach((s) => {
    const d = document.createElement("div");
    d.className = "item";
    d.innerHTML = `
      <div class="av">${(s.user_name || "S")[0].toUpperCase()}</div>
      <div class="item-body">
        <div class="item-top"><strong>${esc(s.user_name || "Member")}</strong><span class="chip">${fmtTime(s.created_at)}</span></div>
        <span class="sub">${esc(s.caption || (s.media_type === "image" ? "Photo status" : "Video status"))}</span>
        ${s.media_url && s.media_type === "image" ? `<img src="${s.media_url}" style="max-width:100%;border-radius:6px;margin-top:6px;" alt="">` : ""}
      </div>
    `;
    el.appendChild(d);
  });
}

document.getElementById("search-box").oninput = renderPeople;

function openChat(chatId, peer, grp) {
  activeChat = chatId;
  activePeer = peer;
  activeGroup = grp;
  appView.classList.add("chat-open");
  document.getElementById("row-global").classList.toggle("active", chatId === "global");
  renderPeople();
  renderGroups();
  refreshHeaderButtons();
  msgsEl.innerHTML = "";
  socket.emit("join_chat", chatId);
}

function refreshHeaderButtons() {
  const fBtn = document.getElementById("btn-friend-act");
  const bBtn = document.getElementById("btn-block-act");
  const gBtn = document.getElementById("btn-group-info");
  const vBtn = document.getElementById("btn-voice-dm");
  const vdBtn = document.getElementById("btn-video-dm");

  [fBtn, bBtn, gBtn, vBtn, vdBtn].forEach((x) => x.classList.add("hidden"));

  if (activePeer) {
    document.getElementById("peer-title").textContent = activePeer.display_name || activePeer.username;
    document.getElementById("peer-sub").textContent = `${activePeer.is_online ? "Online" : "Offline"} • @${activePeer.username} • ID: ${activePeer.perm_id}`;
    paintAv(document.getElementById("peer-av"), activePeer.display_name, activePeer.avatar_url, activePeer.is_online);

    const fs = getFriendStatus(activePeer.uid);
    fBtn.classList.remove("hidden");
    if (fs === "none") { fBtn.textContent = "Add Friend"; fBtn.onclick = () => socket.emit("friend_request", { from_uid: authUser.uid, to_uid: activePeer.uid }); }
    else if (fs === "sent") { fBtn.textContent = "Requested"; fBtn.onclick = null; }
    else if (fs === "incoming") {
      fBtn.textContent = "Accept Friend";
      fBtn.onclick = () => socket.emit("friend_respond", { id: [authUser.uid, activePeer.uid].sort().join("__"), action: "accept" });
    } else { fBtn.textContent = "Friends"; fBtn.onclick = null; }

    const bl = isBlocked(activePeer.uid);
    bBtn.classList.remove("hidden");
    bBtn.textContent = bl ? "Unblock" : "Block";
    bBtn.onclick = () => socket.emit("toggle_block", { blocker_uid: authUser.uid, blocked_uid: activePeer.uid });

    vBtn.classList.remove("hidden");
    vdBtn.classList.remove("hidden");
  } else if (activeGroup) {
    const freshG = groups.find((x) => x.id === activeGroup.id) || activeGroup;
    activeGroup = freshG;
    document.getElementById("peer-title").textContent = freshG.name;
    document.getElementById("peer-sub").textContent = `${freshG.privacy.toUpperCase()} • ${(freshG.members || []).length} members`;
    paintAv(document.getElementById("peer-av"), freshG.name, "", false);
    gBtn.classList.remove("hidden");
  } else {
    document.getElementById("peer-title").textContent = "Global Room";
    document.getElementById("peer-sub").textContent = `${users.length} registered members`;
    paintAv(document.getElementById("peer-av"), "G", "", false);
  }
}

document.getElementById("row-global").onclick = () => openChat("global", null, null);
document.getElementById("btn-back").onclick = () => appView.classList.remove("chat-open");

document.querySelectorAll(".tbtn").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".tbtn").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    const p = b.dataset.p;
    ["people", "groups", "status", "calls"].forEach((k) => {
      document.getElementById("pane-" + k).classList.toggle("hidden", k !== p);
    });
  };
});

// Group Members & Admin Modal
document.getElementById("btn-group-info").onclick = () => {
  if (!activeGroup) return;
  const amAdmin = activeGroup.admin_uid === authUser.uid || (activeGroup.admins || []).includes(authUser.uid);
  document.getElementById("gm-title").textContent = `${activeGroup.name} Members`;
  const list = document.getElementById("gm-list");
  list.innerHTML = "";
  (activeGroup.members || []).forEach((uid) => {
    const u = users.find((x) => x.uid === uid) || { display_name: uid.slice(0, 8), username: "user" };
    const isAdm = activeGroup.admin_uid === uid || (activeGroup.admins || []).includes(uid);
    const row = document.createElement("div");
    row.className = "gm-row";
    row.innerHTML = `<div><strong>${esc(u.display_name)}</strong><span class="sub">@${esc(u.username)} ${isAdm ? "• Admin" : ""}</span></div>`;
    if (amAdmin && uid !== authUser.uid) {
      const act = document.createElement("div");
      act.className = "row";
      if (!isAdm) {
        const pr = document.createElement("button");
        pr.className = "btn btn-soft sm";
        pr.textContent = "Make Admin";
        pr.onclick = () => { socket.emit("group_member_action", { group_id: activeGroup.id, actor_uid: authUser.uid, target_uid: uid, action: "promote" }); document.getElementById("m-gmembers").classList.add("hidden"); };
        act.appendChild(pr);
      }
      const kk = document.createElement("button");
      kk.className = "btn btn-danger sm";
      kk.textContent = "Remove";
      kk.onclick = () => { socket.emit("group_member_action", { group_id: activeGroup.id, actor_uid: authUser.uid, target_uid: uid, action: "kick" }); document.getElementById("m-gmembers").classList.add("hidden"); };
      act.appendChild(kk);
      row.appendChild(act);
    }
    list.appendChild(row);
  });
  document.getElementById("m-gmembers").classList.remove("hidden");
};
document.getElementById("x-gmembers").onclick = () => document.getElementById("m-gmembers").classList.add("hidden");

// Messages
socket.on("chat_history", ({ chatId, messages }) => {
  if (chatId !== activeChat) return;
  msgsEl.innerHTML = "";
  (messages || []).forEach(drawMsg);
});
socket.on("new_message", (m) => { if (m.chat_id === activeChat) drawMsg(m); });
socket.on("user_typing", ({ chat_id, sender_name, is_typing }) => {
  if (chat_id === activeChat) document.getElementById("peer-sub").textContent = is_typing ? `${sender_name} typing...` : "Online";
});
socket.on("view_once_opened", ({ message_id, viewed_by }) => {
  const el = document.querySelector(`[data-mid="${message_id}"] .vo-box`);
  if (el && authUser && viewed_by.includes(authUser.uid)) el.textContent = "Opened";
});
socket.on("message_deleted", ({ message_id }) => {
  const el = document.querySelector(`[data-mid="${message_id}"] .m-txt`);
  if (el) el.innerHTML = `<em>Message deleted</em>`;
});

function drawMsg(m) {
  if (activePeer && isBlocked(activePeer.uid) && m.sender_uid !== authUser?.uid) return;
  const isMe = authUser && m.sender_uid === authUser.uid;
  const d = document.createElement("div");
  d.className = "m" + (isMe ? " me" : "");
  d.dataset.mid = m.id;

  let body = "";
  if (m.is_deleted) body = `<em>Message deleted</em>`;
  else if (m.view_once && m.media_url) {
    const opened = authUser && (m.viewed_by || []).includes(authUser.uid);
    body = opened ? `<span class="vo-box">Opened</span>` : `<button class="btn btn-soft sm vo-box" data-vo="${m.id}">Open View Once</button>`;
  } else {
    const t = m.text ? `<div>${esc(m.text)}</div>` : "";
    let md = "";
    if (m.media_url && m.media_type === "image") md = `<img src="${m.media_url}" alt="">`;
    else if (m.media_url && m.media_type === "video") md = `<video src="${m.media_url}" controls></video>`;
    else if (m.media_url && m.media_type === "audio") md = `<audio src="${m.media_url}" controls></audio>`;
    body = t + md;
  }

  d.innerHTML = `
    <div class="m-top"><span>${isMe ? "You" : esc(m.sender_name || "Member")}</span><span>${fmtTime(m.created_at)}</span></div>
    ${m.reply_preview ? `<div class="m-q">${esc(m.reply_preview)}</div>` : ""}
    <div class="m-txt">${body}</div>
    ${!m.is_deleted ? `<div class="m-act"><button class="rep">Reply</button>${isMe ? `<button class="del">Delete</button>` : ""}</div>` : ""}
  `;

  d.querySelector("[data-vo]")?.addEventListener("click", () => {
    window.open(m.media_url, "_blank");
    socket.emit("open_view_once", { message_id: m.id, chat_id: activeChat, viewer_uid: authUser.uid });
  });
  d.querySelector(".rep")?.addEventListener("click", () => {
    replyCtx = { id: m.id, preview: m.text || "[Media]" };
    document.getElementById("reply-label").textContent = "Reply: " + replyCtx.preview;
    document.getElementById("reply-strip").classList.remove("hidden");
    msgBox.focus();
  });
  d.querySelector(".del")?.addEventListener("click", () => {
    socket.emit("delete_message", { message_id: m.id, chat_id: activeChat, uid: authUser.uid });
  });

  msgsEl.appendChild(d);
  msgsEl.scrollTop = msgsEl.scrollHeight;
}

document.getElementById("reply-clear").onclick = () => { replyCtx = null; document.getElementById("reply-strip").classList.add("hidden"); };
document.getElementById("btn-vo").onclick = (e) => { viewOnce = !viewOnce; e.currentTarget.classList.toggle("active", viewOnce); };

msgBox.oninput = () => {
  if (!me) return;
  socket.emit("typing", { chat_id: activeChat, sender_name: me.display_name, is_typing: true });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => socket.emit("typing", { chat_id: activeChat, sender_name: me.display_name, is_typing: false }), 1200);
};

function sendText() {
  if (!authUser) return;
  const txt = msgBox.value.trim();
  if (!txt) return;
  socket.emit("send_message", {
    chat_id: activeChat, sender_uid: authUser.uid, sender_name: me?.display_name || "Member",
    text: txt, reply_to_id: replyCtx?.id || null, reply_preview: replyCtx?.preview || null
  });
  msgBox.value = "";
  replyCtx = null;
  document.getElementById("reply-strip").classList.add("hidden");
}
document.getElementById("btn-send").onclick = sendText;
msgBox.onkeydown = (e) => { if (e.key === "Enter") sendText(); };

document.getElementById("file-pick").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f || !authUser) return;
  const isVid = f.type.startsWith("video/");
  const url = await uploadMedia(f, isVid ? "video" : "image");
  if (url) {
    socket.emit("send_message", {
      chat_id: activeChat, sender_uid: authUser.uid, sender_name: me?.display_name || "Member",
      text: "", media_url: url, media_type: isVid ? "video" : "image", view_once: viewOnce
    });
  }
  e.target.value = "";
  viewOnce = false;
  document.getElementById("btn-vo").classList.remove("active");
};

document.getElementById("btn-mic-note").onclick = async (e) => {
  if (!authUser) return;
  if (!recording) {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    rec = new MediaRecorder(st);
    chunks = [];
    rec.ondataavailable = (ev) => chunks.push(ev.data);
    rec.onstop = async () => {
      st.getTracks().forEach((t) => t.stop());
      const url = await uploadMedia(new File([new Blob(chunks, { type: "audio/webm" })], "note.webm", { type: "audio/webm" }), "video");
      if (url) socket.emit("send_message", { chat_id: activeChat, sender_uid: authUser.uid, sender_name: me?.display_name || "Member", text: "", media_url: url, media_type: "audio" });
    };
    rec.start();
    recording = true;
    e.currentTarget.classList.add("active");
  } else {
    rec.stop();
    recording = false;
    document.getElementById("btn-mic-note").classList.remove("active");
  }
};

document.getElementById("btn-map").onclick = () => {
  if (!authUser || !navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: la, longitude: lo } = pos.coords;
    socket.emit("send_message", {
      chat_id: activeChat, sender_uid: authUser.uid, sender_name: me?.display_name || "Member",
      text: `Map: https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=16/${la}/${lo}`
    });
  }, (err) => alert(err.message));
};

async function uploadMedia(file, kind) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${kind}/upload`, { method: "POST", body: fd });
  const j = await r.json();
  return j.secure_url || null;
}

// Modals: Profile, Group, Status
document.getElementById("me-trigger").onclick = () => {
  if (!me) return;
  document.getElementById("m-pid").textContent = me.perm_id;
  document.getElementById("m-name").value = me.display_name || "";
  document.getElementById("m-user").value = me.username || "";
  document.getElementById("m-bio").value = me.bio || "";
  document.getElementById("m-pnote").textContent = "";
  document.getElementById("m-profile").classList.remove("hidden");
};
document.getElementById("x-profile").onclick = () => document.getElementById("m-profile").classList.add("hidden");
document.getElementById("m-psave").onclick = async () => {
  const f = document.getElementById("m-av-file").files[0];
  let av = me?.avatar_url || "";
  if (f) { const up = await uploadMedia(f, "image"); if (up) av = up; }
  socket.emit("update_profile", {
    uid: authUser.uid, display_name: document.getElementById("m-name").value,
    username: document.getElementById("m-user").value, bio: document.getElementById("m-bio").value, avatar_url: av
  });
};
socket.on("profile_status", ({ ok, msg }) => {
  document.getElementById("m-pnote").textContent = msg;
  if (ok) setTimeout(() => document.getElementById("m-profile").classList.add("hidden"), 500);
});

document.getElementById("btn-new-group").onclick = () => document.getElementById("m-group").classList.remove("hidden");
document.getElementById("x-group").onclick = () => document.getElementById("m-group").classList.add("hidden");
document.getElementById("g-submit").onclick = () => {
  socket.emit("create_group", {
    name: document.getElementById("g-title").value, description: document.getElementById("g-about").value,
    privacy: document.getElementById("g-type").value, admin_uid: authUser.uid
  });
  document.getElementById("m-group").classList.add("hidden");
};

document.getElementById("btn-new-status").onclick = () => document.getElementById("m-status").classList.remove("hidden");
document.getElementById("x-status").onclick = () => document.getElementById("m-status").classList.add("hidden");
document.getElementById("s-submit").onclick = async () => {
  const f = document.getElementById("s-file").files[0];
  let url = "", mtype = "text";
  if (f) {
    mtype = f.type.startsWith("video/") ? "video" : "image";
    url = await uploadMedia(f, mtype);
  }
  socket.emit("post_status", {
    user_uid: authUser.uid, user_name: me?.display_name || "Member",
    caption: document.getElementById("s-cap").value, media_url: url, media_type: mtype
  });
  document.getElementById("s-cap").value = "";
  document.getElementById("m-status").classList.add("hidden");
};

// Calls
document.getElementById("btn-new-call").onclick = () => document.getElementById("m-call").classList.remove("hidden");
document.getElementById("x-call").onclick = () => document.getElementById("m-call").classList.add("hidden");
document.getElementById("c-go").onclick = () => {
  const title = document.getElementById("c-name").value.trim() || "Call Room";
  const mode = document.getElementById("c-mode").value;
  const vis = document.getElementById("c-vis").value;
  const rid = (vis === "public" ? "pub_" : "prv_") + Date.now();
  document.getElementById("m-call").classList.add("hidden");
  joinCall(rid, title, mode, me?.display_name || "Host");
};

document.getElementById("btn-voice-dm").onclick = () => dmCall("audio");
document.getElementById("btn-video-dm").onclick = () => dmCall("video");
function dmCall(kind) {
  if (!activePeer) return;
  const rid = "prv_" + [authUser.uid, activePeer.uid].sort().join("_");
  socket.emit("call_invite", { target_uid: activePeer.uid, caller_uid: authUser.uid, caller_name: me?.display_name || "Member", room_id: rid, call_type: kind });
  joinCall(rid, activePeer.display_name, kind, me?.display_name || "Caller");
}

socket.on("incoming_call", (d) => {
  incCall = d;
  document.getElementById("inc-who").textContent = `${d.caller_name} calling`;
  document.getElementById("inc-kind").textContent = d.call_type.toUpperCase();
  document.getElementById("m-inc").classList.remove("hidden");
});
document.getElementById("inc-yes").onclick = () => {
  if (!incCall) return;
  document.getElementById("m-inc").classList.add("hidden");
  joinCall(incCall.room_id, incCall.caller_name, incCall.call_type, incCall.caller_name);
  incCall = null;
};
document.getElementById("inc-no").onclick = () => {
  if (incCall) socket.emit("call_decline", { caller_uid: incCall.caller_uid, decliner_name: me?.display_name || "User" });
  document.getElementById("m-inc").classList.add("hidden");
  incCall = null;
};
socket.on("call_declined", () => { alert("Call declined"); endCall(); });

async function joinCall(rid, title, kind, host) {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === "video" });
    document.getElementById("me-vid").srcObject = localStream;
    activeCall = rid;
    document.getElementById("stage-title").textContent = title;
    document.getElementById("call-stage").classList.remove("hidden");
    socket.emit("join_call_room", { room_id: rid, uid: authUser.uid, name: me?.display_name || "Member", room_title: title, call_type: kind, host_name: host });
  } catch (e) { alert(e.message); }
}

socket.on("existing_peers", async (peers) => {
  for (const p of peers) {
    const pc = ensurePc(p.socketId, p.name);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_signal", { to: p.socketId, signal: { sdp: pc.localDescription } });
  }
  updCnt();
});
socket.on("peer_joined", ({ socketId, name }) => { ensurePc(socketId, name); updCnt(); });
socket.on("webrtc_signal", async ({ from, signal }) => {
  const pc = ensurePc(from, "Peer");
  if (signal.sdp) {
    await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    if (signal.sdp.type === "offer") {
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      socket.emit("webrtc_signal", { to: from, signal: { sdp: pc.localDescription } });
    }
  } else if (signal.candidate) {
    await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
  }
});
socket.on("peer_left", ({ socketId }) => {
  pcs.get(socketId)?.close();
  pcs.delete(socketId);
  document.getElementById("vt_" + socketId)?.remove();
  updCnt();
});

function ensurePc(sid, name) {
  if (pcs.has(sid)) return pcs.get(sid);
  const pc = new RTCPeerConnection(ICE);
  pcs.set(sid, pc);
  if (localStream) localStream.getTracks().forEach((tr) => pc.addTrack(tr, localStream));
  pc.onicecandidate = (e) => { if (e.candidate) socket.emit("webrtc_signal", { to: sid, signal: { candidate: e.candidate } }); };
  pc.ontrack = (e) => {
    let tile = document.getElementById("vt_" + sid);
    if (!tile) {
      tile = document.createElement("div");
      tile.className = "vtile";
      tile.id = "vt_" + sid;
      tile.innerHTML = `<video autoplay playsinline></video><span class="vtag">${esc(name)}</span>`;
      document.getElementById("stage-grid").appendChild(tile);
    }
    tile.querySelector("video").srcObject = e.streams[0];
  };
  return pc;
}

function updCnt() { document.getElementById("stage-cnt").textContent = `${pcs.size + 1} connected`; }
function endCall() {
  if (activeCall) socket.emit("leave_call_room", { room_id: activeCall });
  activeCall = null;
  pcs.forEach((pc) => pc.close());
  pcs.clear();
  if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
  document.querySelectorAll(".vtile[id^='vt_']").forEach((x) => x.remove());
  document.getElementById("call-stage").classList.add("hidden");
}

document.getElementById("stage-end").onclick = endCall;
document.getElementById("stage-mic").onclick = (e) => {
  const tr = localStream?.getAudioTracks()[0];
  if (tr) { tr.enabled = !tr.enabled; e.target.textContent = tr.enabled ? "Mute Mic" : "Unmute Mic"; }
};
document.getElementById("stage-cam").onclick = (e) => {
  const tr = localStream?.getVideoTracks()[0];
  if (tr) { tr.enabled = !tr.enabled; e.target.textContent = tr.enabled ? "Camera Off" : "Camera On"; }
};

function paintAv(el, name, url, on) {
  el.innerHTML = (url ? `<img src="${url}" alt="">` : (name || "U")[0].toUpperCase()) + `<span class="dot ${on ? "on" : ""}"></span>`;
}
function fmtTime(iso) { return iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""; }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
