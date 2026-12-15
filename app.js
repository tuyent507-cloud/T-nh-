(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const DEFAULTS = Object.freeze({
    digits: "0", roundMode: "normal", orderRounding: "final",
    voiceGender: "female", voiceName: "auto", showExact: true,
    groupThousands: true, autoRead: true
  });
  const SETTINGS_KEY = "smartCalcSettings_v2";
  const HISTORY_KEY = "smartCalcHistory_v2";
  const MAX_HISTORY = 100;
  let settings = loadInitialSettings();
  let expression = "";
  let currentExact = null;
  let currentCommitted = false;
  let recognition = null;
  let listening = false;
  let voiceFinalText = "";
  let voiceInterimText = "";
  let voiceFinalized = false;
  let voiceBaseExpression = "";
  let deferredInstallPrompt = null;
  let toastTimer = null;
  let availableVoices = [];

  function readJSON(key, fallback) {
    try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; }
    catch { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { toast("Bộ nhớ điện thoại đã đầy, không thể lưu dữ liệu mới."); }
  }
  function loadInitialSettings() {
    const current = readJSON(SETTINGS_KEY, null);
    if (current && typeof current === "object") return {...DEFAULTS, ...current};
    const legacy = readJSON("smartCalcSettings", readJSON("calcSettings", {})) || {};
    const migrated = {...DEFAULTS, ...legacy};
    if (legacy.mode && !legacy.roundMode) migrated.roundMode = legacy.mode;
    if (legacy.orderMode && !legacy.orderRounding) migrated.orderRounding = legacy.orderMode;
    if (legacy.gender && !legacy.voiceGender) migrated.voiceGender = legacy.gender;
    if (typeof legacy.grouping === "boolean" && typeof legacy.groupThousands !== "boolean") migrated.groupThousands = legacy.grouping;
    writeJSON(SETTINGS_KEY, migrated);
    return migrated;
  }
  function toast(message) {
    const el = $("toast"); el.textContent = message; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2500);
  }
  function gcd(a, b) {
    a = a < 0n ? -a : a; b = b < 0n ? -b : b;
    while (b) { const t = a % b; a = b; b = t; }
    return a || 1n;
  }
  function fraction(n, d = 1n) {
    if (d === 0n) throw new Error("Không thể chia cho 0.");
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d); return {n: n / g, d: d / g};
  }
  const addF = (a,b) => fraction(a.n*b.d + b.n*a.d, a.d*b.d);
  const subF = (a,b) => fraction(a.n*b.d - b.n*a.d, a.d*b.d);
  const mulF = (a,b) => fraction(a.n*b.n, a.d*b.d);
  const divF = (a,b) => { if (b.n === 0n) throw new Error("Không thể chia cho 0."); return fraction(a.n*b.d, a.d*b.n); };
  const absBig = n => n < 0n ? -n : n;
  function parseDecimalToken(token) {
    const s = token.replace(",", ".");
    const [whole, dec = ""] = s.split(".");
    const den = 10n ** BigInt(dec.length);
    return fraction(BigInt((whole || "0") + dec), den);
  }
  function tokenize(expr) {
    const s = normalizeExpression(expr);
    if (!s) throw new Error("Bạn chưa nhập phép tính.");
    if (!/^[0-9.+\-*/()%]+$/.test(s)) throw new Error("Phép tính có ký tự chưa được hỗ trợ.");
    const tokens = s.match(/\d+(?:\.\d+)?|[()+\-*/%]/g) || [];
    if (tokens.join("") !== s) throw new Error("Biểu thức chưa hoàn chỉnh hoặc có ký tự không hợp lệ.");
    return tokens;
  }
  function normalizeExpression(input) {
    let s = String(input).replace(/[×xX]/g, "*").replace(/[÷:]/g, "/").replace(/[−–—]/g, "-").replace(/\s+/g, "");
    // In the Vietnamese display format, periods between groups of three are thousands separators.
    s = s.replace(/(\d)\.(?=\d{3}(?:\D|$))/g, "$1");
    return s.replace(/,/g, ".");
  }
  function evaluate(expr) {
    const tokens = tokenize(expr); let i = 0;
    function primary() {
      const t = tokens[i];
      if (t === "+" || t === "-") { i++; const v = primary(); return t === "-" ? fraction(-v.n,v.d) : v; }
      if (t === "(") { i++; const v = add(); if (tokens[i] !== ")") throw new Error("Thiếu dấu đóng ngoặc."); i++; return v; }
      if (!t || !/^\d+(?:\.\d+)?$/.test(t)) throw new Error("Thiếu số trong phép tính.");
      i++; return parseDecimalToken(t);
    }
    function postfix() { let v = primary(); while (tokens[i] === "%") { i++; v = fraction(v.n, v.d * 100n); } return v; }
    function multiply() {
      let v = postfix();
      while (tokens[i] === "*" || tokens[i] === "/") { const op = tokens[i++], b = postfix(); v = op === "*" ? mulF(v,b) : divF(v,b); }
      return v;
    }
    function add() {
      let v = multiply();
      while (tokens[i] === "+" || tokens[i] === "-") { const op = tokens[i++], b = multiply(); v = op === "+" ? addF(v,b) : subF(v,b); }
      return v;
    }
    const result = add();
    if (i !== tokens.length) throw new Error("Biểu thức chưa hoàn chỉnh.");
    return result;
  }
  function scaledInteger(value, places, mode = settings.roundMode) {
    const scale = 10n ** BigInt(places);
    const scaledN = value.n * scale;
    let q = scaledN / value.d; // BigInt division truncates toward zero.
    const r = absBig(scaledN % value.d);
    if (r === 0n) return q;
    if (mode === "up") return scaledN > 0n ? q + 1n : q;
    if (mode === "down") return scaledN < 0n ? q - 1n : q;
    if (r * 2n >= value.d) return scaledN > 0n ? q + 1n : q - 1n;
    return q;
  }
  function groupInteger(s) {
    if (!settings.groupThousands) return s;
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  function formatScaledInt(scaled, places, trim = true) {
    const neg = scaled < 0n; let digits = absBig(scaled).toString();
    if (places > 0) { digits = digits.padStart(places + 1, "0"); const cut = digits.length - places; let a = digits.slice(0,cut), b = digits.slice(cut); if (trim) b = b.replace(/0+$/, ""); digits = b ? groupInteger(a) + "," + b : groupInteger(a); }
    else digits = groupInteger(digits);
    return (neg ? "−" : "") + digits;
  }
  function formatFraction(value, digits = settings.digits, mode = settings.roundMode) {
    if (!value) return "—";
    if (digits === "full") return formatScaledInt(scaledInteger(value, 12, "normal"), 12, true);
    const p = Number(digits); return formatScaledInt(scaledInteger(value, p, mode), p, false);
  }
  function formatExact(value) {
    // Exact integer/rational is retained internally; show up to 15 decimal places for a readable preview.
    const rounded = scaledInteger(value, 15, "normal");
    return formatScaledInt(rounded, 15, true);
  }
  function serializeFraction(value) { return {n: value.n.toString(), d: value.d.toString()}; }
  function deserializeFraction(value) {
    if (!value || !/^[-]?\d+$/.test(String(value.n)) || !/^\d+$/.test(String(value.d)) || BigInt(value.d) === 0n) return null;
    return fraction(BigInt(value.n), BigInt(value.d));
  }
  function loadHistory() {
    const current = readJSON(HISTORY_KEY, null);
    if (Array.isArray(current)) return current;
    let legacy = readJSON("smartCalcHistory", null);
    if (!Array.isArray(legacy)) legacy = readJSON("calcHistory", []);
    const migrated = (Array.isArray(legacy) ? legacy : []).map(item => {
      const expr = String(item.expr ?? item.s ?? "");
      let value = item.value ?? item.v;
      let f = null;
      if (value && typeof value === "object" && value.n !== undefined) f = deserializeFraction(value);
      else if (typeof value === "number" && Number.isFinite(value)) {
        let plain = value.toLocaleString("en-US", {useGrouping:false, maximumFractionDigits:12});
        f = parseDecimalToken(plain);
      }
      return f ? {expr, value:serializeFraction(f), label:item.label || "", time:Number(item.time ?? item.at ?? Date.now())} : null;
    }).filter(Boolean).slice(0,MAX_HISTORY);
    writeJSON(HISTORY_KEY,migrated);
    return migrated;
  }
  function formatExpression(input) {
    if (!input) return "0";
    const s = String(input).replace(/[×xX]/g,"*").replace(/[÷]/g,"/").replace(/[−–—]/g,"-");
    return s.replace(/\d+(?:,\d*)?/g, token => {
      const [whole, dec] = token.split(",");
      const clean = whole.replace(/\./g, "");
      const grouped = settings.groupThousands ? clean.replace(/\B(?=(\d{3})+(?!\d))/g,".") : clean;
      return dec !== undefined ? grouped + "," + dec : grouped;
    }).replace(/\*/g," × ").replace(/\//g," ÷ ").replace(/\+/g," + ").replace(/-/g," − ").replace(/\s+/g," ").trim();
  }
  function renderExpression() { $("expression").textContent = formatExpression(expression); }
  function updatePreview() {
    renderExpression();
    try {
      currentExact = evaluate(expression);
      $("result").textContent = formatFraction(currentExact);
      $("previewState").textContent = "Đã có kết quả dự kiến";
      $("exactResult").textContent = settings.showExact ? "Chưa làm tròn (hiển thị tối đa 15 số thập phân): " + formatExact(currentExact) : "";
    } catch (error) {
      currentExact = null;
      $("result").textContent = expression ? "…" : "0";
      $("previewState").textContent = expression ? "Đang nhập phép tính" : "Đang chờ phép tính";
      $("exactResult").textContent = "";
    }
  }
  function saveHistory(expr, value, label = "") {
    const history = loadHistory();
    history.unshift({expr, value: serializeFraction(value), label, time: Date.now()});
    writeJSON(HISTORY_KEY, history.slice(0, MAX_HISTORY)); renderHistory();
  }
  function commitCalculation({speak = true, source = "key"} = {}) {
    try {
      const value = evaluate(expression);
      currentExact = value; currentCommitted = true;
      $("result").textContent = formatFraction(value);
      $("previewState").textContent = "Đã chốt kết quả";
      $("exactResult").textContent = settings.showExact ? "Chưa làm tròn (hiển thị tối đa 15 số thập phân): " + formatExact(value) : "";
      saveHistory(expression, value);
      if (speak && settings.autoRead) speakResult();
      return true;
    } catch (error) { toast(error.message); return false; }
  }
  function clearCalculator() {
    expression = ""; currentExact = null; currentCommitted = false;
    updatePreview(); $("result").textContent = "0"; $("previewState").textContent = "Đang chờ phép tính";
  }
  function appendValue(value) {
    if (value === ",") {
      const last = expression.split(/[+\-−×÷*/%()]/).pop() || "";
      if (last.includes(",")) return;
      if (!last) expression += "0,"; else expression += ",";
    } else if (["+","−","×","÷","%", ")"].includes(value)) {
      if (!expression && value === "−") expression = "−";
      else if (!expression) return;
      else if (["+","−","×","÷"].includes(value) && /[+\-−×÷/]$/.test(expression)) {
        if (value === "−" && /[+×÷*/(]$/.test(expression)) expression += value;
        else return;
      } else expression += value;
    } else {
      expression += value;
    }
    currentCommitted = false; updatePreview();
  }
  function backspace() {
    expression = expression.slice(0, -1); currentCommitted = false; updatePreview();
  }
  function toggleSign() {
    if (!expression) { expression = "−"; updatePreview(); return; }
    const match = expression.match(/(\d+(?:,\d*)?)$/);
    if (!match) { expression += "−"; updatePreview(); return; }
    const start = match.index; const before = expression.slice(0,start);
    if (before.endsWith("−")) expression = before.slice(0,-1) + match[0];
    else expression = before + "−" + match[0];
    updatePreview();
  }
  function renderHistory() {
    const list = loadHistory();
    if (!list.length) { $("historyList").innerHTML = '<p class="muted">Chưa có phép tính nào.</p>'; return; }
    $("historyList").innerHTML = list.map((item,index) => {
      const value = deserializeFraction(item.value); const result = value ? formatFraction(value) : "Dữ liệu cũ";
      const label = item.label ? `<small>${escapeHTML(item.label)}</small><br>` : "";
      return `<button class="history-item" type="button" data-history="${index}"><div class="history-expr">${label}${escapeHTML(formatExpression(item.expr))}</div><div class="history-result">${escapeHTML(result)}</div><div class="history-time">${new Date(item.time).toLocaleString("vi-VN")}</div></button>`;
    }).join("");
  }
  function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }

  // Vietnamese speech number parser. It rejects unknown words instead of silently dropping them.
  function stripMarks(text) {
    return text.toLocaleLowerCase("vi-VN").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g,"d").replace(/[^a-z0-9.,()%+*/\-\s]/g," ").replace(/\s+/g," ").trim();
  }
  const DIGITS = {khong:0, mot:1, hai:2, ba:3, bon:4, tu:4, nam:5, lam:5, sau:6, bay:7, tam:8, chin:9, mot_:1};
  const SCALES = {nghin:1000n,ngan:1000n,trieu:1000000n,ty:1000000000n};
  function parseVietnameseInteger(words) {
    if (!words.length) return null;
    let total = 0n, group = 0n, current = null, seen = false;
    for (let i=0;i<words.length;i++) {
      const w = words[i];
      if (/^\d+$/.test(w)) { current = BigInt(w); seen = true; continue; }
      if (Object.prototype.hasOwnProperty.call(DIGITS,w)) { current = BigInt(DIGITS[w]); seen = true; continue; }
      if (w === "mot" || w === "mot_") { current = 1n; seen = true; continue; }
      if (w === "tram") { group += (current === null ? 0n : current) * 100n; current = null; seen = true; continue; }
      if (w === "muoi") { group += (current === null ? 1n : current) * 10n; current = null; seen = true; continue; }
      if (w === "le" || w === "linh") { if (!seen) return null; continue; }
      if (Object.prototype.hasOwnProperty.call(SCALES,w)) {
        const base = group + (current === null ? 0n : current);
        total += (base === 0n ? 1n : base) * SCALES[w]; group = 0n; current = null; seen = true; continue;
      }
      return null;
    }
    if (!seen) return null;
    return total + group + (current === null ? 0n : current);
  }
  function parseSpeechNumericToken(token) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(token)) return token.replace(/\./g, "");
    if (/^\d+(?:\.\d{3}){1,}$/.test(token)) return token.replace(/\./g, "");
    return token.replace(",", ".");
  }
  function parseSpokenNumber(tokens) {
    if (!tokens.length) return null;
    if (tokens.length === 1 && /^\d+(?:[.,]\d+)*$/.test(tokens[0])) return parseSpeechNumericToken(tokens[0]);
    const decimalAt = tokens.indexOf("phay");
    const integerTokens = decimalAt >= 0 ? tokens.slice(0,decimalAt) : tokens;
    const integer = parseVietnameseInteger(integerTokens);
    if (integer === null) return null;
    if (decimalAt < 0) return integer.toString();
    const decimalTokens = tokens.slice(decimalAt+1);
    if (!decimalTokens.length) return null;
    let decimals = "";
    if (decimalTokens.some(token => ["muoi","tram"].includes(token))) {
      const decimalValue = parseVietnameseInteger(decimalTokens);
      if (decimalValue === null) return null;
      decimals = decimalValue.toString();
    } else {
      for (const token of decimalTokens) {
        if (/^\d+$/.test(token)) decimals += token;
        else if (Object.prototype.hasOwnProperty.call(DIGITS,token)) decimals += String(DIGITS[token]);
        else return null;
      }
    }
    return integer.toString() + "." + decimals;
  }
  const OP_PHRASES = [
    {words:["chia","cho"],op:"/"},{words:["chia"],op:"/"},
    {words:["nhan","voi"],op:"*"},{words:["nhan"],op:"*"},
    {words:["cong","voi"],op:"+"},{words:["cong","them"],op:"+"},{words:["cong"],op:"+"},
    {words:["tru","di"],op:"-"},{words:["tru"],op:"-"},
    {words:["mo","ngoac"],op:"("},{words:["dong","ngoac"],op:")"}
  ];
  function parseSpokenExpression(raw) {
    let s = stripMarks(raw);
    s = s.replace(/\b(ket qua la|hay tinh|tinh giup|tinh|cho toi|giup toi|bang may|bang bao nhieu)\b/g," ").trim();
    const ended = /(?:^|\s)bang\s*$/.test(s);
    if (ended) s = s.replace(/(?:^|\s)bang\s*$/, "").trim();
    const tokens = s.match(/\d+(?:[.,]\d+)*|[a-z]+|[()+\-*/%]/g) || [];
    const out=[]; let numberWords=[];
    function flushNumber() {
      if (!numberWords.length) return;
      const value = parseSpokenNumber(numberWords);
      if (value === null) throw new Error("Chưa hiểu cụm số: “" + numberWords.join(" ") + "”. Hãy đọc lại cụm số này.");
      out.push(value); numberWords=[];
    }
    for (let i=0;i<tokens.length;) {
      const token=tokens[i];
      const phrase=OP_PHRASES.find(p=>p.words.every((w,j)=>tokens[i+j]===w));
      if (phrase) { flushNumber(); out.push(phrase.op); i+=phrase.words.length; continue; }
      if (["+","-","*","/","(",")","%"].includes(token)) { flushNumber(); out.push(token); i++; continue; }
      if (["va","la"].includes(token)) { i++; continue; }
      if (/^\d+(?:[.,]\d+)*$/.test(token)) {
        numberWords.push(parseSpeechNumericToken(token)); i++; continue;
      }
      numberWords.push(token); i++;
    }
    flushNumber();
    if (!out.length) throw new Error("Chưa nhận ra phép tính. Hãy đọc lại rõ hơn.");
    const expression = out.join("");
    // Validate now; incomplete expressions are not treated as valid previews.
    return {expression, ended};
  }
  function voiceUpdate(text, isFinal) {
    const combined = (voiceFinalText + " " + voiceInterimText).trim();
    if (!combined) return;
    $("voiceStatus").textContent = (isFinal ? "Đã nghe: " : "Đang nghe: ") + combined;
    try {
      if (stripMarks(combined) === "bang" && expression) {
        if (isFinal && !voiceFinalized) { voiceFinalized=true; stopVoice(false); const ok=commitCalculation({speak:true,source:"voice"}); if(ok){voiceBaseExpression="";$("voiceStatus").textContent=settings.autoRead?"Đã chốt phép tính. Đang đọc kết quả.":"Đã chốt phép tính. Tự đọc kết quả đang tắt trong Cài đặt.";} }
        return;
      }
      const parsed = parseSpokenExpression(combined);
      expression = voiceBaseExpression + parsed.expression.replace(/\./g, ",");
      currentCommitted = false; updatePreview();
      if (parsed.ended && isFinal && !voiceFinalized) {
        voiceFinalized = true;
        stopVoice(false);
        const ok = commitCalculation({speak:true,source:"voice"});
        if (!ok) toast("Không thể chốt phép tính. Hãy kiểm tra lại câu vừa đọc.");
        else { voiceBaseExpression=""; $("voiceStatus").textContent=settings.autoRead?"Đã chốt phép tính. Đang đọc kết quả.":"Đã chốt phép tính. Tự đọc kết quả đang tắt trong Cài đặt."; }
      }
    } catch (error) {
      if (isFinal) { $("previewState").textContent = "Chưa nhận đủ phép tính"; currentExact=null; $("result").textContent="—"; $("exactResult").textContent=""; }
      $("voiceStatus").textContent = (isFinal ? "Đã nghe: " : "Đang nghe: ") + combined + " — " + error.message;
    }
  }
  function setupRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      $("micBtn").disabled = true;
      $("voiceStatus").textContent = "Trình duyệt này chưa hỗ trợ nhận dạng giọng nói. Hãy dùng Chrome trên Android.";
      return;
    }
    recognition = new SpeechRecognition();
    recognition.lang = "vi-VN"; recognition.continuous = true; recognition.interimResults = true; recognition.maxAlternatives = 3;
    recognition.onstart = () => { listening = true; $("micBtn").classList.add("listening"); $("micBtn").textContent = "■"; $("voiceStatus").textContent = "Đang nghe… nói phép tính, sau đó nói “bằng” để chốt."; };
    recognition.onresult = event => {
      let interim = "";
      for (let i=event.resultIndex;i<event.results.length;i++) {
        const result=event.results[i]; const transcript=result[0].transcript;
        if (result.isFinal) voiceFinalText += " " + transcript; else interim += " " + transcript;
      }
      voiceInterimText = interim.trim();
      voiceUpdate("", !voiceInterimText && !!voiceFinalText.trim());
    };
    recognition.onerror = event => {
      const messages={"not-allowed":"Bạn chưa cấp quyền micro cho Chrome.","service-not-allowed":"Dịch vụ nhận dạng giọng nói không được phép.","no-speech":"Chưa nghe thấy tiếng nói. Hãy thử lại.","audio-capture":"Không tìm thấy micro trên thiết bị.","network":"Nhận dạng giọng nói cần kết nối mạng; hãy kiểm tra Internet."};
      $("voiceStatus").textContent=messages[event.error]||("Lỗi nhận dạng: "+event.error);
      if (["not-allowed","service-not-allowed","audio-capture","network"].includes(event.error)) stopVoice(false);
    };
    recognition.onend = () => {
      if (listening) { try { recognition.start(); } catch { listening=false; updateMicButton(); } }
      else updateMicButton();
    };
  }
  function updateMicButton() { $("micBtn").classList.toggle("listening",listening); $("micBtn").textContent=listening?"■":"🎙"; }
  function startVoice() {
    if (!recognition) { toast("Chrome trên Android mới hỗ trợ tốt chức năng này."); return; }
    voiceFinalText=""; voiceInterimText=""; voiceFinalized=false;
    // A pending typed expression remains the prefix; a completed or empty expression starts fresh.
    if (currentCommitted || !expression || expression === "0") { expression=""; voiceBaseExpression=""; currentExact=null; currentCommitted=false; updatePreview(); }
    else voiceBaseExpression=expression;
    try { recognition.start(); } catch { toast("Micro đang khởi động. Vui lòng chờ một chút."); }
  }
  function stopVoice(resetText = false) {
    listening=false; try { recognition?.stop(); } catch {}
    updateMicButton();
    if (resetText) { voiceFinalText=""; voiceInterimText=""; voiceBaseExpression=""; $("voiceStatus").textContent="Đã xóa nội dung giọng nói. Sẵn sàng nghe phép tính mới."; }
  }

  function numberToVietnamese(value) {
    if (!value) return "không";
    const rounded = settings.digits === "full" ? scaledInteger(value, 12, "normal") : scaledInteger(value, Number(settings.digits), settings.roundMode);
    const places = settings.digits === "full" ? 12 : Number(settings.digits);
    const negative = rounded < 0n; const abs = absBig(rounded);
    const scale = 10n ** BigInt(places); const integer = abs / scale; const decimal = abs % scale;
    const names=["không","một","hai","ba","bốn","năm","sáu","bảy","tám","chín"];
    const units=["","nghìn","triệu","tỷ","nghìn tỷ","triệu tỷ","tỷ tỷ"];
    function readGroup(n, full) {
      const h=Number(n/100n), t=Number((n%100n)/10n), u=Number(n%10n), parts=[];
      if(h) parts.push(names[h],"trăm"); else if(full) parts.push("không","trăm");
      if(t>1) { parts.push(names[t],"mươi"); if(u===1)parts.push("mốt"); else if(u===5)parts.push("lăm"); else if(u)parts.push(names[u]); }
      else if(t===1) { parts.push("mười"); if(u===5)parts.push("lăm"); else if(u)parts.push(names[u]); }
      else if(u) { if(h||full)parts.push("lẻ"); parts.push(u===5&&h?"năm":names[u]); }
      return parts.join(" ");
    }
    function readInteger(n) {
      if(n===0n)return "không";
      const groups=[]; let x=n; while(x>0n){groups.push(x%1000n);x/=1000n;}
      if(groups.length>units.length) return n.toString();
      const highest=groups.length-1, parts=[];
      for(let i=highest;i>=0;i--){const g=groups[i];if(g===0n)continue;parts.push(readGroup(g,i<highest&&g<100n)+(units[i]?" "+units[i]:""));}
      return parts.join(" ");
    }
    let spoken=readInteger(integer);
    if(decimal!==0n && places>0){let digits=decimal.toString().padStart(places,"0");if(settings.digits==="full")digits=digits.replace(/0+$/,"");spoken+=" phẩy "+[...digits].map(ch=>names[Number(ch)]).join(" ");}
    return (negative?"âm ":"")+spoken;
  }
  function speakText(text) {
    if (!("speechSynthesis" in window)) { toast("Thiết bị chưa hỗ trợ đọc văn bản."); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text); utterance.lang="vi-VN";
    const vietnamese=availableVoices.filter(v=>String(v.lang).toLowerCase().startsWith("vi"));
    let chosen=null;
    if(settings.voiceName!=="auto") chosen=vietnamese.find(v=>v.name===settings.voiceName)||null;
    if(!chosen && settings.voiceGender!=="system" && vietnamese.length){
      if(settings.voiceGender==="male") chosen=vietnamese.find(v=>/male|nam|man|quang|minh/i.test(v.name))||null;
      else if(settings.voiceGender==="female") chosen=vietnamese.find(v=>/female|woman|nu|nữ|mai|linh|lan|thuy|huyen/i.test(v.name))||null;
      if(!chosen) chosen=vietnamese[0];
    }
    if(chosen) utterance.voice=chosen;
    utterance.rate=0.96; utterance.pitch=1;
    utterance.onerror=()=>toast("Không phát được giọng đọc. Hãy kiểm tra giọng tiếng Việt trên Android.");
    window.speechSynthesis.speak(utterance);
  }
  function speakResult() {
    if(!currentExact){toast("Chưa có kết quả để đọc.");return;}
    speakText("Kết quả là "+numberToVietnamese(currentExact));
  }
  function refreshVoices() {
    if(!("speechSynthesis" in window)){ $("voiceAvailability").textContent="Thiết bị không hỗ trợ đọc."; return; }
    availableVoices=window.speechSynthesis.getVoices();
    const vi=availableVoices.filter(v=>String(v.lang).toLowerCase().startsWith("vi"));
    const select=$("voiceName"); const old=settings.voiceName;
    select.innerHTML='<option value="auto">Tự chọn theo ưu tiên ở trên</option>';
    vi.forEach(v=>{const option=document.createElement("option");option.value=v.name;option.textContent=v.name+" ("+v.lang+")";select.appendChild(option);});
    select.value=vi.some(v=>v.name===old)?old:"auto";
    if(availableVoices.length && old!=="auto"&&!vi.some(v=>v.name===old)){settings.voiceName="auto";persistSettings();}
    $("voiceAvailability").textContent=vi.length?`Có ${vi.length} giọng tiếng Việt trên thiết bị.`:"Chưa thấy giọng tiếng Việt; cần cài dữ liệu giọng đọc trong Android.";
  }

  function calculateOrder() {
    const lines=$("orderLines").value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(!lines.length){toast("Hãy nhập ít nhất một dòng phép tính.");return;}
    let exactTotal=fraction(0n), roundedTotal=fraction(0n), valid=0, html="";
    lines.forEach((line,index)=>{
      const colon=line.indexOf(":"); const label=colon>0?line.slice(0,colon).trim():`Dòng ${index+1}`;
      const source=colon>0?line.slice(colon+1).trim():line;
      try{
        const value=evaluate(source); exactTotal=addF(exactTotal,value); valid++;
        const rowValue=settings.orderRounding==="each"?fraction(scaledInteger(value,settings.digits==="full"?12:Number(settings.digits),settings.digits==="full"?"normal":settings.roundMode),10n**BigInt(settings.digits==="full"?12:Number(settings.digits))):value;
        roundedTotal=addF(roundedTotal,rowValue);
        html+=`<div class="order-line"><span class="line-label">${escapeHTML(label)}<br><small>${escapeHTML(source)}</small></span><span class="line-value">${escapeHTML(formatFraction(rowValue))}</span></div>`;
      }catch(error){html+=`<div class="order-line error"><span class="line-label">${escapeHTML(label)}<br><small>${escapeHTML(error.message)}</small></span><span class="line-value">—</span></div>`;}
    });
    if(!valid){$("orderOutput").innerHTML=html+'<p class="muted">Không có dòng nào tính được.</p>';toast("Không có dòng hợp lệ để cộng tổng.");return;}
    const total=settings.orderRounding==="each"?roundedTotal:exactTotal;
    html+=`<div class="order-total"><span>TỔNG ĐƠN (${valid}/${lines.length} dòng)</span><span>${escapeHTML(formatFraction(total))}</span></div>`;
    if(settings.showExact)html+=`<div class="exact-result">Tổng chưa làm tròn (hiển thị tối đa 15 số thập phân): ${escapeHTML(formatExact(exactTotal))}</div>`;
    $("orderOutput").innerHTML=html;
    saveHistory(`Tổng đơn (${valid} dòng)`,total,"Đơn hàng");
  }

  function persistSettings() { writeJSON(SETTINGS_KEY,settings); }
  function applySettingsUI() {
    $("roundDigits").value=settings.digits; $("roundMode").value=settings.roundMode;
    $("orderRounding").value=settings.orderRounding; $("voiceGender").value=settings.voiceGender;
    $("showExact").checked=settings.showExact; $("groupThousands").checked=settings.groupThousands;
    $("autoRead").checked=settings.autoRead;
    refreshVoices(); updatePreview();
  }
  function changeSetting(key,value) {
    settings[key]=value; persistSettings();
    if(key==="voiceName")settings.voiceName=value;
    updatePreview();
  }
  function setupSettings() {
    const map={roundDigits:"digits",roundMode:"roundMode",orderRounding:"orderRounding",voiceGender:"voiceGender",voiceName:"voiceName",showExact:"showExact",groupThousands:"groupThousands",autoRead:"autoRead"};
    Object.entries(map).forEach(([id,key])=>$(id).addEventListener("change",event=>changeSetting(key,event.target.type==="checkbox"?event.target.checked:event.target.value)));
    $("resetSettings").addEventListener("click",()=>{settings={...DEFAULTS};persistSettings();applySettingsUI();toast("Đã khôi phục cài đặt mặc định.");});
    $("testVoice").addEventListener("click",()=>speakText("Xin chào. Đây là giọng đọc thử của máy tính thông minh."));
    $("settingsOpen").addEventListener("click",()=>$("settingsDialog").showModal());
  }

  function switchTab(name) {
    document.querySelectorAll(".tab").forEach(button=>button.classList.toggle("active",button.dataset.tab===name));
    document.querySelectorAll(".panel").forEach(panel=>panel.classList.toggle("active",panel.id===name));
  }
  function setupEvents() {
    $("keypad").addEventListener("click",event=>{
      const button=event.target.closest("button"); if(!button)return;
      const action=button.dataset.action;
      if(action==="ac"){clearCalculator();return;}
      if(action==="back"){backspace();return;}
      if(action==="equals"){commitCalculation({speak:true});return;}
      if(action==="sign"){toggleSign();return;}
      if(button.dataset.value!==undefined)appendValue(button.dataset.value);
    });
    $("copyResult").addEventListener("click",async()=>{
      if(!currentExact){toast("Chưa có kết quả để sao chép.");return;}
      const text=formatFraction(currentExact);
      try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(text);else throw new Error("clipboard unavailable");toast("Đã sao chép kết quả.");}
      catch{const area=document.createElement("textarea");area.value=text;document.body.appendChild(area);area.select();try{document.execCommand("copy");toast("Đã sao chép kết quả.");}catch{toast("Không thể sao chép trên trình duyệt này.");}area.remove();}
    });
    $("speakResult").addEventListener("click",speakResult);
    $("micBtn").addEventListener("click",()=>listening?stopVoice():startVoice());
    $("voiceClear").addEventListener("click",()=>{stopVoice(true);clearCalculator();});
    $("calcOrder").addEventListener("click",calculateOrder);
    $("clearOrder").addEventListener("click",()=>{$("orderLines").value="";$("orderOutput").innerHTML='<p class="muted">Kết quả từng dòng và tổng đơn sẽ hiển thị ở đây.</p>';});
    $("clearHistory").addEventListener("click",()=>{if(confirm("Bạn có chắc muốn xóa toàn bộ lịch sử tính toán?")){localStorage.removeItem(HISTORY_KEY);localStorage.removeItem("smartCalcHistory");localStorage.removeItem("calcHistory");renderHistory();}});
    $("historyList").addEventListener("click",event=>{
      const button=event.target.closest("[data-history]");if(!button)return;
      const item=loadHistory()[Number(button.dataset.history)];if(!item)return;
      expression=normalizeExpression(item.expr).replace(/\./g,",");currentExact=deserializeFraction(item.value);currentCommitted=true;updatePreview();
      if(currentExact){$("result").textContent=formatFraction(currentExact);$("previewState").textContent="Kết quả từ lịch sử";}
      switchTab("calculator");
    });
    document.querySelectorAll(".tab").forEach(button=>button.addEventListener("click",()=>switchTab(button.dataset.tab)));
    $("closeInstallHelp").addEventListener("click",()=>$("installDialog").close());
    $("installHelpOk").addEventListener("click",()=>$("installDialog").close());
  }

  function setupInstall() {
    const installed=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;
    if(installed()){$("installBtn").hidden=true;return;}
    $("installBtn").hidden=false;
    window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();deferredInstallPrompt=event;$ ("installBtn").textContent="＋ Cài app";});
    window.addEventListener("appinstalled",()=>{deferredInstallPrompt=null;$ ("installBtn").hidden=true;toast("Đã cài Máy tính thông minh.");});
    $("installBtn").addEventListener("click",async()=>{
      if(deferredInstallPrompt){deferredInstallPrompt.prompt();const choice=await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;if(choice.outcome==="accepted")toast("Chrome đang cài ứng dụng.");else toast("Bạn chưa xác nhận cài ứng dụng.");}
      else $("installDialog").showModal();
    });
  }
  function setupServiceWorker() {
    if("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").then(reg=>{
        reg.update().catch(()=>{});
        if(reg.waiting)reg.waiting.postMessage({type:"SKIP_WAITING"});
      }).catch(()=>toast("Chưa đăng ký được chế độ ngoại tuyến. Hãy tải lại khi có mạng.")));
    }
  }

  setupEvents(); setupSettings(); applySettingsUI(); renderHistory(); setupRecognition(); setupInstall(); setupServiceWorker();
  if("speechSynthesis" in window)window.speechSynthesis.onvoiceschanged=refreshVoices;
})();
