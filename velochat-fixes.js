/* VeloChat Runtime Fixes: QR full-screen card + shim/fallback, Custom Glass Date Picker, Call camera/controls, Auth & dead-button wiring */
(() => {
  const FB_CONFIG_KEY = "velochat_fb_config_v1";
  const GUEST_UID_KEY = "velochat_guest_uid_v1";
  const QR_THEME_KEY = "velochat_qr_theme_v1";

  function toast(msg) {
    const b = document.getElementById("toast-pill");
    if (!b) return;
    b.textContent = msg;
    b.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => b.classList.add("hidden"), 2400);
  }

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderQrFallback(canvas, text, opts) {
    const fbImg = document.getElementById("qr-fallback-img");
    const size = (opts && opts.width) || 224;
    const src = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=4&color=000000&bgcolor=ffffff&data=${encodeURIComponent(text)}`;
    if (!fbImg) return;
    fbImg.crossOrigin = "anonymous";
    fbImg.onload = () => {
      try {
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(fbImg, 0, 0, canvas.width, canvas.height);
        fbImg.classList.add("hidden");
        canvas.classList.remove("hidden");
      } catch {
        canvas.classList.add("hidden");
        fbImg.classList.remove("hidden");
      }
    };
    fbImg.onerror = () => toast("QR load failed");
    fbImg.src = src;
  }

  window.QRCode = {
    toCanvas(canvas, text, opts, cb) {
      const done = typeof cb === "function" ? cb : () => {};
      if (!canvas) return done(new Error("Missing canvas"));
      const fbImg = document.getElementById("qr-fallback-img");
      if (fbImg) fbImg.classList.add("hidden");
      canvas.classList.remove("hidden");
      const size = (opts && opts.width) || 224;
      canvas.width = size;
      canvas.height = size;
      if (typeof window.QRious === "function") {
        try {
          new window.QRious({
            element: canvas,
            value: String(text || ""),
            size,
            level: "H",
            foreground: "#000000",
            background: "#ffffff",
            padding: 8
          });
          return done(null);
        } catch {}
      }
      renderQrFallback(canvas, String(text || ""), opts);
      return done(null);
    }
  };

  function upgradeQrScreenUI() {
    const bd = document.getElementById("qr-backdrop");
    const sheet = bd?.querySelector(".glass-sheet");
    if (!bd || !sheet || sheet.dataset.qrUpgraded === "1") return;
    sheet.dataset.qrUpgraded = "1";

    // Decorative ambient dots layer
    const dots = document.createElement("div");
    dots.className = "qr-dots-layer";
    sheet.prepend(dots);

    // Top-right Scan QR pill button
    const head = sheet.querySelector(".sheet-head");
    if (head && !head.querySelector(".qr-top-scan-pill")) {
      const scanPill = document.createElement("button");
      scanPill.type = "button";
      scanPill.className = "qr-top-scan-pill";
      scanPill.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v3M14 20h6"/></svg><span>Scan QR</span>`;
      scanPill.onclick = () => document.getElementById("btn-qr-scan")?.click();
      head.appendChild(scanPill);
    }

    // Bottom icon buttons: Share (left), 3-Theme Pill (center), Save/Download (right)
    const shareBtn = document.getElementById("btn-qr-share");
    const saveBtn = document.getElementById("btn-qr-save");
    const bottomRow = shareBtn?.parentElement;
    if (shareBtn) {
      shareBtn.setAttribute("aria-label", "Share");
      shareBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M15 5l5 5-5 5"/><path d="M4 19v-3a6 6 0 0 1 6-6h10"/></svg>`;
    }
    if (saveBtn) {
      saveBtn.setAttribute("aria-label", "Save");
      saveBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
    }

    if (bottomRow && !bottomRow.querySelector(".qr-theme-pill")) {
      const pill = document.createElement("div");
      pill.className = "qr-theme-pill";
      const themes = [
        { key: "dark", title: "Dark", svg: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>` },
        { key: "blue", title: "Blue", svg: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>` },
        { key: "light", title: "Light", svg: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>` }
      ];
      const applyTheme = (k) => {
        bd.classList.remove("qr-theme-blue", "qr-theme-light");
        if (k === "blue") bd.classList.add("qr-theme-blue");
        else if (k === "light") bd.classList.add("qr-theme-light");
        localStorage.setItem(QR_THEME_KEY, k);
        pill.querySelectorAll(".qr-theme-btn").forEach((b) => b.classList.toggle("active", b.dataset.t === k));
      };
      themes.forEach((th) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "qr-theme-btn";
        b.dataset.t = th.key;
        b.title = th.title;
        b.innerHTML = th.svg;
        b.onclick = () => applyTheme(th.key);
        pill.appendChild(b);
      });
      bottomRow.insertBefore(pill, saveBtn);
      applyTheme(localStorage.getItem(QR_THEME_KEY) || "dark");
    }
  }

  const FB_PROJECT_ID = "my-chat-app-6b808";
  const DEFAULT_FB_CONFIG = {
    apiKey: "AIzaSyCDgBBirCP0wg0Z8Pc0e4s0AmTO8lQ-PQg",
    authDomain: FB_PROJECT_ID + ".firebaseapp.com",
    projectId: FB_PROJECT_ID,
    storageBucket: FB_PROJECT_ID + ".firebasestorage.app",
    messagingSenderId: "826925022460",
    appId: "1:826925022460:web:c248ee8d3c771e6baeeb79"
  };

  function getSavedFirebaseConfig() {
    if (window.VELOCHAT_FIREBASE_CONFIG?.apiKey) return window.VELOCHAT_FIREBASE_CONFIG;
    try {
      const raw = localStorage.getItem(FB_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.apiKey && parsed?.authDomain) return parsed;
      }
    } catch {}
    return DEFAULT_FB_CONFIG;
  }

  let __vcFbInstance = null;
  let __vcRealUser = null;
  let __vcSocketHooked = false;

  function getVcSessionId() {
    try {
      let s = localStorage.getItem("velochat_sid_main");
      if (!s) {
        s = "vc_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem("velochat_sid_main", s);
      }
      return s;
    } catch {
      return "vc_" + Date.now().toString(36);
    }
  }

  function emitRealAuth(user) {
    if (!user || typeof socket === "undefined" || !socket) return;
    const payload = {
      uid: user.uid,
      email: user.email || "",
      display_name: user.displayName || (user.email ? user.email.split("@")[0] : "User"),
      avatar_url: user.photoURL || "",
      is_guest: false,
      session_id: getVcSessionId(),
      device_label: navigator.platform || "Android"
    };
    if (socket.connected) {
      socket.emit("auth_register", payload);
      document.getElementById("conn-banner")?.classList.add("hidden");
    } else {
      document.getElementById("conn-banner")?.classList.remove("hidden");
    }
  }

  function enterFirebaseUser(user) {
    if (!user) return;
    __vcRealUser = user;
    const normalized = {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || (user.email ? user.email.split("@")[0] : "User"),
      photoURL: user.photoURL || "",
      isAnonymous: false
    };
    try {
      if (typeof fbUser !== "undefined") fbUser = normalized;
    } catch {}
    window.fbUser = normalized;

    document.getElementById("auth-screen")?.classList.add("hidden");
    document.getElementById("guest-banner")?.classList.add("hidden");
    document.getElementById("app-screen")?.classList.remove("hidden");
    const msg = document.getElementById("auth-msg");
    if (msg) msg.textContent = "";

    // Override app.js syncIdentity so reconnects keep is_guest: false and real email/avatar
    if (!__vcSocketHooked) {
      __vcSocketHooked = true;
      window.syncIdentity = () => {
        if (__vcRealUser) emitRealAuth(__vcRealUser);
      };
      if (typeof socket !== "undefined" && socket?.on) {
        socket.on("connect", () => {
          if (__vcRealUser) setTimeout(() => emitRealAuth(__vcRealUser), 60);
        });
      }
    }
    emitRealAuth(normalized);
  }

  function formatAuthError(e) {
    const code = e?.code || "";
    if (code === "auth/unauthorized-domain") {
      return `Add "${location.hostname}" in Firebase Console → Auth → Authorized domains.`;
    }
    if (code === "auth/operation-not-allowed") {
      return "Enable this sign-in method in Firebase Console → Authentication → Sign-in method.";
    }
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      return "Sign-in cancelled.";
    }
    return e?.message || "Sign-in failed";
  }

  async function loadFirebaseAuth() {
    if (__vcFbInstance) return __vcFbInstance;
    const cfg = getSavedFirebaseConfig();
    if (!cfg) return null;
    const { initializeApp, getApps } = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
    const authMod = await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js");
    const app = getApps().length ? getApps()[0] : initializeApp(cfg);
    __vcFbInstance = { auth: authMod.getAuth(app), ...authMod };
    return __vcFbInstance;
  }

  function triggerGuest() {
    document.getElementById("btn-guest")?.click();
  }

  function openSimpleSheet(title, buildFn) {
    const t = document.getElementById("sheet-title");
    const body = document.getElementById("sheet-body");
    const bd = document.getElementById("sheet-backdrop");
    if (!t || !body || !bd) return;
    t.textContent = title;
    body.innerHTML = "";
    const close = () => bd.classList.add("hidden");
    buildFn(body, close);
    bd.classList.remove("hidden");
  }

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function openCustomDatePicker(inputEl) {
    const now = new Date();
    const curVal = inputEl.value;
    let selected = curVal && /^\d{4}-\d{2}-\d{2}$/.test(curVal)
      ? new Date(curVal + "T12:00:00")
      : new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let viewYear = selected.getFullYear();
    let viewMonth = selected.getMonth();

    const pad = (n) => String(n).padStart(2, "0");
    const fmtIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    openSimpleSheet("Select Date", (box, close) => {
      const card = document.createElement("div");
      card.className = "dp-card";
      box.appendChild(card);

      const render = () => {
        const firstDay = new Date(viewYear, viewMonth, 1);
        const startOffset = (firstDay.getDay() + 6) % 7;
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

        let pickerMode = "days";
        const renderPicker = () => {
          const fDay = new Date(viewYear, viewMonth, 1).getDay();
          const sOff = (fDay + 6) % 7;
          const dInM = new Date(viewYear, viewMonth + 1, 0).getDate();
          let bodyHtml = "";
          if (pickerMode === "months") {
            bodyHtml = `<div class="dp-pop-grid">${MONTHS.map((m, i) =>
              `<button type="button" class="dp-pop-item${i === viewMonth ? " selected" : ""}" data-m="${i}">${m.slice(0, 3)}</button>`
            ).join("")}</div>`;
          } else if (pickerMode === "years") {
            let yrs = "";
            for (let y = now.getFullYear() + 2; y >= 1940; y--) {
              yrs += `<button type="button" class="dp-pop-item${y === viewYear ? " selected" : ""}" data-y="${y}">${y}</button>`;
            }
            bodyHtml = `<div class="dp-pop-grid dp-pop-scroll">${yrs}</div>`;
          } else {
            let gHtml = "";
            for (let i = 0; i < sOff; i++) gHtml += `<button type="button" class="dp-day empty" disabled></button>`;
            for (let d = 1; d <= dInM; d++) {
              const isToday = d === now.getDate() && viewMonth === now.getMonth() && viewYear === now.getFullYear();
              const isSel = selected && d === selected.getDate() && viewMonth === selected.getMonth() && viewYear === selected.getFullYear();
              gHtml += `<button type="button" class="dp-day${isSel ? " selected" : isToday ? " today" : ""}" data-d="${d}">${d}</button>`;
            }
            bodyHtml = `<div class="dp-weekdays"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="dp-grid">${gHtml}</div>`;
          }

          card.innerHTML = `
            <div class="dp-head">
              <button type="button" class="icon-xs" id="dp-prev" aria-label="Previous month">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="15 18 9 12 15 6"/></svg>
              </button>
              <div class="dp-years" style="flex:1;justify-content:center;padding:0 6px;">
                <button type="button" class="dp-pill-btn${pickerMode === "months" ? " active" : ""}" id="dp-month-btn">${MONTHS[viewMonth]}</button>
                <button type="button" class="dp-pill-btn${pickerMode === "years" ? " active" : ""}" id="dp-year-btn">${viewYear}</button>
              </div>
              <button type="button" class="icon-xs" id="dp-next" aria-label="Next month">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
            </div>
            ${bodyHtml}
            <div class="dp-actions">
              <button type="button" class="btn btn-soft flex-1" id="dp-clear">Clear</button>
              <button type="button" class="btn btn-soft flex-1" id="dp-cancel">Cancel</button>
              <button type="button" class="btn btn-primary flex-1" id="dp-ok">Done</button>
            </div>
          `;

          card.querySelector("#dp-prev").onclick = () => {
            pickerMode = "days";
            viewMonth -= 1;
            if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
            renderPicker();
          };
          card.querySelector("#dp-next").onclick = () => {
            pickerMode = "days";
            viewMonth += 1;
            if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
            renderPicker();
          };
          card.querySelector("#dp-month-btn").onclick = () => { pickerMode = pickerMode === "months" ? "days" : "months"; renderPicker(); };
          card.querySelector("#dp-year-btn").onclick = () => { pickerMode = pickerMode === "years" ? "days" : "years"; renderPicker(); };
          card.querySelectorAll(".dp-pop-item[data-m]").forEach((b) => {
            b.onclick = () => { viewMonth = Number(b.dataset.m); pickerMode = "days"; renderPicker(); };
          });
          card.querySelectorAll(".dp-pop-item[data-y]").forEach((b) => {
            b.onclick = () => { viewYear = Number(b.dataset.y); pickerMode = "days"; renderPicker(); };
          });
          card.querySelectorAll(".dp-day[data-d]").forEach((btn) => {
            btn.onclick = () => { selected = new Date(viewYear, viewMonth, Number(btn.dataset.d)); renderPicker(); };
          });
          card.querySelector("#dp-clear").onclick = () => {
            inputEl.value = "";
            inputEl.dispatchEvent(new Event("input", { bubbles: true }));
            inputEl.dispatchEvent(new Event("change", { bubbles: true }));
            close();
          };
          card.querySelector("#dp-cancel").onclick = close;
          card.querySelector("#dp-ok").onclick = () => {
            if (selected) {
              inputEl.value = fmtIso(selected);
              inputEl.dispatchEvent(new Event("input", { bubbles: true }));
              inputEl.dispatchEvent(new Event("change", { bubbles: true }));
            }
            close();
          };
        };
        renderPicker();
        return;
      };
      render();
    });
  }

  function openFirebaseSetupSheet(note) {
    const cur = getSavedFirebaseConfig();
    openSimpleSheet("Link Google / Firebase", (box, close) => {
      box.innerHTML = `
        <span class="sub-txt">${esc(note || "Paste your Firebase web config to enable Google & Email login, or continue as Guest.")}</span>
        <input id="fb_api_key" type="text" placeholder="apiKey" value="${esc(cur?.apiKey || "")}" />
        <input id="fb_auth_dom" type="text" placeholder="authDomain" value="${esc(cur?.authDomain || "")}" />
        <input id="fb_proj_id" type="text" placeholder="projectId" value="${esc(cur?.projectId || "my-chat-app-6b808")}" />
        <div class="row">
          <button id="fb_save_btn" type="button" class="btn btn-primary flex-1">Save Config</button>
          <button id="fb_guest_btn" type="button" class="btn btn-soft flex-1">Use Guest</button>
        </div>
      `;
      box.querySelector("#fb_save_btn").onclick = () => {
        const apiKey = box.querySelector("#fb_api_key").value.trim();
        const authDomain = box.querySelector("#fb_auth_dom").value.trim();
        const projectId = box.querySelector("#fb_proj_id").value.trim();
        if (!apiKey || !authDomain) { toast("Enter apiKey & authDomain"); return; }
        localStorage.setItem(FB_CONFIG_KEY, JSON.stringify({ apiKey, authDomain, projectId }));
        toast("Firebase config saved");
        close();
      };
      box.querySelector("#fb_guest_btn").onclick = () => { close(); triggerGuest(); };
    });
  }

  let facing = "user";
  let speakerMuted = false;
  let shareStream = null;
  let authIsSignup = false;

  function setLocalFallback(text) {
    const fb = document.getElementById("call-local-fallback");
    const vid = document.getElementById("call-local-vid");
    if (!fb || !vid) return;
    if (!text) {
      fb.classList.add("hidden");
      vid.classList.remove("hidden");
      return;
    }
    vid.classList.add("hidden");
    fb.classList.remove("hidden");
    fb.innerHTML = `<div class="tile-fallback-av">Y</div><span>${esc(text)}</span><button type="button" id="vc-retry-cam" class="btn btn-primary xs">Enable Camera</button>`;
    fb.querySelector("#vc-retry-cam")?.addEventListener("click", async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: facing } });
        vid.muted = true;
        vid.playsInline = true;
        vid.setAttribute("playsinline", "");
        vid.srcObject = s;
        vid.classList.toggle("mirrored", facing === "user");
        vid.play().catch(() => {});
        setLocalFallback("");
      } catch (e) {
        toast(e?.message || "Camera denied");
      }
    });
  }

  function refreshLocalTile() {
    const vid = document.getElementById("call-local-vid");
    if (!vid) return;
    vid.muted = true;
    vid.playsInline = true;
    vid.setAttribute("playsinline", "");
    const st = vid.srcObject;
    const vTrack = st && typeof st.getVideoTracks === "function" ? st.getVideoTracks()[0] : null;
    if (!vTrack || vTrack.readyState !== "live" || !vTrack.enabled) {
      setLocalFallback(vTrack ? "Camera off" : "Audio / Camera unavailable");
    } else {
      vid.classList.toggle("mirrored", facing === "user" && !shareStream);
      vid.play().catch(() => {});
      setLocalFallback("");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    upgradeQrScreenUI();

    const bday = document.getElementById("inp-birthday");
    if (bday) {
      bday.addEventListener("click", (ev) => {
        ev.preventDefault();
        bday.blur();
        openCustomDatePicker(bday);
      });
      bday.addEventListener("focus", (ev) => {
        ev.preventDefault();
        bday.blur();
        openCustomDatePicker(bday);
      });
    }

    const ensureQr = () => {
      upgradeQrScreenUI();
      const bd = document.getElementById("qr-backdrop");
      const canvas = document.getElementById("qr-canvas");
      const handleEl = document.getElementById("qr-handle");
      if (!bd || !canvas) return;
      const uid = localStorage.getItem(GUEST_UID_KEY) || "guest";
      if (!handleEl?.textContent || handleEl.textContent === "@username") {
        if (handleEl) handleEl.textContent = "@" + uid.slice(0, 14);
      }
      const payload = `${location.origin}${location.pathname}?u=${encodeURIComponent((handleEl?.textContent || uid).replace(/^@/, ""))}`;
      if (bd.classList.contains("hidden")) bd.classList.remove("hidden");
      requestAnimationFrame(() => window.QRCode.toCanvas(canvas, payload, { width: 224 }));
    };
    document.getElementById("btn-open-qr")?.addEventListener("click", () => setTimeout(ensureQr, 60));

    document.getElementById("btn-auth-mode")?.addEventListener("click", () => {
      authIsSignup = !authIsSignup;
      document.getElementById("btn-email-submit").textContent = authIsSignup ? "Create Account" : "Sign In";
      document.getElementById("btn-auth-mode").textContent = authIsSignup ? "Already have an account? Sign In" : "New here? Create account";
    });

    // Auto-restore Firebase session & handle mobile redirect sign-in
    (async () => {
      try {
        const fb = await loadFirebaseAuth();
        if (!fb) return;
        try {
          const redir = await fb.getRedirectResult(fb.auth);
          if (redir?.user) {
            enterFirebaseUser(redir.user);
            toast("Signed in with Google");
          }
        } catch (re) {
          const msg = document.getElementById("auth-msg");
          if (msg && re?.code) msg.textContent = formatAuthError(re);
        }
        fb.onAuthStateChanged(fb.auth, (user) => {
          if (user && !user.isAnonymous) {
            enterFirebaseUser(user);
          }
        });
      } catch {}
    })();

    async function doGoogleSignIn(msgEl) {
      const fb = await loadFirebaseAuth();
      if (!fb) {
        if (msgEl) msgEl.textContent = "Google sign-in needs Firebase config.";
        openFirebaseSetupSheet();
        return;
      }
      const provider = new fb.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try {
        const cred = await fb.signInWithPopup(fb.auth, provider);
        if (cred?.user) {
          enterFirebaseUser(cred.user);
          toast("Signed in with Google");
        }
      } catch (e) {
        const code = e?.code || "";
        if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
          toast("Redirecting to Google...");
          await fb.signInWithRedirect(fb.auth, provider);
          return;
        }
        throw e;
      }
    }

    document.getElementById("btn-google")?.addEventListener("click", async () => {
      const msg = document.getElementById("auth-msg");
      if (msg) msg.textContent = "";
      try {
        await doGoogleSignIn(msg);
      } catch (e) {
        const m = formatAuthError(e);
        if (msg) msg.textContent = m;
        toast(m);
      }
    });

    document.getElementById("auth-email-form")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const email = document.getElementById("auth-email")?.value.trim();
      const pass = document.getElementById("auth-pass")?.value;
      const msg = document.getElementById("auth-msg");
      if (msg) msg.textContent = "";
      try {
        const fb = await loadFirebaseAuth();
        if (!fb) {
          if (msg) msg.textContent = "Email login needs Firebase config.";
          openFirebaseSetupSheet();
          return;
        }
        const cred = authIsSignup
          ? await fb.createUserWithEmailAndPassword(fb.auth, email, pass)
          : await fb.signInWithEmailAndPassword(fb.auth, email, pass);
        if (cred?.user) {
          enterFirebaseUser(cred.user);
          toast("Signed in");
        }
      } catch (e) {
        const m = formatAuthError(e);
        if (msg) msg.textContent = m;
      }
    });

    document.getElementById("btn-upgrade-google")?.addEventListener("click", async () => {
      try {
        const fb = await loadFirebaseAuth();
        if (!fb) { openFirebaseSetupSheet("Add Firebase config to link Google, or continue in Guest mode."); return; }
        const provider = new fb.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        if (fb.auth.currentUser?.isAnonymous && fb.linkWithPopup) {
          const cred = await fb.linkWithPopup(fb.auth.currentUser, provider);
          if (cred?.user) enterFirebaseUser(cred.user);
        } else {
          await doGoogleSignIn(null);
        }
        toast("Google linked");
      } catch (e) {
        toast(formatAuthError(e));
      }
    });

    document.getElementById("btn-new-call-screen")?.addEventListener("click", () => {
      document.getElementById("btn-open-creator")?.click();
      document.querySelector('#creator-type-seg .seg-btn[data-val="call"]')?.click();
    });
    document.getElementById("btn-call-quick-sched")?.addEventListener("click", () => {
      openSimpleSheet("Schedule Call", (box, close) => {
        box.innerHTML = `<input id="sc_t" type="text" placeholder="Call title" /><input id="sc_dt" type="date" placeholder="Select date" /><button id="sc_ok" type="button" class="btn btn-primary full">Save Reminder</button>`;
        const sd = box.querySelector("#sc_dt");
        sd.addEventListener("click", (ev) => { ev.preventDefault(); sd.blur(); openCustomDatePicker(sd); });
        box.querySelector("#sc_ok").onclick = () => {
          toast("Call scheduled");
          close();
        };
      });
    });
    document.getElementById("btn-call-quick-fav")?.addEventListener("click", () => {
      toast("Tap a contact in Chats or Calls to ring");
    });

    const cs = document.getElementById("call-screen");
    if (cs) {
      new MutationObserver(() => {
        if (!cs.classList.contains("hidden")) setTimeout(refreshLocalTile, 650);
      }).observe(cs, { attributes: true, attributeFilter: ["class"] });
    }

    document.getElementById("btn-c-mute")?.addEventListener("click", (e) => {
      e.currentTarget.classList.toggle("muted-state");
      toast(e.currentTarget.classList.contains("muted-state") ? "Muted" : "Mic on");
    });
    document.getElementById("btn-c-cam")?.addEventListener("click", (e) => {
      const off = e.currentTarget.classList.toggle("muted-state");
      setLocalFallback(off ? "Camera off" : "");
    });
    document.getElementById("btn-c-hand")?.addEventListener("click", (e) => {
      e.currentTarget.classList.toggle("active");
    });

    document.getElementById("btn-c-switch")?.addEventListener("click", async () => {
      facing = facing === "user" ? "environment" : "user";
      const vid = document.getElementById("call-local-vid");
      try {
        const oldSt = vid?.srcObject;
        if (oldSt && typeof oldSt.getVideoTracks === "function") oldSt.getVideoTracks().forEach((t) => t.stop());
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing } });
        if (vid) {
          vid.srcObject = s;
          vid.classList.toggle("mirrored", facing === "user");
          vid.play().catch(() => {});
          setLocalFallback("");
        }
        toast(facing === "user" ? "Front camera" : "Back camera");
      } catch (e) {
        toast(e?.message || "Camera switch failed");
      }
    });

    document.getElementById("btn-c-speaker")?.addEventListener("click", (e) => {
      speakerMuted = !speakerMuted;
      e.currentTarget.classList.toggle("muted-state", speakerMuted);
      document.querySelectorAll(".call-card-tile[id^='ct_'] video, audio").forEach((el) => { el.muted = speakerMuted; });
      toast(speakerMuted ? "Speaker muted" : "Speaker on");
    });

    document.getElementById("btn-c-share")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const vid = document.getElementById("call-local-vid");
      if (shareStream) {
        shareStream.getTracks().forEach((t) => t.stop());
        shareStream = null;
        btn.classList.remove("active");
        refreshLocalTile();
        toast("Screen share stopped");
        return;
      }
      if (!navigator.mediaDevices?.getDisplayMedia) {
        toast("Screen share not supported on this browser");
        return;
      }
      try {
        shareStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        btn.classList.add("active");
        if (vid) {
          vid.srcObject = shareStream;
          vid.classList.remove("mirrored");
          setLocalFallback("");
        }
        shareStream.getVideoTracks()[0].onended = () => {
          shareStream = null;
          btn.classList.remove("active");
          refreshLocalTile();
        };
        toast("Sharing screen");
      } catch (err) {
        toast(err?.message || "Share cancelled");
      }
    });

    document.getElementById("btn-c-end")?.addEventListener("click", () => {
      if (shareStream) { shareStream.getTracks().forEach((t) => t.stop()); shareStream = null; }
      speakerMuted = false;
      facing = "user";
      ["btn-c-mute", "btn-c-cam", "btn-c-speaker", "btn-c-share", "btn-c-hand"].forEach((id) => {
        document.getElementById(id)?.classList.remove("active", "muted-state");
      });
      setLocalFallback("");
    });
  });


  // ===== Extra Runtime Fixes (Keyboard, Status Sheet, Drag Cropper, Chevrons) =====
  window.addEventListener("DOMContentLoaded", () => {
    // 1. Mobile keyboard viewport lock — stops chat header from scrolling away while typing
    const updateAppHeight = () => {
      const h = window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
      document.documentElement.style.setProperty("--app-h", h + "px");
      const msgFeed = document.getElementById("messages");
      if (msgFeed && document.activeElement?.id === "msg-input") {
        requestAnimationFrame(() => { msgFeed.scrollTop = msgFeed.scrollHeight; });
      }
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateAppHeight);
      window.visualViewport.addEventListener("scroll", () => { window.scrollTo(0, 0); updateAppHeight(); });
    }
    window.addEventListener("resize", updateAppHeight);
    updateAppHeight();

    const msgInput = document.getElementById("msg-input");
    if (msgInput) {
      msgInput.addEventListener("focus", () => {
        setTimeout(() => {
          window.scrollTo(0, 0);
          updateAppHeight();
          const msgFeed = document.getElementById("messages");
          if (msgFeed) msgFeed.scrollTop = msgFeed.scrollHeight;
        }, 120);
      });
    }

    // 2. Fix Add Status sheet placeholder ("Name" -> "Write a status update...")
    const addStatusBtn = document.getElementById("btn-add-status");
    if (addStatusBtn) {
      addStatusBtn.addEventListener("click", () => {
        setTimeout(() => {
          const inp = document.getElementById("s_in");
          if (inp) inp.placeholder = "Write a status update...";
        }, 20);
      });
    }

    // 3. Interactive Drag-to-Crop Avatar Preview (Edit Info)
    const photoInput = document.getElementById("edit-photo-file");
    const cCanvas = document.getElementById("crop-canvas");
    const cZoom = document.getElementById("crop-zoom");
    const avInner = document.getElementById("edit-av-inner");
    let cropImg = null;
    let panX = 0, panY = 0, dragging = false, startX = 0, startY = 0;

    function redrawInteractiveCrop() {
      if (!cropImg || !cCanvas) return;
      const ctx = cCanvas.getContext("2d");
      const w = cCanvas.width, h = cCanvas.height;
      const z = parseFloat(cZoom?.value || "1");
      const baseScale = Math.max(w / cropImg.width, h / cropImg.height);
      const scale = baseScale * z;
      const drawW = cropImg.width * scale;
      const drawH = cropImg.height * scale;
      const maxX = Math.max(0, (drawW - w) / 2);
      const maxY = Math.max(0, (drawH - h) / 2);
      panX = Math.max(-maxX, Math.min(maxX, panX));
      panY = Math.max(-maxY, Math.min(maxY, panY));
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(cropImg, (w - drawW) / 2 + panX, (h - drawH) / 2 + panY, drawW, drawH);
      if (avInner) {
        try {
          const dataUrl = cCanvas.toDataURL("image/jpeg", 0.88);
          avInner.innerHTML = `<img src="${dataUrl}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit;">`;
          if (typeof window.croppedAvatar !== "undefined") window.croppedAvatar = dataUrl;
        } catch (_) {}
      }
    }

    if (photoInput && cCanvas) {
      photoInput.addEventListener("change", () => {
        const f = photoInput.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = () => {
          const im = new Image();
          im.onload = () => {
            cropImg = im;
            panX = 0; panY = 0;
            if (cZoom) cZoom.value = "1";
            redrawInteractiveCrop();
          };
          im.src = reader.result;
        };
        reader.readAsDataURL(f);
      });
      cZoom?.addEventListener("input", redrawInteractiveCrop);
      const startDrag = (x, y) => { dragging = true; startX = x - panX; startY = y - panY; };
      const moveDrag = (x, y) => { if (!dragging) return; panX = x - startX; panY = y - startY; redrawInteractiveCrop(); };
      const endDrag = () => { dragging = false; };
      cCanvas.addEventListener("pointerdown", (e) => { startDrag(e.clientX, e.clientY); cCanvas.setPointerCapture?.(e.pointerId); });
      cCanvas.addEventListener("pointermove", (e) => moveDrag(e.clientX, e.clientY));
      cCanvas.addEventListener("pointerup", endDrag);
      cCanvas.addEventListener("pointercancel", endDrag);
    }

    // 4. Add subtle right chevron icons to Settings rows for polished tap affordance
    document.querySelectorAll("#view-settings .info-item").forEach((row) => {
      if (row.querySelector(".vc-chev")) return;
      const chev = document.createElement("span");
      chev.className = "vc-chev";
      chev.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>`;
      row.appendChild(chev);
    });
  });

})();
