/* VeloChat v6 Upgrade: Zero-Lag Photo Lightbox, Tight Media, Call Ended/Declined & Telegram-style Profile */
(function () {
  "use strict";

  const endedCallIds = new Set(JSON.parse(localStorage.getItem("vc_ended_calls") || "[]"));
  const declinedCallIds = new Set(JSON.parse(localStorage.getItem("vc_declined_calls") || "[]"));

  function saveCallSets() {
    try {
      localStorage.setItem("vc_ended_calls", JSON.stringify([...endedCallIds].slice(-80)));
      localStorage.setItem("vc_declined_calls", JSON.stringify([...declinedCallIds].slice(-80)));
    } catch {}
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function toastMsg(msg) {
    const b = document.getElementById("toast-pill");
    if (!b) return;
    b.textContent = msg;
    b.classList.remove("hidden");
    clearTimeout(toastMsg._t);
    toastMsg._t = setTimeout(() => b.classList.add("hidden"), 2200);
  }

  // --- 1. In-app Fullscreen Photo Lightbox (never opens new tab) ---
  function openLightbox(src) {
    if (!src) return;
    let el = document.getElementById("vc-lightbox");
    if (!el) {
      el = document.createElement("div");
      el.id = "vc-lightbox";
      el.className = "hidden";
      el.innerHTML =
        '<div id="vc-lb-top">' +
        '<button type="button" class="vc-lb-btn" id="vc-lb-close" aria-label="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>' +
        '<a class="vc-lb-btn" id="vc-lb-dl" download aria-label="Download"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></a>' +
        "</div>" +
        '<img id="vc-lb-img" src="" alt="" />';
      document.body.appendChild(el);
      el.querySelector("#vc-lb-close").onclick = () => el.classList.add("hidden");
      el.onclick = (e) => { if (e.target === el) el.classList.add("hidden"); };
    }
    el.querySelector("#vc-lb-img").src = src;
    el.querySelector("#vc-lb-dl").href = src;
    el.classList.remove("hidden");
  }

  document.addEventListener("click", (ev) => {
    const img = ev.target && ev.target.closest ? ev.target.closest("img.m-img") : null;
    if (img) {
      ev.preventDefault();
      ev.stopPropagation();
      openLightbox(img.getAttribute("src") || img.src);
    }
  }, true);

  // --- 2. Enhance chat cards safely (NO MutationObserver infinite loops!) ---
  let _patching = false;
  let _rafId = 0;

  function markCallCardsInFeed() {
    if (_patching) return;
    const feed = document.getElementById("room-feed");
    if (!feed) return;
    _patching = true;
    try {
      feedObs.disconnect();
      const cards = feed.querySelectorAll(".msg-card");
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];

        const hasVis = Boolean(card.querySelector("img.m-img, video.m-img"));
        if (hasVis && !card.classList.contains("has-media")) card.classList.add("has-media");

        const subs = card.querySelectorAll(".sub-txt");
        for (let j = 0; j < subs.length; j++) {
          const st = subs[j];
          if (!st.closest(".vc-call-card") && !st.classList.contains("m-reply-prev")) {
            st.classList.add("m-reply-prev");
          }
        }

        const body = card.querySelector(".m-body");
        if (body && !body.dataset.v6Done) {
          const rawText = body.textContent ? body.textContent.trim() : "";
          if (rawText.startsWith("__VC_CALL_END__|") || rawText.startsWith("__VC_CALL_DECLINE__|")) {
            const isDecl = rawText.startsWith("__VC_CALL_DECLINE__|");
            const rid = rawText.split("|").slice(1).join("|").trim();
            if (rid) (isDecl ? declinedCallIds : endedCallIds).add(rid);
            card.style.display = "none";
            body.dataset.v6Done = "1";
            continue;
          }
          if (rawText.startsWith("__VC_CALL__|")) {
            const parts = rawText.slice("__VC_CALL__|".length).split("|");
            const isVideo = parts[1] === "video";
            const isMine = card.classList.contains("mine");
            const cardKey = card.dataset.mid || parts[0];
            const isDecl = declinedCallIds.has(parts[0]) || declinedCallIds.has(cardKey);
            const isEnd = endedCallIds.has(parts[0]) || endedCallIds.has(cardKey);
            const subTxt = isDecl ? "Call declined" : isEnd ? "Call ended" : (isMine ? "Outgoing call" : "Incoming call");
            const btnTxt = isDecl ? "Declined" : isEnd ? "Ended" : "Join";
            body.innerHTML =
              '<div class="vc-call-card" data-rid="' + esc(parts[0]) + '">' +
              '<span class="vc-call-card-ico ' + (isDecl ? "declined" : isEnd ? "ended" : "") + '">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg></span>' +
              '<div><strong style="font-size:13.5px;display:block;">' + (isVideo ? "Video Call" : "Voice Call") + '</strong>' +
              '<span class="sub-txt" style="font-size:11.5px;">' + subTxt + '</span></div>' +
              '<button type="button" class="vc-call-join-btn ' + ((isDecl || isEnd) ? "is-done" : "") + '" ' + ((isDecl || isEnd) ? "disabled" : "") + '>' + btnTxt + '</button></div>';
            body.dataset.v6Done = "1";
          }
        }

        const cc = card.querySelector(".vc-call-card");
        if (cc) {
          const key = cc.dataset.rid || card.dataset.mid || "";
          const isDecl = declinedCallIds.has(key) || (card.dataset.mid && declinedCallIds.has(card.dataset.mid));
          const isEnd = endedCallIds.has(key) || (card.dataset.mid && endedCallIds.has(card.dataset.mid));
          if (isDecl || isEnd) {
            const targetSub = isDecl ? "Call declined" : "Call ended";
            const targetBtn = isDecl ? "Declined" : "Ended";
            const targetCls = isDecl ? "declined" : "ended";
            const btn = cc.querySelector(".vc-call-join-btn");
            const ico = cc.querySelector(".vc-call-card-ico");
            const sub = cc.querySelector(".sub-txt, .vc-call-card-sub");
            if (sub && sub.textContent !== targetSub) sub.textContent = targetSub;
            if (ico && !ico.classList.contains(targetCls)) {
              ico.classList.remove("ended", "declined");
              ico.classList.add(targetCls);
            }
            if (btn && (btn.textContent !== targetBtn || !btn.disabled)) {
              btn.textContent = targetBtn;
              btn.disabled = true;
              btn.classList.add("is-done");
            }
          }
        }
      }
    } finally {
      if (feed) feedObs.observe(feed, { childList: true });
      _patching = false;
    }
  }

  function scheduleFeedPatch() {
    if (_rafId) return;
    _rafId = requestAnimationFrame(() => {
      _rafId = 0;
      markCallCardsInFeed();
    });
  }

  function markLatestCallInFeed(kind) {
    const feed = document.getElementById("room-feed");
    if (!feed) return;
    const cards = [...feed.querySelectorAll(".msg-card")].filter((c) => c.querySelector(".vc-call-card"));
    if (!cards.length) return;
    const last = cards[cards.length - 1];
    const cc = last.querySelector(".vc-call-card");
    const key = (cc && cc.dataset.rid) || last.dataset.mid || "";
    if (key) {
      if (kind === "declined") declinedCallIds.add(key);
      else endedCallIds.add(key);
      saveCallSets();
    }
    scheduleFeedPatch();
  }

  document.addEventListener("click", (ev) => {
    const t = ev.target && ev.target.closest ? ev.target : null;
    if (!t) return;
    if (t.closest("#btn-c-end")) {
      markLatestCallInFeed("ended");
    } else if (t.closest("#vc-inc-decline")) {
      markLatestCallInFeed("declined");
    }
  }, true);

  const feedObs = new MutationObserver(() => scheduleFeedPatch());
  function attachFeedObserver() {
    const feed = document.getElementById("room-feed");
    if (feed) {
      feedObs.observe(feed, { childList: true });
      markCallCardsInFeed();
    } else {
      setTimeout(attachFeedObserver, 400);
    }
  }
  attachFeedObserver();

  // --- 3. Peer QR Code Dark Modal ---
  function openPeerQrModal(name, handle) {
    let el = document.getElementById("vc-peer-qr");
    if (!el) {
      el = document.createElement("div");
      el.id = "vc-peer-qr";
      el.className = "hidden";
      el.innerHTML =
        '<div style="position:fixed;top:calc(16px + env(safe-area-inset-top));left:16px;right:16px;display:flex;justify-content:space-between;align-items:center;">' +
        '<button type="button" class="vc-lb-btn" id="vc-pqr-close" aria-label="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>' +
        '<button type="button" class="vc-lb-btn" id="vc-pqr-dl" aria-label="Download"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>' +
        "</div>" +
        '<div class="vc-pqr-card">' +
        '<canvas id="vc-pqr-canvas" width="220" height="220"></canvas>' +
        '<div class="vc-pqr-handle" id="vc-pqr-handle">@USER</div>' +
        "</div>";
      document.body.appendChild(el);
      el.querySelector("#vc-pqr-close").onclick = () => el.classList.add("hidden");
      el.onclick = (e) => { if (e.target === el) el.classList.add("hidden"); };
      el.querySelector("#vc-pqr-dl").onclick = () => {
        const c = el.querySelector("#vc-pqr-canvas");
        const a = document.createElement("a");
        a.download = "velochat-qr.png";
        a.href = c.toDataURL("image/png");
        a.click();
      };
    }
    const cleanHandle = (handle || "@" + name.replace(/\s+/g, "").toLowerCase()).toUpperCase();
    el.querySelector("#vc-pqr-handle").textContent = cleanHandle;
    const canvas = el.querySelector("#vc-pqr-canvas");
    if (window.QRious) {
      new window.QRious({
        element: canvas,
        value: location.origin + "/?u=" + encodeURIComponent(cleanHandle.replace(/^@/, "")),
        size: 220,
        background: "#ffffff",
        foreground: "#0f172a"
      });
    }
    el.classList.remove("hidden");
  }

  // --- 4. Telegram-style Fullscreen User Profile View (matches PDF) ---
  function openTelegramProfile() {
    const titleEl = document.getElementById("room-title");
    const subEl = document.getElementById("room-sub");
    const avEl = document.getElementById("room-av");
    const name = (titleEl && titleEl.textContent.trim()) || "User";
    const statusTxt = (subEl && subEl.textContent.trim()) || "offline";
    const isOnline = statusTxt.toLowerCase() === "online";
    const handle = "@" + name.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
    const avImg = avEl ? avEl.querySelector("img") : null;
    const avSrc = avImg ? avImg.src : "";
    const avHtml = avSrc ? '<img src="' + esc(avSrc) + '" alt="">' : esc((name[0] || "U").toUpperCase());

    const feed = document.getElementById("room-feed");
    const mediaSrcs = [];
    const linkItems = [];
    const audioSrcs = [];
    const fileItems = [];
    if (feed) {
      feed.querySelectorAll("img.m-img").forEach((img) => {
        if (img.src) mediaSrcs.push({ type: "image", src: img.src });
      });
      feed.querySelectorAll("video.m-img").forEach((vid) => {
        if (vid.src) mediaSrcs.push({ type: "video", src: vid.src });
      });
      feed.querySelectorAll("audio").forEach((aud) => {
        if (aud.src) audioSrcs.push(aud.src);
      });
      feed.querySelectorAll(".m-body a[href]").forEach((a) => {
        const href = a.href || "";
        const label = (a.textContent || "").trim() || href.split("/").pop() || "File";
        if (/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|zip|rar|txt|csv)(\?|#|$)/i.test(href)) {
          fileItems.push({ url: href, name: label });
        } else {
          linkItems.push(href);
        }
      });
    }

    const mutedKey = "vc_muted_name_" + name.toLowerCase();
    const isMuted = localStorage.getItem(mutedKey) === "1";

    let el = document.getElementById("vc-tg-profile");
    if (!el) {
      el = document.createElement("div");
      el.id = "vc-tg-profile";
      el.className = "hidden";
      document.body.appendChild(el);
    }

    el.innerHTML =
      '<div class="tgp-top-bar">' +
        '<button type="button" class="tgp-fab" id="tgp-back" aria-label="Back"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>' +
        '<button type="button" class="tgp-fab" id="tgp-more" aria-label="More"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button>' +
      '</div>' +
      '<div class="tgp-menu hidden" id="tgp-menu">' +
        '<button type="button" class="tgp-menu-item" id="tgpm-autodel"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>Auto-Delete</button>' +
        '<button type="button" class="tgp-menu-item" id="tgpm-contact"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>Add to contacts</button>' +
        '<button type="button" class="tgp-menu-item" id="tgpm-block"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="5.7" y1="5.7" x2="18.3" y2="18.3"/></svg>Block user</button>' +
        '<button type="button" class="tgp-menu-item danger" id="tgpm-report"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>Report</button>' +
      '</div>' +
      '<div class="tgp-hero">' +
        '<div class="tgp-avatar" id="tgp-av">' + avHtml + '</div>' +
        '<div class="tgp-name">' + esc(name) + '</div>' +
        '<div class="tgp-status ' + (isOnline ? "online" : "") + '">' + esc(statusTxt) + '</div>' +
      '</div>' +
      '<div class="tgp-actions">' +
        '<button type="button" class="tgp-act-btn" id="tgp-act-msg"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Message</span></button>' +
        '<button type="button" class="tgp-act-btn" id="tgp-act-mute"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><span id="tgp-mute-lbl">' + (isMuted ? "Unmute" : "Mute") + '</span></button>' +
        '<button type="button" class="tgp-act-btn" id="tgp-act-call"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg><span>Call</span></button>' +
        '<button type="button" class="tgp-act-btn" id="tgp-act-vid"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg><span>Video</span></button>' +
      '</div>' +
      '<div class="tgp-card">' +
        '<div class="tgp-info-row">' +
          '<div class="tgp-info-main">' +
            '<div class="tgp-info-val">' + esc(handle) + '</div>' +
            '<div class="tgp-info-lbl">Username</div>' +
          '</div>' +
          '<button type="button" class="tgp-qr-btn" id="tgp-qr-btn" aria-label="QR Code"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="3" height="3"/><rect x="18" y="18" width="3" height="3"/></svg></button>' +
        '</div>' +
      '</div>' +
      '<div class="tgp-card">' +
        '<button type="button" class="tgp-contact-btn" id="tgp-add-contact"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg><span>Add to contacts</span></button>' +
      '</div>' +
      '<div class="tgp-tabs" id="tgp-tabs">' +
        '<button type="button" class="tgp-tab active" data-t="media">Media</button>' +
        '<button type="button" class="tgp-tab" data-t="files">Files</button>' +
        '<button type="button" class="tgp-tab" data-t="links">Links</button>' +
        '<button type="button" class="tgp-tab" data-t="voice">Voice</button>' +
        '<button type="button" class="tgp-tab" data-t="groups">Groups</button>' +
      '</div>' +
      '<div class="tgp-panel" id="tgp-panel"></div>';

    el.classList.remove("hidden");
    el.scrollTop = 0;

    const menuEl = el.querySelector("#tgp-menu");
    el.querySelector("#tgp-back").onclick = () => el.classList.add("hidden");
    el.querySelector("#tgp-more").onclick = (ev) => { ev.stopPropagation(); menuEl.classList.toggle("hidden"); };
    el.onclick = () => menuEl.classList.add("hidden");
    if (avSrc) el.querySelector("#tgp-av").onclick = () => openLightbox(avSrc);

    el.querySelector("#tgp-act-msg").onclick = () => el.classList.add("hidden");
    el.querySelector("#tgp-act-mute").onclick = () => {
      const next = localStorage.getItem(mutedKey) === "1" ? "0" : "1";
      localStorage.setItem(mutedKey, next);
      el.querySelector("#tgp-mute-lbl").textContent = next === "1" ? "Unmute" : "Mute";
      toastMsg(next === "1" ? "Muted notifications" : "Unmuted notifications");
    };
    el.querySelector("#tgp-act-call").onclick = () => {
      el.classList.add("hidden");
      document.getElementById("btn-room-call")?.click();
    };
    el.querySelector("#tgp-act-vid").onclick = () => {
      el.classList.add("hidden");
      document.getElementById("btn-room-call")?.click();
    };
    el.querySelector("#tgp-qr-btn").onclick = () => openPeerQrModal(name, handle);
    el.querySelector("#tgp-add-contact").onclick = () => toastMsg(name + " saved to contacts");
    el.querySelector("#tgpm-autodel").onclick = () => toastMsg("Auto-Delete is off");
    el.querySelector("#tgpm-contact").onclick = () => toastMsg(name + " saved to contacts");
    el.querySelector("#tgpm-block").onclick = () => toastMsg(name + " blocked");
    el.querySelector("#tgpm-report").onclick = () => toastMsg("Report submitted");

    const panel = el.querySelector("#tgp-panel");
    function renderTab(tab) {
      if (tab === "media") {
        if (!mediaSrcs.length) { panel.innerHTML = '<div class="tgp-empty">No shared media yet</div>'; return; }
        panel.innerHTML = '<div class="tgp-media-grid">' + mediaSrcs.map((m) =>
          m.type === "image"
            ? '<div class="tgp-media-tile" data-src="' + esc(m.src) + '"><img src="' + esc(m.src) + '" alt=""></div>'
            : '<div class="tgp-media-tile"><video src="' + esc(m.src) + '" muted playsinline></video></div>'
        ).join("") + '</div>';
        panel.querySelectorAll(".tgp-media-tile[data-src]").forEach((t) => {
          t.onclick = () => openLightbox(t.dataset.src);
        });
      } else if (tab === "links") {
        if (!linkItems.length) { panel.innerHTML = '<div class="tgp-empty">No shared links yet</div>'; return; }
        panel.innerHTML = linkItems.map((u) =>
          '<div class="tgp-list-row" data-url="' + esc(u) + '"><div style="width:38px;height:38px;border-radius:10px;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-weight:700;color:#475569;">L</div><div style="min-width:0;flex:1;font-size:13.5px;font-weight:600;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(u) + '</div></div>'
        ).join("");
        panel.querySelectorAll(".tgp-list-row[data-url]").forEach((r) => {
          r.onclick = () => window.open(r.dataset.url, "_blank", "noopener");
        });
      } else if (tab === "voice") {
        if (!audioSrcs.length) { panel.innerHTML = '<div class="tgp-empty">No voice messages yet</div>'; return; }
        panel.innerHTML = audioSrcs.map((src) =>
          '<div class="tgp-list-row"><audio src="' + esc(src) + '" controls style="width:100%;"></audio></div>'
        ).join("");
      } else if (tab === "files") {
        if (!fileItems.length) { panel.innerHTML = '<div class="tgp-empty">No shared files yet</div>'; return; }
        panel.innerHTML = fileItems.map((fi) =>
          '<div class="tgp-list-row" data-url="' + esc(fi.url) + '"><div style="width:38px;height:38px;border-radius:10px;background:#dbeafe;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px;color:#1d4ed8;flex-shrink:0;">FILE</div><div style="min-width:0;flex:1;font-size:13.5px;font-weight:600;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(fi.name) + '</div></div>'
        ).join("");
        panel.querySelectorAll(".tgp-list-row[data-url]").forEach((r) => {
          r.onclick = () => window.open(r.dataset.url, "_blank", "noopener");
        });
      } else if (tab === "groups") {
        panel.innerHTML =
          '<div class="tgp-list-row" id="tgp-create-grp" style="color:#2563eb;font-weight:600;">' +
          '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>' +
          '<span>Create Group with ' + esc(name) + '</span></div>' +
          '<div class="tgp-empty">Tap above to start a group together</div>';
        panel.querySelector("#tgp-create-grp").onclick = () => {
          el.classList.add("hidden");
          document.getElementById("btn-chat-back")?.click();
          setTimeout(() => document.getElementById("btn-open-creator")?.click(), 180);
        };
      }
    }
    el.querySelectorAll(".tgp-tab").forEach((b) => {
      b.onclick = () => {
        el.querySelectorAll(".tgp-tab").forEach((x) => x.classList.toggle("active", x === b));
        renderTab(b.dataset.t);
      };
    });
    renderTab("media");
  }

  document.addEventListener("click", (ev) => {
    const headInfo = ev.target && ev.target.closest ? ev.target.closest("#room-head-info, #room-av") : null;
    if (headInfo) {
      ev.preventDefault();
      ev.stopPropagation();
      openTelegramProfile();
    }
  }, true);

  // --- 5. Clean __VC_CALL__|... raw protocol strings in Chats list (NO infinite loop) ---
  function formatCallPreviewText(txt) {
    if (!txt || txt.indexOf("__VC_CALL") === -1) return null;
    const hasYou = /^You:\s*/i.test(txt);
    const clean = txt.replace(/^You:\s*/i, "").trim();
    const prefix = hasYou ? "You: " : "";
    if (clean.indexOf("__VC_CALL_DECLINE__|") === 0) return prefix + "Call declined";
    if (clean.indexOf("__VC_CALL_END__|") === 0) return prefix + "Call ended";
    if (clean.indexOf("__VC_CALL__|") === 0) {
      const rest = clean.slice("__VC_CALL__|".length);
      const parts = rest.split("|");
      const rid = parts[0] || "";
      const isVideo = parts[1] === "video";
      if (declinedCallIds.has(rid)) return prefix + "Call declined";
      if (endedCallIds.has(rid)) return prefix + "Call ended";
      return prefix + (isVideo ? "Video call" : "Voice call");
    }
    return null;
  }

  let _chatPatching = false;
  let _chatRafId = 0;

  function patchChatListPreviews() {
    if (_chatPatching) return;
    const list = document.getElementById("chat-list");
    if (!list) return;
    _chatPatching = true;
    try {
      chatObs.disconnect();
      const nodes = list.querySelectorAll(".chat-preview, .preview, .sub-txt, p, span, div");
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        if (el.children.length > 0) continue;
        const txt = el.textContent;
        if (txt && txt.indexOf("__VC_CALL") !== -1) {
          const pretty = formatCallPreviewText(txt);
          if (pretty && el.textContent !== pretty) {
            el.textContent = pretty;
          }
        }
      }
    } finally {
      chatObs.observe(list, { childList: true });
      _chatPatching = false;
    }
  }

  function scheduleChatListPatch() {
    if (_chatRafId) return;
    _chatRafId = requestAnimationFrame(() => {
      _chatRafId = 0;
      patchChatListPreviews();
    });
  }

  const chatObs = new MutationObserver(() => scheduleChatListPatch());
  function attachChatListObserver() {
    const list = document.getElementById("chat-list");
    if (list) {
      chatObs.observe(list, { childList: true });
      patchChatListPreviews();
    } else {
      setTimeout(attachChatListObserver, 300);
    }
  }
  attachChatListObserver();

  // --- 6. Remove vc-has-session splash guard cleanly once app resolves ---
  (function clearSessionSplashGuard() {
    const root = document.documentElement;
    if (!root.classList.contains("vc-has-session")) return;
    const start = Date.now();
    const timer = setInterval(() => {
      const app = document.getElementById("app-screen");
      const auth = document.getElementById("auth-screen");
      if (app && !app.classList.contains("hidden")) {
        clearInterval(timer);
        root.classList.remove("vc-has-session");
      } else if (Date.now() - start > 3500) {
        clearInterval(timer);
        root.classList.remove("vc-has-session");
        if (auth && app && app.classList.contains("hidden")) {
          auth.classList.remove("hidden");
        }
      }
    }, 120);
  })();

  // --- 7. WhatsApp-style rotating circular loader on images & videos ---
  function attachMediaSpinner(el) {
    if (!el || el.dataset.vcSpinBound) return;
    el.dataset.vcSpinBound = "1";
    const isImg = el.tagName === "IMG";
    const isLoaded = isImg ? (el.complete && el.naturalWidth > 0) : (el.readyState >= 2);
    if (isLoaded) return;

    const parent = el.parentElement;
    if (!parent) return;
    let wrap = parent.classList.contains("vc-media-loader-wrap") ? parent : null;
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "vc-media-loader-wrap";
      parent.insertBefore(wrap, el);
      wrap.appendChild(el);
    }
    if (!wrap.querySelector(".vc-media-spinner")) {
      const sp = document.createElement("div");
      sp.className = "vc-media-spinner";
      sp.innerHTML = '<div class="vc-spin-ring"></div>';
      wrap.appendChild(sp);
    }
    const done = () => {
      wrap.classList.add("is-loaded");
    };
    if (isImg) {
      el.addEventListener("load", done, { once: true });
      el.addEventListener("error", done, { once: true });
    } else {
      el.addEventListener("loadeddata", done, { once: true });
      el.addEventListener("canplay", done, { once: true });
      el.addEventListener("error", done, { once: true });
    }
    setTimeout(() => {
      if (isImg ? (el.complete && el.naturalWidth > 0) : (el.readyState >= 2)) done();
    }, 150);
  }

  function scanMediaSpinners() {
    const feed = document.getElementById("room-feed");
    if (!feed) return;
    const media = feed.querySelectorAll("img.m-img, video.m-img");
    for (let i = 0; i < media.length; i++) attachMediaSpinner(media[i]);
  }
  const mediaObs = new MutationObserver(() => requestAnimationFrame(scanMediaSpinners));
  function attachMediaObserver() {
    const feed = document.getElementById("room-feed");
    if (feed) {
      mediaObs.observe(feed, { childList: true });
      scanMediaSpinners();
    } else {
      setTimeout(attachMediaObserver, 400);
    }
  }
  attachMediaObserver();

  // --- 8. Calls tab: mark old/ended/declined calls instead of always showing live Join ---
  function isCallTimeStale(subTxt) {
    const m = /(\d{1,2}):(\d{2})/.exec(subTxt || "");
    if (!m) return false;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const now = new Date();
    const callDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
    let diffMin = (now.getTime() - callDate.getTime()) / 60000;
    if (diffMin < -60) diffMin += 1440; // yesterday
    return diffMin > 3; // older than 3 minutes => Ended
  }

  let _callsPatching = false;
  function patchCallsTabRows() {
    if (_callsPatching) return;
    const wrap = document.getElementById("calls-list");
    if (!wrap) return;
    _callsPatching = true;
    try {
      callsObs.disconnect();
      const rows = wrap.querySelectorAll(".chat-row");
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const btn = r.querySelector("button");
        const titleEl = r.querySelector("strong");
        const subEl = r.querySelector(".sub-txt");
        const avEl = r.querySelector(".avatar");
        if (avEl && titleEl && !avEl.querySelector("img") && avEl.textContent.trim() === "C") {
          const tName = titleEl.textContent.trim();
          if (tName && tName[0].toUpperCase() !== "C") {
            avEl.textContent = tName[0].toUpperCase();
          }
        }
        if (!btn || !subEl) continue;
        const rowKey = "callrow_" + ((titleEl ? titleEl.textContent.trim() : "") + "_" + subEl.textContent.trim()).replace(/\s+/g, "_");
        const isDecl = declinedCallIds.has(rowKey);
        const isEnd = endedCallIds.has(rowKey) || isCallTimeStale(subEl.textContent);
        if (isDecl || isEnd) {
          btn.textContent = isDecl ? "Declined" : "Ended";
          btn.disabled = true;
          btn.classList.add("vc-call-history-ended");
          if (isDecl) btn.classList.add("declined");
          btn.classList.remove("btn-primary");
        }
      }
    } finally {
      callsObs.observe(wrap, { childList: true });
      _callsPatching = false;
    }
  }

  const callsObs = new MutationObserver(() => requestAnimationFrame(patchCallsTabRows));
  function attachCallsObserver() {
    const wrap = document.getElementById("calls-list");
    if (wrap) {
      callsObs.observe(wrap, { childList: true });
      patchCallsTabRows();
    } else {
      setTimeout(attachCallsObserver, 400);
    }
  }
  attachCallsObserver();

  document.addEventListener("click", (ev) => {
    const t = ev.target && ev.target.closest ? ev.target : null;
    if (t && t.closest("#btn-c-end")) {
      setTimeout(patchCallsTabRows, 250);
    }
  }, true);

  // --- 9. Auto-collapse Archived Chats pill while scrolling #chat-list ---
  function attachArchiveScrollListener() {
    const list = document.getElementById("chat-list");
    const btn = document.getElementById("btn-archived-toggle");
    if (!list || !btn) {
      setTimeout(attachArchiveScrollListener, 400);
      return;
    }
    if (list.dataset.vcArchScrollBound === "1") return;
    list.dataset.vcArchScrollBound = "1";

    const syncArchiveScroll = () => {
      const scrolled = list.scrollTop > 18;
      btn.classList.toggle("is-scrolled", scrolled);
    };

    list.addEventListener("scroll", syncArchiveScroll, { passive: true });
    syncArchiveScroll();
  }
  attachArchiveScrollListener();

  // --- 10. Highlight "online" status in #room-sub ---
  function attachRoomStatusObserver() {
    const sub = document.getElementById("room-sub");
    if (!sub) {
      setTimeout(attachRoomStatusObserver, 400);
      return;
    }
    const syncSubColor = () => {
      const txt = (sub.textContent || "").trim().toLowerCase();
      sub.style.color = txt === "online" ? "#16a34a" : "#64748b";
    };
    const subObs = new MutationObserver(syncSubColor);
    subObs.observe(sub, { childList: true, characterData: true, subtree: true });
    syncSubColor();
  }
  attachRoomStatusObserver();
})();
