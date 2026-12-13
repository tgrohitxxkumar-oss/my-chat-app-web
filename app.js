import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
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

const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();
const socket = io(RENDER_SERVER_URL, { transports: ["websocket", "polling"] });

// State
let currentUser = null;
let selfProfile = null;
let allUsers = [];
let activeChatId = "global";
let activePeer = null;
let replyContext = null;
let viewOnceEnabled = false;
let typingTimeout = null;

// WebRTC State
let localStream = null;
let activeCallRoomId = null;
const peerConnections = new Map(); // socketId -> RTCPeerConnection
let pendingIncomingCall = null;

// Elements
const authScreen = document.getElementById("auth-screen");
const appShell = document.getElementById("app-shell");
const authStatus = document.getElementById("auth-status");
const usersListEl = document.getElementById("users-list");
const publicRoomsListEl = document.getElementById("public-rooms-list");
const messagesEl = document.getElementById("messages");
const msgInput = document.getElementById("msg-input");

// Auth Handlers
document.getElementById("google-login-btn").onclick = async () => {
  try {
    authStatus.textContent = "Connecting to Google...";
    await signInWithPopup(auth, provider);
  } catch (e) {
    authStatus.textContent = e.message;
  }
};

document.getElementById("login-btn").onclick = async () => {
  const email = document.getElementById("email-input").value.trim();
  const pass = document.getElementById("password-input").value;
  try {
    authStatus.textContent = "Signing in...";
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    authStatus.textContent = e.message;
  }
};

document.getElementById("signup-btn").onclick = async () => {
  const email = document.getElementById("email-input").value.trim();
  const pass = document.getElementById("password-input").value;
  try {
    authStatus.textContent = "Creating account...";
    await createUserWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    authStatus.textContent = e.message;
  }
};

document.getElementById("logout-btn").onclick = () => signOut(auth);

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (user) {
    authScreen.classList.add("hidden");
    appShell.classList.remove("hidden");
    socket.emit("register_user", {
      uid: user.uid,
      email: user.email,
      display_name: user.displayName || user.email?.split("@")[0] || "Member",
      avatar_url: user.photoURL || ""
    });
    openChat("global", null);
  } else {
    appShell.classList.add("hidden");
    authScreen.classList.remove("hidden");
    authStatus.textContent = "";
  }
});

// Socket Events
socket.on("connect", () => {
  if (currentUser) {
    socket.emit("register_user", {
      uid: currentUser.uid,
      email: currentUser.email,
      display_name: currentUser.displayName || "Member",
      avatar_url: currentUser.photoURL || ""
    });
    socket.emit("join_chat", activeChatId);
  }
});

socket.on("self_profile", (profile) => {
  if (!profile) return;
  selfProfile = profile;
  document.getElementById("self-name").textContent = profile.display_name || "Member";
  document.getElementById("self-handle").textContent = `@${profile.username} • ID: ${profile.perm_id}`;
  renderAvatar(document.getElementById("self-avatar"), profile.display_name, profile.avatar_url);
});

socket.on("directory_update", (users) => {
  allUsers = users || [];
  renderDirectory();
  if (activePeer) {
    const updated = allUsers.find((u) => u.uid === activePeer.uid);
    if (updated) {
      activePeer = updated;
      document.getElementById("peer-subtitle").textContent = updated.is_online
        ? `Online • @${updated.username} • ID: ${updated.perm_id}`
        : `Offline • Last seen ${formatTime(updated.last_seen)}`;
    }
  }
});

socket.on("chat_history", ({ chatId, messages }) => {
  if (chatId !== activeChatId) return;
  messagesEl.innerHTML = "";
  messages.forEach(renderMessage);
});

socket.on("new_message", (msg) => {
  if (msg.chat_id === activeChatId) renderMessage(msg);
});

socket.on("user_typing", ({ chat_id, sender_name, is_typing }) => {
  if (chat_id !== activeChatId) return;
  const sub = document.getElementById("peer-subtitle");
  if (is_typing) {
    sub.textContent = `${sender_name} is typing...`;
  } else if (activePeer) {
    sub.textContent = activePeer.is_online ? `Online • @${activePeer.username}` : "Offline";
  } else {
    sub.textContent = `${allUsers.length} registered members`;
  }
});

socket.on("view_once_opened", ({ message_id, viewed_by }) => {
  const el = document.querySelector(`[data-msg-id="${message_id}"] .vo-area`);
  if (el && currentUser && viewed_by.includes(currentUser.uid)) {
    el.innerHTML = `<span class="muted-xs">Opened (View-Once expired)</span>`;
  }
});

socket.on("message_deleted", ({ message_id }) => {
  const el = document.querySelector(`[data-msg-id="${message_id}"] .msg-body`);
  if (el) el.innerHTML = `<em style="opacity:0.7;">This message was deleted</em>`;
});

socket.on("public_rooms_update", (rooms) => {
  document.getElementById("room-count").textContent = rooms.length;
  publicRoomsListEl.innerHTML = "";
  if (!rooms.length) {
    publicRoomsListEl.innerHTML = `<p class="muted" style="padding:16px;">No active public call rooms right now.</p>`;
    return;
  }
  rooms.forEach((r) => {
    const div = document.createElement("div");
    div.className = "chat-item";
    div.innerHTML = `
      <div class="avatar">VC</div>
      <div class="item-info">
        <div class="item-top">
          <strong>${escapeHtml(r.title)}</strong>
          <span class="badge live">${r.count} Live</span>
        </div>
        <p class="muted-xs">Host: ${escapeHtml(r.host_name)} • ${r.call_type.toUpperCase()}</p>
      </div>
    `;
    div.onclick = () => joinCallRoom(r.room_id, r.title, r.call_type, r.host_name);
    publicRoomsListEl.appendChild(div);
  });
});

// Directory Rendering
function renderDirectory() {
  const query = document.getElementById("search-users-input").value.trim().toLowerCase();
  const others = allUsers.filter((u) => {
    if (currentUser && u.uid === currentUser.uid) return false;
    if (!query) return true;
    return (
      (u.display_name || "").toLowerCase().includes(query) ||
      (u.username || "").toLowerCase().includes(query) ||
      String(u.perm_id || "").includes(query)
    );
  });

  document.getElementById("user-count").textContent = allUsers.length;
  usersListEl.innerHTML = "";

  others.forEach((u) => {
    const div = document.createElement("div");
    div.className = "chat-item" + (activePeer && activePeer.uid === u.uid ? " active" : "");
    div.innerHTML = `
      <div class="avatar">
        ${u.avatar_url ? `<img src="${u.avatar_url}" alt="">` : (u.display_name || "U")[0].toUpperCase()}
        <span class="status-dot ${u.is_online ? "online" : ""}"></span>
      </div>
      <div class="item-info">
        <div class="item-top">
          <strong>${escapeHtml(u.display_name || u.username)}</strong>
          <span class="badge">ID: ${u.perm_id}</span>
        </div>
        <p class="muted-xs">@${escapeHtml(u.username || "user")} • ${u.is_online ? "Online" : "Offline"}</p>
      </div>
    `;
    div.onclick = () => {
      const dmId = [currentUser.uid, u.uid].sort().join("__");
      openChat(dmId, u);
    };
    usersListEl.appendChild(div);
  });
}

document.getElementById("search-users-input").oninput = renderDirectory;

function openChat(chatId, peerUser) {
  activeChatId = chatId;
  activePeer = peerUser;
  appShell.classList.add("chat-open");

  document.getElementById("global-chat-item").classList.toggle("active", chatId === "global");
  renderDirectory();

  const callActions = document.getElementById("direct-call-actions");
  if (peerUser) {
    document.getElementById("peer-title").textContent = peerUser.display_name || peerUser.username;
    document.getElementById("peer-subtitle").textContent = peerUser.is_online
      ? `Online • @${peerUser.username} • ID: ${peerUser.perm_id}`
      : `Offline • @${peerUser.username}`;
    renderAvatar(document.getElementById("peer-avatar"), peerUser.display_name, peerUser.avatar_url);
    callActions.classList.remove("hidden");
  } else {
    document.getElementById("peer-title").textContent = "Global Community";
    document.getElementById("peer-subtitle").textContent = `${allUsers.length} registered members`;
    renderAvatar(document.getElementById("peer-avatar"), "G", "");
    callActions.classList.add("hidden");
  }

  messagesEl.innerHTML = "";
  socket.emit("join_chat", chatId);
}

document.getElementById("global-chat-item").onclick = () => openChat("global", null);
document.getElementById("mobile-back-btn").onclick = () => appShell.classList.remove("chat-open");

// Tabs
document.querySelectorAll(".tab").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.tab;
    document.getElementById("people-tab").classList.toggle("hidden", target !== "people");
    document.getElementById("rooms-tab").classList.toggle("hidden", target !== "rooms");
  };
});

// Render Message
function renderMessage(msg) {
  const isMe = currentUser && msg.sender_uid === currentUser.uid;
  const div = document.createElement("div");
  div.className = "msg" + (isMe ? " me" : "");
  div.dataset.msgId = msg.id;

  const quoteHtml = msg.reply_preview
    ? `<div class="quote-box">${escapeHtml(msg.reply_preview)}</div>`
    : "";

  let bodyHtml = "";
  if (msg.is_deleted) {
    bodyHtml = `<em style="opacity:0.7;">This message was deleted</em>`;
  } else if (msg.view_once && msg.media_url) {
    const alreadyOpened = currentUser && (msg.viewed_by || []).includes(currentUser.uid);
    bodyHtml = `<div class="vo-area">${
      alreadyOpened
        ? `<span class="muted-xs">Opened (View-Once expired)</span>`
        : `<button class="view-once-pill" data-open-vo="${msg.id}">Open View-Once Media</button>`
    }</div>`;
  } else {
    const textPart = msg.text ? `<div>${escapeHtml(msg.text)}</div>` : "";
    let mediaPart = "";
    if (msg.media_url && msg.media_type === "image") {
      mediaPart = `<img src="${msg.media_url}" alt="attachment" />`;
    } else if (msg.media_url && msg.media_type === "video") {
      mediaPart = `<video src="${msg.media_url}" controls></video>`;
    }
    bodyHtml = textPart + mediaPart;
  }

  div.innerHTML = `
    <div class="msg-meta">
      <span>${isMe ? "You" : escapeHtml(msg.sender_name || "Member")}</span>
      <span>${formatTime(msg.created_at)}</span>
    </div>
    ${quoteHtml}
    <div class="msg-body">${bodyHtml}</div>
    ${!msg.is_deleted ? `
      <div class="msg-actions">
        <button class="reply-action">Reply</button>
        ${isMe ? `<button class="delete-action">Delete</button>` : ""}
      </div>
    ` : ""}
  `;

  // View-Once click
  const voBtn = div.querySelector("[data-open-vo]");
  if (voBtn) {
    voBtn.onclick = () => {
      window.open(msg.media_url, "_blank");
      socket.emit("open_view_once", {
        message_id: msg.id,
        chat_id: activeChatId,
        viewer_uid: currentUser.uid
      });
    };
  }

  // Reply click
  const repBtn = div.querySelector(".reply-action");
  if (repBtn) {
    repBtn.onclick = () => {
      replyContext = {
        id: msg.id,
        preview: msg.text || "[Media attachment]"
      };
      document.getElementById("reply-bar-text").textContent = replyContext.preview;
      document.getElementById("reply-bar").classList.remove("hidden");
      msgInput.focus();
    };
  }

  // Delete click
  const delBtn = div.querySelector(".delete-action");
  if (delBtn) {
    delBtn.onclick = () => {
      socket.emit("delete_message", {
        message_id: msg.id,
        chat_id: activeChatId,
        uid: currentUser.uid
      });
    };
  }

  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

document.getElementById("cancel-reply-btn").onclick = () => {
  replyContext = null;
  document.getElementById("reply-bar").classList.add("hidden");
};

// View-Once toggle
document.getElementById("view-once-toggle").onclick = (e) => {
  viewOnceEnabled = !viewOnceEnabled;
  e.currentTarget.classList.toggle("active", viewOnceEnabled);
};

// Typing & Send
msgInput.addEventListener("input", () => {
  if (!selfProfile) return;
  socket.emit("typing", {
    chat_id: activeChatId,
    sender_name: selfProfile.display_name,
    is_typing: true
  });
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    socket.emit("typing", {
      chat_id: activeChatId,
      sender_name: selfProfile.display_name,
      is_typing: false
    });
  }, 1500);
});

function sendMessage() {
  if (!currentUser) return;
  const text = msgInput.value.trim();
  if (!text) return;

  socket.emit("send_message", {
    chat_id: activeChatId,
    sender_uid: currentUser.uid,
    sender_name: selfProfile?.display_name || currentUser.email,
    text,
    reply_to_id: replyContext?.id || null,
    reply_preview: replyContext?.preview || null
  });

  msgInput.value = "";
  replyContext = null;
  document.getElementById("reply-bar").classList.add("hidden");
}

document.getElementById("send-btn").onclick = sendMessage;
msgInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") sendMessage();
});

// Upload Attachment to Cloudinary
document.getElementById("file-input").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file || !currentUser) return;
  const isVideo = file.type.startsWith("video/");
  const url = await uploadToCloudinary(file, isVideo ? "video" : "image");
  if (url) {
    socket.emit("send_message", {
      chat_id: activeChatId,
      sender_uid: currentUser.uid,
      sender_name: selfProfile?.display_name || "Member",
      text: "",
      media_url: url,
      media_type: isVideo ? "video" : "image",
      view_once: viewOnceEnabled
    });
  }
  e.target.value = "";
  viewOnceEnabled = false;
  document.getElementById("view-once-toggle").classList.remove("active");
};

async function uploadToCloudinary(file, resourceType = "image") {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${resourceType}/upload`,
    { method: "POST", body: fd }
  );
  const data = await res.json();
  return data.secure_url || null;
}

// Profile Modal
function openProfileModal() {
  if (!selfProfile) return;
  document.getElementById("modal-perm-id").textContent = selfProfile.perm_id;
  document.getElementById("edit-display-name").value = selfProfile.display_name || "";
  document.getElementById("edit-username").value = selfProfile.username || "";
  document.getElementById("edit-bio").value = selfProfile.bio || "";
  document.getElementById("profile-msg").textContent = "";
  document.getElementById("profile-modal").classList.remove("hidden");
}

document.getElementById("open-profile-btn").onclick = openProfileModal;
document.getElementById("profile-gear-btn").onclick = openProfileModal;
document.getElementById("close-profile-modal").onclick = () =>
  document.getElementById("profile-modal").classList.add("hidden");

document.getElementById("save-profile-btn").onclick = async () => {
  const avatarFile = document.getElementById("avatar-file-input").files[0];
  let avatarUrl = selfProfile?.avatar_url || "";
  if (avatarFile) {
    document.getElementById("profile-msg").textContent = "Uploading photo...";
    const uploaded = await uploadToCloudinary(avatarFile, "image");
    if (uploaded) avatarUrl = uploaded;
  }

  socket.emit("update_profile", {
    uid: currentUser.uid,
    display_name: document.getElementById("edit-display-name").value,
    username: document.getElementById("edit-username").value,
    bio: document.getElementById("edit-bio").value,
    avatar_url: avatarUrl
  });
};

socket.on("profile_error", (msg) => {
  document.getElementById("profile-msg").textContent = msg;
});

socket.on("profile_saved", (msg) => {
  document.getElementById("profile-msg").textContent = msg;
  setTimeout(() => document.getElementById("profile-modal").classList.add("hidden"), 700);
});

// ================= MULTI-USER VOICE & VIDEO CALLS =================

function openCreateRoomModal() {
  document.getElementById("create-room-modal").classList.remove("hidden");
}
document.getElementById("new-call-room-btn").onclick = openCreateRoomModal;
document.getElementById("start-public-call-btn").onclick = openCreateRoomModal;
document.getElementById("close-room-modal").onclick = () =>
  document.getElementById("create-room-modal").classList.add("hidden");

document.getElementById("launch-room-btn").onclick = () => {
  const title = document.getElementById("room-title-input").value.trim() || "Live Discussion Room";
  const callType = document.getElementById("room-type-select").value;
  const privacy = document.getElementById("room-privacy-select").value;
  const prefix = privacy === "public" ? "pub_" : "prv_";
  const roomId = prefix + Date.now();

  document.getElementById("create-room-modal").classList.add("hidden");
  joinCallRoom(roomId, title, callType, selfProfile?.display_name || "Host");
};

// Direct 1-on-1 Call Buttons
document.getElementById("voice-call-btn").onclick = () => startDirectCall("audio");
document.getElementById("video-call-btn").onclick = () => startDirectCall("video");

function startDirectCall(callType) {
  if (!activePeer || !currentUser) return;
  const roomId = "prv_" + [currentUser.uid, activePeer.uid].sort().join("_");
  socket.emit("call_invite", {
    target_uid: activePeer.uid,
    caller_uid: currentUser.uid,
    caller_name: selfProfile?.display_name || "Member",
    room_id: roomId,
    call_type: callType
  });
  joinCallRoom(roomId, `Call with ${activePeer.display_name}`, callType, selfProfile?.display_name);
}

socket.on("incoming_call", (data) => {
  pendingIncomingCall = data;
  document.getElementById("incoming-caller-name").textContent = `${data.caller_name} is calling...`;
  document.getElementById("incoming-call-type").textContent =
    data.call_type === "video" ? "Private Video Call" : "Private Voice Call";
  document.getElementById("incoming-call-modal").classList.remove("hidden");
});

document.getElementById("accept-call-btn").onclick = () => {
  if (!pendingIncomingCall) return;
  const { room_id, caller_name, call_type } = pendingIncomingCall;
  document.getElementById("incoming-call-modal").classList.add("hidden");
  joinCallRoom(room_id, `Call with ${caller_name}`, call_type, caller_name);
  pendingIncomingCall = null;
};

document.getElementById("decline-call-btn").onclick = () => {
  if (pendingIncomingCall) {
    socket.emit("call_decline", {
      caller_uid: pendingIncomingCall.caller_uid,
      decliner_name: selfProfile?.display_name || "User"
    });
  }
  document.getElementById("incoming-call-modal").classList.add("hidden");
  pendingIncomingCall = null;
};

socket.on("call_declined", ({ decliner_name }) => {
  alert(`${decliner_name} declined the call.`);
  leaveCall();
});

async function joinCallRoom(roomId, title, callType, hostName) {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: callType === "video"
    });
    document.getElementById("local-video").srcObject = localStream;
    activeCallRoomId = roomId;

    document.getElementById("active-call-title").textContent = title;
    document.getElementById("call-overlay").classList.remove("hidden");

    socket.emit("join_call_room", {
      room_id: roomId,
      uid: currentUser.uid,
      name: selfProfile?.display_name || "Member",
      room_title: title,
      call_type: callType,
      host_name: hostName
    });
  } catch (err) {
    alert("Microphone/Camera permission denied: " + err.message);
  }
}

socket.on("existing_call_peers", async (peers) => {
  for (const peer of peers) {
    const pc = createPeerConnection(peer.socketId, peer.name);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_signal", { to: peer.socketId, signal: { sdp: pc.localDescription } });
  }
  updateParticipantCount();
});

socket.on("user_joined_call", ({ socketId, name }) => {
  createPeerConnection(socketId, name);
  updateParticipantCount();
});

socket.on("webrtc_signal", async ({ from, signal }) => {
  let pc = peerConnections.get(from);
  if (!pc) pc = createPeerConnection(from, "Participant");

  if (signal.sdp) {
    await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    if (signal.sdp.type === "offer") {
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit("webrtc_signal", { to: from, signal: { sdp: pc.localDescription } });
    }
  } else if (signal.candidate) {
    await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
  }
});

socket.on("user_left_call", ({ socketId }) => {
  const pc = peerConnections.get(socketId);
  if (pc) pc.close();
  peerConnections.delete(socketId);
  const tile = document.getElementById("tile_" + socketId);
  if (tile) tile.remove();
  updateParticipantCount();
});

function createPeerConnection(remoteSocketId, remoteName) {
  if (peerConnections.has(remoteSocketId)) return peerConnections.get(remoteSocketId);

  const pc = new RTCPeerConnection(ICE_CONFIG);
  peerConnections.set(remoteSocketId, pc);

  if (localStream) {
    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  }

  pc.onicecandidate = (e) => {
    if (e.candidate) {
      socket.emit("webrtc_signal", { to: remoteSocketId, signal: { candidate: e.candidate } });
    }
  };

  pc.ontrack = (e) => {
    let tile = document.getElementById("tile_" + remoteSocketId);
    if (!tile) {
      tile = document.createElement("div");
      tile.className = "video-tile";
      tile.id = "tile_" + remoteSocketId;
      tile.innerHTML = `<video autoplay playsinline></video><span class="tile-label">${escapeHtml(remoteName)}</span>`;
      document.getElementById("video-grid").appendChild(tile);
    }
    tile.querySelector("video").srcObject = e.streams[0];
  };

  return pc;
}

function updateParticipantCount() {
  document.getElementById("active-call-count").textContent =
    `${peerConnections.size + 1} participant(s)`;
}

function leaveCall() {
  if (activeCallRoomId) {
    socket.emit("leave_call_room", { room_id: activeCallRoomId });
    activeCallRoomId = null;
  }
  peerConnections.forEach((pc) => pc.close());
  peerConnections.clear();

  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }

  document.querySelectorAll(".video-tile[id^='tile_']").forEach((el) => el.remove());
  document.getElementById("call-overlay").classList.add("hidden");
}

document.getElementById("leave-call-btn").onclick = leaveCall;

document.getElementById("toggle-mic-btn").onclick = (e) => {
  if (!localStream) return;
  const track = localStream.getAudioTracks()[0];
  if (track) {
    track.enabled = !track.enabled;
    e.target.textContent = track.enabled ? "Mute Mic" : "Unmute Mic";
  }
};

document.getElementById("toggle-cam-btn").onclick = (e) => {
  if (!localStream) return;
  const track = localStream.getVideoTracks()[0];
  if (track) {
    track.enabled = !track.enabled;
    e.target.textContent = track.enabled ? "Camera Off" : "Camera On";
  }
};

// Helpers
function renderAvatar(el, name, url) {
  if (url) {
    el.innerHTML = `<img src="${url}" alt="">`;
  } else {
    el.textContent = (name || "U")[0].toUpperCase();
  }
}

function formatTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}
