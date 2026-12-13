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

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

const authScreen = document.getElementById("auth-screen");
const chatScreen = document.getElementById("chat-screen");
const authStatus = document.getElementById("auth-status");
const userLabel = document.getElementById("user-label");
const serverStatus = document.getElementById("server-status");
const messagesEl = document.getElementById("messages");
const msgInput = document.getElementById("msg-input");
const chatIdInput = document.getElementById("chat-id-input");
const fileInput = document.getElementById("file-input");

let currentUser = null;
let activeChatId = chatIdInput.value.trim() || "room-1";

const socket = io(RENDER_SERVER_URL, {
  transports: ["websocket", "polling"]
});

socket.on("connect", () => {
  serverStatus.textContent = "Online • Room: " + activeChatId;
  socket.emit("join_chat", activeChatId);
});

socket.on("disconnect", () => {
  serverStatus.textContent = "Reconnecting...";
});

socket.on("new_message", (msg) => {
  renderMessage(msg);
});

socket.on("message_error", (err) => {
  alert("Error: " + (err.error || "Message send failed"));
});

function renderMessage(msg) {
  const div = document.createElement("div");
  const isMe = currentUser && msg.sender_uid === currentUser.uid;
  div.className = "msg" + (isMe ? " me" : "");

  const senderText = isMe ? "You" : (msg.sender_uid || "User");
  let mediaHtml = "";
  if (msg.media_url && msg.media_type === "image") {
    mediaHtml = `<img src="${msg.media_url}" alt="media" />`;
  } else if (msg.media_url) {
    mediaHtml = `<a href="${msg.media_url}" target="_blank" style="color:#53bdeb;">Open Media</a>`;
  }

  div.innerHTML = `<small>${senderText}</small>${msg.text ? escapeHtml(msg.text) : ""}${mediaHtml}`;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

// Auth actions
document.getElementById("google-login-btn").onclick = async () => {
  try {
    authStatus.textContent = "Signing in...";
    await signInWithPopup(auth, provider);
  } catch (e) {
    authStatus.textContent = e.message;
  }
};

document.getElementById("login-btn").onclick = async () => {
  const email = document.getElementById("email-input").value.trim();
  const pass = document.getElementById("password-input").value;
  try {
    authStatus.textContent = "Logging in...";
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
    chatScreen.classList.remove("hidden");
    userLabel.textContent = user.displayName || user.email || user.uid;
    socket.emit("join_chat", activeChatId);
  } else {
    chatScreen.classList.add("hidden");
    authScreen.classList.remove("hidden");
    authStatus.textContent = "";
  }
});

// Join room
document.getElementById("join-room-btn").onclick = () => {
  const newRoom = chatIdInput.value.trim();
  if (!newRoom) return;
  activeChatId = newRoom;
  messagesEl.innerHTML = "";
  socket.emit("join_chat", activeChatId);
  serverStatus.textContent = "Online • Room: " + activeChatId;
};

// Send text message
function sendText() {
  if (!currentUser) return;
  const text = msgInput.value.trim();
  if (!text) return;

  socket.emit("send_message", {
    chat_id: activeChatId,
    sender_uid: currentUser.uid,
    text
  });
  msgInput.value = "";
}

document.getElementById("send-btn").onclick = sendText;
msgInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") sendText();
});

// Upload media to Cloudinary & send
fileInput.onchange = async () => {
  if (!currentUser || !fileInput.files.length) return;
  const file = fileInput.files[0];
  const isVideo = file.type.startsWith("video/");
  const endpointType = isVideo ? "video" : "image";

  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

  serverStatus.textContent = "Uploading media...";
  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/${endpointType}/upload`,
      { method: "POST", body: formData }
    );
    const data = await res.json();
    if (data.secure_url) {
      socket.emit("send_message", {
        chat_id: activeChatId,
        sender_uid: currentUser.uid,
        text: "",
        media_url: data.secure_url,
        media_type: isVideo ? "video" : "image"
      });
    } else {
      alert("Upload failed: " + (data.error?.message || "Unknown error"));
    }
  } catch (err) {
    alert("Upload error: " + err.message);
  } finally {
    fileInput.value = "";
    serverStatus.textContent = "Online • Room: " + activeChatId;
  }
};
  
