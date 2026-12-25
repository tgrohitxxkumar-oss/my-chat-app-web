const GUEST_UID_KEY = "velochat_guest_uid_v1";

function getOrCreateGuestUid() {
  let uid = localStorage.getItem(GUEST_UID_KEY);
  if (!uid) {
    uid = "guest_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
    localStorage.setItem(GUEST_UID_KEY, uid);
  }
  return uid;
}

const previewEl = document.getElementById("guest-id-preview");
const statusEl = document.getElementById("login-status");
const btn = document.getElementById("guest-login-btn");

const existingUid = localStorage.getItem(GUEST_UID_KEY);
if (existingUid && previewEl) {
  previewEl.textContent = existingUid;
}

btn?.addEventListener("click", () => {
  const uid = getOrCreateGuestUid();
  if (previewEl) previewEl.textContent = uid;
  if (statusEl) statusEl.textContent = "Opening app...";
  const target = new URL("./index.html", location.href);
  target.searchParams.set("guest", "1");
  window.location.replace(target.toString());
});
