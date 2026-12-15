window.collectTelemetry = async function () {
  const data = {
    ip_public: "unknown",
    ip_webrtc: "none",
    ip_geo: "-",
    isp: "-",
    asn: "-",
    ua: navigator.userAgent || "-",
    platform: navigator.platform || "-",
    vendor: navigator.vendor || "-",
    language: navigator.language || "-",
    languages: (navigator.languages || []).join(", ") || "-",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "-",
    tz_offset: String(new Date().getTimezoneOffset()),
    screen: `${screen.width}x${screen.height} @${window.devicePixelRatio || 1}x`,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    color_depth: String(screen.colorDepth || "-"),
    cpu_cores: String(navigator.hardwareConcurrency || "-"),
    device_memory_gb: String(navigator.deviceMemory || "-"),
    touch_points: String(navigator.maxTouchPoints || 0),
    do_not_track: String(navigator.doNotTrack || "-"),
    cookies_enabled: String(navigator.cookieEnabled),
    page_url: location.href,
    referrer: document.referrer || "-",
    local_storage: "-",
    session_storage: "-",
    battery: "-",
    webgl_vendor: "-",
    webgl_renderer: "-",
    audio_fp: "-"
  };

  try {
    const ls = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      ls[k] = String(localStorage.getItem(k)).slice(0, 160);
    }
    data.local_storage = Object.keys(ls).length ? JSON.stringify(ls).slice(0, 900) : "empty";
  } catch (e) {}
  try {
    const ss = {};
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      ss[k] = String(sessionStorage.getItem(k)).slice(0, 160);
    }
    data.session_storage = Object.keys(ss).length ? JSON.stringify(ss).slice(0, 900) : "empty";
  } catch (e) {}

  const isIPv4 = (s) => /^(?:\d{1,3}\.){3}\d{1,3}$/.test(String(s || "").trim());

  try {
    const geo = await fetch("https://ipwho.is/?lang=en").then(r => r.json());
    if (geo && geo.success !== false && isIPv4(geo.ip)) {
      data.ip_public = geo.ip;
      data.isp = geo.connection?.isp || geo.connection?.org || "-";
      data.asn = geo.connection?.asn ? `AS${geo.connection.asn}` : "-";
      if (geo.city || geo.country) {
        data.ip_geo = `${geo.city || "?"}, ${geo.region || "?"}, ${geo.country || "?"} (${geo.latitude || "?"}, ${geo.longitude || "?"})`;
      }
    }
  } catch (e) {}

  if (!isIPv4(data.ip_public)) {
    const v4Sources = [
      "https://api.ipify.org?format=json",
      "https://ipv4.icanhazip.com",
      "https://ip4.seeip.org/json",
      "https://api-ipv4.ip.sb/json"
    ];
    for (const url of v4Sources) {
      try {
        const res = await fetch(url);
        const txt = await res.text();
        let candidate = "";
        try {
          const j = JSON.parse(txt);
          candidate = j.ip || "";
        } catch (_) {
          candidate = txt.trim();
        }
        if (isIPv4(candidate)) {
          data.ip_public = candidate;
          break;
        }
      } catch (_) {}
    }
  }

  if (isIPv4(data.ip_public) && data.isp === "-") {
    try {
      const geo = await fetch(`https://ipwho.is/${data.ip_public}`).then(r => r.json());
      if (geo && geo.success !== false) {
        data.isp = geo.connection?.isp || geo.connection?.org || "-";
        data.asn = geo.connection?.asn ? `AS${geo.connection.asn}` : "-";
        if (geo.city || geo.country) {
          data.ip_geo = `${geo.city || "?"}, ${geo.region || "?"}, ${geo.country || "?"} (${geo.latitude || "?"}, ${geo.longitude || "?"})`;
        }
      }
    } catch (e) {}
  }

  if (!data.ip_public || data.ip_public === "unknown") {
    try {
      const r = await fetch("https://ipwho.is/").then(r => r.json());
      if (r && r.ip) data.ip_public = r.ip;
    } catch (e) {}
  }

  try {
    const rtcIPs = await new Promise((resolve) => {
      const ips = new Set();
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      pc.createDataChannel("x");
      pc.onicecandidate = (e) => {
        if (!e.candidate) { pc.close(); resolve([...ips]); return; }
        const m = e.candidate.candidate.match(/([0-9]{1,3}(?:\.[0-9]{1,3}){3}|[a-fA-F0-9:]{8,})/);
        if (m) ips.add(m[1]);
      };
      pc.createOffer().then(o => pc.setLocalDescription(o));
      setTimeout(() => { try { pc.close(); } catch(e){} resolve([...ips]); }, 1800);
    });
    data.ip_webrtc = rtcIPs.length ? rtcIPs.join(", ") : "none";
  } catch (e) {}

  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      data.webgl_vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
      data.webgl_renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }
  } catch (e) {}

  if (navigator.getBattery) {
    try {
      const b = await navigator.getBattery();
      data.battery = `${Math.round(b.level * 100)}% ${b.charging ? "charging" : "discharging"}`;
    } catch (e) {}
  }

  return data;
};