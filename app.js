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
let myProfile = null;
let allUsers = [];
let friendships = [];
let blocks = [];
let favourites = [];

let activeFilter = "all";
let selectedContact = null;
let loadedCropImg = null;
let croppedBlob = null;
let removePhotoFlag = false;

const SESSION_KEY = "pulse_session_id_v1";
function getSessionId() {
  let sid = localStorage.getItem(SESSION_KEY);
  if (!sid) {
    sid = "sess_" + Math.random().toString(36).slice(2) + "_" + Date.now().toString(36);
    localStorage.setItem(SESSION_KEY, sid);
  }
  return sid;
}

const authScreen = document.getElementById("auth-screen");
const appScreen = document.getElementById("app-screen");
const authMsg = document.getElementById("auth-msg");
const connBanner = document.getElementById("conn-banner");
const connText = document.getElementById("conn-text");
const guestBanner = document.getElementById("guest-banner");
const toastEl = document.getElementById("feedback-toast");

function showToast(msg) {
  if (!msg) return;
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add("hidden"), 2500);
}

function syncUserNow() {
  if (!fbUser || !socket.connected) return;
  socket.emit("auth_register", {
    uid: fbUser.uid,
    email: fbUser.email || "",
    display_name: fbUser.displayName || (fbUser.isAnonymous ? "Guest" : fbUser.email?.split("@")[0] || "Member"),
    avatar_url: fbUser.photoURL || "",
    is_guest: Boolean(fbUser.isAnonymous),
    session_id: getSessionId(),
    device_label: navigator.platform || "Android/Web"
  });
}

// Auth
document.getElementById("btn-google").onclick = async () => {
  try { authMsg.textContent = "Signing in with Google..."; await signInWithPopup(auth, googleProvider); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-guest").onclick = async () => {
  try { authMsg.textContent = "Starting guest session..."; await signInAnonymously(auth); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-login").onclick = async () => {
  const email = document.getElementById("auth-email").value.trim();
  const pass = document.getElementById("auth-pass").value;
  if (!email || !pass) { authMsg.textContent = "Enter email and password."; return; }
  try { authMsg.textContent = "Signing in..."; await signInWithEmailAndPassword(auth, email, pass); }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-signup").onclick = async () => {
  const email = document.getElementById("auth-email").value.trim();
  const pass = document.getElementById("auth-pass").value;
  if (!email || pass.length < 6) { authMsg.textContent = "Enter a valid email and 6+ char password."; return; }
  try {
    authMsg.textContent = "Creating account...";
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    if (cred.user) {
      await sendEmailVerification(cred.user);
      authMsg.textContent = "Account created. Verification email sent.";
    }
  } catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-reset-pass").onclick = async () => {
  const email = document.getElementById("auth-email").value.trim();
  if (!email) { authMsg.textContent = "Enter your email first."; return; }
  try { await sendPasswordResetEmail(auth, email); authMsg.textContent = "Password reset email sent."; }
  catch (e) { authMsg.textContent = e.message; }
};
document.getElementById("btn-upgrade-google").onclick = async () => {
  if (!fbUser || !fbUser.isAnonymous) return;
  try {
    const res = await linkWithPopup(fbUser, googleProvider);
    fbUser = res.user;
    guestBanner.classList.add("hidden");
    syncUserNow();
  } catch (e) { alert(e.message); }
};
document.getElementById("btn-logout").onclick = () => signOut(auth);

onAuthStateChanged(auth, (u) => {
  fbUser = u;
  if (u) {
    authScreen.classList.add("hidden");
    appScreen.classList.remove("hidden");
    guestBanner.classList.toggle("hidden", !u.isAnonymous);
    if (socket.connected) {
      connBanner.classList.add("hidden");
      syncUserNow();
    } else {
      connBanner.classList.remove("hidden");
      connText.textContent = "Connecting to server...";
    }
  } else {
    myProfile = null;
    appScreen.classList.add("hidden");
    authScreen.classList.remove("hidden");
    authMsg.textContent = "";
  }
});

socket.on("connect", () => { connBanner.classList.add("hidden"); syncUserNow(); });
socket.on("disconnect", () => {
  if (fbUser) { connBanner.classList.remove("hidden"); connText.textContent = "Disconnected. Reconnecting..."; }
});
document.getElementById("btn-retry-conn").onclick = () => { socket.connect(); syncUserNow(); };
socket.on("auth_error", (m) => { connBanner.classList.remove("hidden"); connText.textContent = m; });
socket.on("contact_feedback", (m) => showToast(m));

socket.on("profile_ready", (p) => {
  if (!p) return;
  myProfile = p;
  const shownName = p.display_name || p.name || p.username || "Member";
  document.getElementById("me-name").textContent = shownName;
  document.getElementById("me-id-line").textContent = `@${p.username} • ID: ${p.perm_id}`;
  setAvatar(document.getElementById("me-avatar"), shownName, p.avatar_url, Boolean(p.is_online));
});

socket.on("contacts_state", (st) => {
  allUsers = st.users || [];
  friendships = st.friendships || [];
  blocks = st.blocks || [];
  favourites = st.favourites || [];
  renderContacts();
});

function pairKey(a, b) { return [String(a), String(b)].sort().join("__"); }

function getRel(otherUid) {
  if (!fbUser) return { state: "none" };
  const f = friendships.find((x) => x.pair_key === pairKey(fbUser.uid, otherUid));
  if (!f) return { state: "none" };
  if (f.status === "accepted") return { state: "friends" };
  if (f.status === "pending") {
    return { state: f.requester_uid === fbUser.uid ? "outgoing" : "incoming" };
  }
  return { state: "none" };
}

function isBlockedByMe(otherUid) {
  if (!fbUser) return false;
  return blocks.some((b) => b.blocker_uid === fbUser.uid && b.blocked_uid === otherUid);
}

function isFav(otherUid) {
  if (!fbUser) return false;
  return favourites.some((v) => v.owner_uid === fbUser.uid && v.target_uid === otherUid);
}

function formatLastSeen(iso, isOnline) {
  if (isOnline) return "Online";
  if (!iso) return "Offline";
  const d = new Date(iso);
  return "Last seen " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + " (" + d.toLocaleDateString() + ")";
}

function renderContacts() {
  const others = allUsers.filter((u) => !fbUser || u.uid !== fbUser.uid);
  const friendCount = others.filter((u) => getRel(u.uid).state === "friends").length;
  const reqCount = others.filter((u) => getRel(u.uid).state === "incoming").length;
  const favCount = others.filter((u) => isFav(u.uid)).length;
  const blkCount = others.filter((u) => isBlockedByMe(u.uid)).length;

  document.getElementById("cnt-all").textContent = others.length;
  document.getElementById("cnt-friends").textContent = friendCount;
  document.getElementById("cnt-req").textContent = reqCount;
  document.getElementById("cnt-favs").textContent = favCount;
  document.getElementById("cnt-blocked").textContent = blkCount;

  const q = document.getElementById("contact-search").value.trim().toLowerCase();
  const filtered = others.filter((u) => {
    const rel = getRel(u.uid).state;
    const bl = isBlockedByMe(u.uid);
    const fv = isFav(u.uid);

    if (activeFilter === "friends" && rel !== "friends") return false;
    if (activeFilter === "requests" && rel !== "incoming") return false;
    if (activeFilter === "favs" && !fv) return false;
    if (activeFilter === "blocked" && !bl) return false;

    if (!q) return true;
    const uName = u.display_name || u.name || "";
    return (
      uName.toLowerCase().includes(q) ||
      (u.username || "").toLowerCase().includes(q) ||
      String(u.perm_id || "").includes(q)
    );
  });

  const listEl = document.getElementById("users-list");
  listEl.innerHTML = "";

  if (!filtered.length) {
    listEl.innerHTML = `<div class="user-card"><span class="muted-xs">No users match this filter or search.</span></div>`;
    return;
  }

  filtered.forEach((u) => {
    const rel = getRel(u.uid).state;
    const bl = isBlockedByMe(u.uid);
    const fv = isFav(u.uid);
    const shownName = u.display_name || u.name || u.username || "Member";

    const card = document.createElement("div");
    card.className = "user-card";

    const top = document.createElement("div");
    top.className = "uc-top";

    const left = document.createElement("div");
    left.className = "uc-left";
    const av = document.createElement("div");
    av.className = "avatar";
    setAvatar(av, shownName, u.avatar_url, Boolean(u.is_online));

    const meta = document.createElement("div");
    meta.innerHTML = `
      <strong>${esc(shownName)}</strong>
      <span class="muted-xs selectable">@${esc(u.username)} • ID: ${esc(u.perm_id)}</span>
      <span class="muted-xs">${esc(formatLastSeen(u.last_seen, Boolean(u.is_online)))}</span>
    `;
    left.appendChild(av);
    left.appendChild(meta);
    left.onclick = () => openContactModal(u);

    const statusPill = document.createElement("span");
    statusPill.className = "pill" + (u.is_online ? " on" : "");
    statusPill.textContent = u.is_online ? "Online" : "Offline";

    top.appendChild(left);
    top.appendChild(statusPill);

    const actions = document.createElement("div");
    actions.className = "uc-actions";

    if (!bl) {
      if (rel === "none") {
        actions.appendChild(makeBtn("Add Friend", "btn btn-primary sm", () =>
          socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "send" })
        ));
      } else if (rel === "outgoing") {
        actions.appendChild(makeBtn("Cancel Request", "btn btn-soft sm", () =>
          socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "cancel" })
        ));
      } else if (rel === "incoming") {
        actions.appendChild(makeBtn("Accept", "btn btn-primary sm", () =>
          socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "accept" })
        ));
        actions.appendChild(makeBtn("Reject", "btn btn-soft sm", () =>
          socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "reject" })
        ));
      } else if (rel === "friends") {
        actions.appendChild(makeBtn("Remove Friend", "btn btn-soft sm", () =>
          socket.emit("friend_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: "remove" })
        ));
      }
    }

    actions.appendChild(makeBtn(fv ? "Unfavourite" : "Favourite", "btn btn-soft sm", () =>
      socket.emit("fav_toggle", { owner_uid: fbUser.uid, target_uid: u.uid })
    ));

    actions.appendChild(makeBtn(bl ? "Unblock" : "Block", "btn btn-soft sm", () =>
      socket.emit("block_action", { actor_uid: fbUser.uid, target_uid: u.uid, action: bl ? "unblock" : "block" })
    ));

    actions.appendChild(makeBtn("Details", "btn btn-soft sm", () => openContactModal(u)));

    card.appendChild(top);
    card.appendChild(actions);
    listEl.appendChild(card);
  });
}

function makeBtn(label, cls, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = label;
  b.onclick = onClick;
  return b;
}

document.getElementById("contact-search").oninput = renderContacts;

document.querySelectorAll(".fbtn").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".fbtn").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    activeFilter = b.dataset.filter;
    renderContacts();
  };
});

// Invite & Contact Share
document.getElementById("btn-invite-app").onclick = async () => {
  const url = `${location.origin}${location.pathname}?ref=${encodeURIComponent(myProfile?.perm_id || "")}`;
  try { await navigator.clipboard.writeText(url); showToast("Invite link copied."); }
  catch { prompt("Invite link:", url); }
};

const contactModal = document.getElementById("contact-modal");
function openContactModal(u) {
  selectedContact = u;
  const shownName = u.display_name || u.name || u.username || "Member";
  document.getElementById("cm-title").textContent = shownName;
  document.getElementById("cm-report-reason").value = "";
  document.getElementById("cm-body").innerHTML = `
    <div><strong>Permanent ID:</strong> <span class="selectable">${esc(u.perm_id)}</span></div>
    <div><strong>Username:</strong> <span class="selectable">@${esc(u.username)}</span></div>
    <div><strong>Status:</strong> ${esc(formatLastSeen(u.last_seen, Boolean(u.is_online)))}</div>
    <div><strong>Bio:</strong> <span class="selectable">${esc(u.bio || "-")}</span></div>
    <div><strong>Website:</strong> <span class="selectable">${esc(u.website || "-")}</span></div>
  `;
  contactModal.classList.remove("hidden");
}
document.getElementById("close-contact-modal").onclick = () => contactModal.classList.add("hidden");

document.getElementById("cm-share-btn").onclick = async () => {
  if (!selectedContact) return;
  const shownName = selectedContact.display_name || selectedContact.name || selectedContact.username;
  const info = `${shownName} (@${selectedContact.username}) • ID: ${selectedContact.perm_id}`;
  try { await navigator.clipboard.writeText(info); showToast("Contact copied."); }
  catch { prompt("Contact:", info); }
};

document.getElementById("cm-report-btn").onclick = () => {
  if (!selectedContact || !fbUser) return;
  const reason = document.getElementById("cm-report-reason").value.trim() || "Reported from directory";
  socket.emit("report_user", { reporter_uid: fbUser.uid, reported_uid: selectedContact.uid, reason });
  contactModal.classList.add("hidden");
};

// Profile Modal + Crop
const profileModal = document.getElementById("profile-modal");
const cropCanvas = document.getElementById("crop-canvas");
const cropCtx = cropCanvas.getContext("2d");

function openProfileModal() {
  if (!myProfile) return;
  croppedBlob = null;
  loadedCropImg = null;
  removePhotoFlag = false;
  cropCanvas.classList.add("hidden");
  document.getElementById("crop-controls").classList.add("hidden");
  document.getElementById("edit-photo-file").value = "";
  document.getElementById("edit-perm-id").textContent = myProfile.perm_id;
  document.getElementById("edit-name").value = myProfile.display_name || myProfile.name || "";
  document.getElementById("edit-username").value = myProfile.username || "";
  document.getElementById("edit-bio").value = myProfile.bio || "";
  document.getElementById("edit-birthday").value = myProfile.birthday || "";
  document.getElementById("edit-website").value = myProfile.website || "";
  document.getElementById("edit-status").textContent = "";

  const histBox = document.getElementById("old-avatars");
  histBox.innerHTML = "";
  delete histBox.dataset.chosen;
  (Array.isArray(myProfile.avatar_history) ? myProfile.avatar_history : []).forEach((url) => {
    const img = document.createElement("img");
    img.src = url;
    img.className = "old-av-thumb";
    img.onclick = () => {
      removePhotoFlag = false;
      croppedBlob = null;
      histBox.dataset.chosen = url;
      document.getElementById("edit-status").textContent = "Previous photo selected. Click Save Profile.";
    };
    histBox.appendChild(img);
  });
  profileModal.classList.remove("hidden");
}

document.getElementById("open-profile-card").onclick = openProfileModal;
document.getElementById("btn-edit-profile").onclick = openProfileModal;
document.getElementById("close-profile-modal").onclick = () => profileModal.classList.add("hidden");

function drawCrop() {
  if (!loadedCropImg) return;
  const zoom = parseFloat(document.getElementById("crop-zoom").value || "1");
  const size = cropCanvas.width;
  cropCtx.clearRect(0, 0, size, size);
  const minSide = Math.min(loadedCropImg.width, loadedCropImg.height);
  const cropSide = minSide / zoom;
  cropCtx.drawImage(loadedCropImg, (loadedCropImg.width - cropSide) / 2, (loadedCropImg.height - cropSide) / 2, cropSide, cropSide, 0, 0, size, size);
  cropCanvas.toBlob((b) => { croppedBlob = b; }, "image/jpeg", 0.9);
}

document.getElementById("edit-photo-file").onchange = (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  removePhotoFlag = false;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      loadedCropImg = img;
      document.getElementById("crop-zoom").value = "1";
      cropCanvas.classList.remove("hidden");
      document.getElementById("crop-controls").classList.remove("hidden");
      drawCrop();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
};
document.getElementById("crop-zoom").oninput = drawCrop;
document.getElementById("btn-remove-photo").onclick = () => {
  removePhotoFlag = true;
  croppedBlob = null;
  loadedCropImg = null;
  cropCanvas.classList.add("hidden");
  document.getElementById("crop-controls").classList.add("hidden");
  document.getElementById("edit-status").textContent = "Click Save Profile to remove photo.";
};

async function uploadToCloudinary(blobOrFile) {
  const fd = new FormData();
  fd.append("file", blobOrFile, "avatar.jpg");
  fd.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method: "POST", body: fd });
  const data = await res.json();
  return data.secure_url || null;
}

document.getElementById("btn-save-profile").onclick = async () => {
  if (!fbUser || !myProfile) return;
  const st = document.getElementById("edit-status");
  st.textContent = "Saving...";
  let avatarUrl = myProfile.avatar_url || "";
  const chosenOld = document.getElementById("old-avatars").dataset.chosen;

  if (removePhotoFlag) avatarUrl = "";
  else if (croppedBlob) {
    const up = await uploadToCloudinary(croppedBlob);
    if (!up) { st.textContent = "Photo upload failed."; return; }
    avatarUrl = up;
  } else if (chosenOld) avatarUrl = chosenOld;

  socket.emit("profile_update", {
    uid: fbUser.uid,
    display_name: document.getElementById("edit-name").value,
    username: document.getElementById("edit-username").value,
    bio: document.getElementById("edit-bio").value,
    birthday: document.getElementById("edit-birthday").value,
    website: document.getElementById("edit-website").value,
    avatar_url: avatarUrl,
    remove_avatar: removePhotoFlag
  });
};

socket.on("profile_result", (res) => {
  const st = document.getElementById("edit-status");
  if (res?.ok) {
    st.textContent = res.message || "Saved";
    setTimeout(() => profileModal.classList.add("hidden"), 450);
  } else {
    st.textContent = res?.error || "Could not save profile.";
  }
});

document.querySelectorAll(".bnav").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll(".bnav").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    if (b.dataset.nav !== "chats") {
      showToast(`${b.dataset.nav.toUpperCase()} will be added in upcoming phases.`);
    }
  };
});

function setAvatar(el, name, url, online) {
  const ch = (name || "U")[0].toUpperCase();
  el.innerHTML = (url ? `<img src="${esc(url)}" alt="">` : esc(ch)) + `<span class="sdot ${online ? "online" : ""}"></span>`;
}
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
