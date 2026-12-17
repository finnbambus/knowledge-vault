// A small Obsidian for the browser: just enough of Obsidian's API and Dataview to run Knowledge Vault's real
// plugin (kv-tools) and dashboard views on the demo vault in docs/app/vault/ (built by site/build.py).
// Nothing here is Knowledge Vault code: it is the stage the real code runs on.
(() => {
  "use strict";
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const pad2 = (n) => String(n).padStart(2, "0");
  const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const dayOffset = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return isoDay(d); };
  const fillDates = (t) => t.replace(/\{\{d([+-]\d+)\}\}/g, (_, n) => dayOffset(+n));

  // ------------------------------------------------------------------ Obsidian's DOM helpers
  function applyOpts(el, o) {
    if (o == null) return el;
    if (typeof o === "string") { el.className = o; return el; }
    if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
    if (o.text != null) { if (o.text instanceof Node) el.appendChild(o.text); else el.textContent = o.text; }
    if (o.attr) for (const [k, v] of Object.entries(o.attr)) if (v != null && v !== false) el.setAttribute(k, v === true ? "" : v);
    for (const k of ["title", "href", "type", "value", "placeholder"]) if (o[k] != null) el.setAttribute(k, o[k]);
    if (o.parent) o.prepend ? o.parent.prepend(el) : o.parent.appendChild(el);
    return el;
  }
  const mk = (tag, o, cb) => { const e = applyOpts(document.createElement(tag), o); if (cb) cb(e); return e; };
  const NP = Node.prototype, EP = Element.prototype;
  Object.assign(NP, {
    empty() { while (this.firstChild) this.removeChild(this.firstChild); },
    detach() { this.parentNode && this.parentNode.removeChild(this); },
    createEl(tag, o, cb) { const e = mk(tag, o, cb); if (o && o.prepend) this.prepend(e); else this.appendChild(e); return e; },
    createDiv(o, cb) { return this.createEl("div", o, cb); },
    createSpan(o, cb) { return this.createEl("span", o, cb); },
    appendText(t) { this.appendChild(document.createTextNode(t)); },
    setText(t) { this.textContent = t; },
    instanceOf(c) { return this instanceof c; },
  });
  Object.assign(EP, {
    addClass(...c) { this.classList.add(...c.flatMap((x) => String(x).split(" ").filter(Boolean))); },
    addClasses(c) { this.addClass(...c); },
    removeClass(...c) { this.classList.remove(...c); },
    removeClasses(c) { this.classList.remove(...c); },
    toggleClass(c, v) { (Array.isArray(c) ? c : [c]).forEach((x) => this.classList.toggle(x, v)); },
    hasClass(c) { return this.classList.contains(c); },
    setAttr(k, v) { v == null ? this.removeAttribute(k) : this.setAttribute(k, v); },
    setAttrs(o) { for (const [k, v] of Object.entries(o)) this.setAttr(k, v); },
    getAttr(k) { return this.getAttribute(k); },
    find(s) { return this.querySelector(s); },
    findAll(s) { return [...this.querySelectorAll(s)]; },
    isShown() { return !!this.offsetParent; },
    setCssStyles(o) { Object.assign(this.style, o); },
    setCssProps(o) { for (const [k, v] of Object.entries(o)) this.style.setProperty(k, v); },
  });
  Object.assign(window, {
    createEl: (t, o, cb) => mk(t, o, cb), createDiv: (o, cb) => mk("div", o, cb), createSpan: (o, cb) => mk("span", o, cb),
    createFragment: (cb) => { const f = document.createDocumentFragment(); if (cb) cb(f); return f; },
    activeDocument: document, activeWindow: window, sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });

  // ------------------------------------------------------------------ a small YAML reader (frontmatter only)
  function scalar(v) {
    v = v.trim();
    if (v === "" || v === "~" || v === "null") return null;
    if (v === "true") return true;
    if (v === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(v)) return +v;
    if (v.startsWith("[") && v.endsWith("]")) {
      const inner = v.slice(1, -1).trim(); if (!inner) return [];
      const out = []; let cur = "", q = null;
      for (const ch of inner) {
        if (q) { cur += ch; if (ch === q) q = null; continue; }
        if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
        if (ch === ",") { out.push(scalar(cur)); cur = ""; continue; }
        cur += ch;
      }
      if (cur.trim()) out.push(scalar(cur));
      return out;
    }
    if (v.startsWith('"') && v.endsWith('"')) { try { return JSON.parse(v); } catch (e) { return v.slice(1, -1); } }
    if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
    if (v.startsWith("{")) { try { return JSON.parse(v); } catch (e) { return v; } }
    return v;
  }
  function parseYaml(text) {
    const out = {}; let key = null;
    for (const line of String(text).split("\n")) {
      if (!line.trim() || /^\s*#/.test(line)) continue;
      const item = line.match(/^\s+-\s+(.*)$/) || line.match(/^-\s+(.*)$/);
      if (item && key) { if (!Array.isArray(out[key])) out[key] = []; out[key].push(scalar(item[1])); continue; }
      const m = line.match(/^([^\s:][^:]*):(?:\s(.*))?$/);
      if (m) { key = m[1].trim(); const v = (m[2] || "").trim(); out[key] = v === "" ? null : scalar(v); }
    }
    return out;
  }
  const splitFm = (text) => {
    const m = String(text).match(/^---\n([\s\S]*?)\n---\n?/);
    return m ? { fm: parseYaml(m[1]), body: text.slice(m[0].length), fmLines: m[0].split("\n").length - 1 } : { fm: null, body: text, fmLines: 0 };
  };

  // ------------------------------------------------------------------ events
  class Events {
    constructor() { this._h = {}; }
    on(name, fn, ctx) { (this._h[name] = this._h[name] || []).push(fn); return { e: this, name, fn }; }
    off(name, fn) { this._h[name] = (this._h[name] || []).filter((f) => f !== fn); }
    offref(ref) { if (ref && ref.e) ref.e.off(ref.name, ref.fn); }
    trigger(name, ...a) { for (const f of [...(this._h[name] || [])]) { try { f(...a); } catch (e) { console.error(e); } } }
  }

  // ------------------------------------------------------------------ the obsidian module
  class TAbstractFile { constructor(path) { this.path = path; this.name = path.split("/").pop(); } }
  class TFile extends TAbstractFile {
    constructor(path) { super(path); const i = this.name.lastIndexOf("."); this.basename = i > 0 ? this.name.slice(0, i) : this.name; this.extension = i > 0 ? this.name.slice(i + 1) : ""; this.stat = { ctime: Date.now(), mtime: Date.now(), size: 0 }; }
  }
  class TFolder extends TAbstractFile { constructor(path) { super(path); this.children = []; } isRoot() { return this.path === "/"; } }

  const noticeHost = () => document.querySelector(".sim-notices") || document.body;
  class Notice {
    constructor(msg, ms = 4000) {
      this.noticeEl = mk("div", "notice"); this.noticeEl.textContent = typeof msg === "string" ? msg : "";
      if (msg instanceof Node) this.noticeEl.appendChild(msg);
      noticeHost().appendChild(this.noticeEl);
      if (ms) setTimeout(() => this.hide(), ms);
    }
    setMessage(m) { this.noticeEl.textContent = m; return this; }
    hide() { this.noticeEl.remove(); }
  }
  class Component {
    constructor() { this._cleanup = []; }
    load() {} unload() { this._cleanup.forEach((f) => { try { f(); } catch (e) {} }); }
    register(f) { this._cleanup.push(f); }
    registerEvent(ref) { this._cleanup.push(() => ref && ref.e && ref.e.offref(ref)); }
    registerDomEvent(t, ev, fn, o) { t.addEventListener(ev, fn, o); this._cleanup.push(() => t.removeEventListener(ev, fn, o)); }
    registerInterval(id) { this._cleanup.push(() => clearInterval(id)); return id; }
    addChild(c) { return c; } removeChild(c) { return c; }
  }
  class Plugin extends Component {
    constructor(app, manifest) { super(); this.app = app; this.manifest = manifest; this._pp = []; }
    addCommand(c) { (this.app.commands.commands[c.id] = c); return c; }
    addRibbonIcon(icon, title, cb) { const b = mk("div", { cls: "side-dock-ribbon-action clickable-icon", attr: { "aria-label": title } }); b.addEventListener("click", cb); this.app.__ribbon?.appendChild(b); return b; }
    addStatusBarItem() { return mk("div"); }
    addSettingTab() {} registerView() {} registerExtensions() {} registerEditorExtension() {} registerEditorSuggest() {} registerHoverLinkSource() {}
    registerMarkdownPostProcessor(fn) { this.app.__pp.push(fn); return fn; }
    registerMarkdownCodeBlockProcessor() {}
    registerObsidianProtocolHandler() {}
    async loadData() { try { return JSON.parse(localStorage.getItem("sim-plugin-" + this.manifest.id) || "null"); } catch (e) { return null; } }
    async saveData(d) { try { localStorage.setItem("sim-plugin-" + this.manifest.id, JSON.stringify(d)); } catch (e) {} }
  }
  class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = mk("div"); } display() {} hide() {} }
  class Modal {
    constructor(app) { this.app = app; this.containerEl = mk("div", "modal-container mod-dim"); this.modalEl = this.containerEl.createDiv("modal"); this.titleEl = this.modalEl.createDiv("modal-title"); this.contentEl = this.modalEl.createDiv("modal-content"); this.scope = { register() {} }; }
    open() { (document.querySelector(".sim-overlays") || document.body).appendChild(this.containerEl); this.containerEl.addEventListener("click", (e) => { if (e.target === this.containerEl) this.close(); }); this.onOpen && this.onOpen(); }
    close() { this.containerEl.remove(); this.onClose && this.onClose(); }
    setTitle(t) { this.titleEl.textContent = t; return this; }
  }
  class FuzzySuggestModal extends Modal { setPlaceholder() {} setInstructions() {} }
  class EditorSuggest { constructor(app) { this.app = app; } }
  class Setting {
    constructor(el) { this.settingEl = el.createDiv("setting-item"); this.infoEl = this.settingEl.createDiv("setting-item-info"); this.nameEl = this.infoEl.createDiv("setting-item-name"); this.descEl = this.infoEl.createDiv("setting-item-description"); this.controlEl = this.settingEl.createDiv("setting-item-control"); }
    setName(n) { this.nameEl.textContent = n; return this; } setDesc(d) { this.descEl.textContent = typeof d === "string" ? d : ""; return this; } setHeading() { this.settingEl.addClass("setting-item-heading"); return this; } setClass(c) { this.settingEl.addClass(c); return this; }
    addText(cb) { const i = this.controlEl.createEl("input", { type: "text" }); cb({ inputEl: i, setValue(v) { i.value = v ?? ""; return this; }, setPlaceholder(p) { i.placeholder = p; return this; }, onChange(f) { i.addEventListener("input", () => f(i.value)); return this; } }); return this; }
    addTextArea(cb) { const i = this.controlEl.createEl("textarea"); cb({ inputEl: i, setValue(v) { i.value = v ?? ""; return this; }, setPlaceholder(p) { i.placeholder = p; return this; }, onChange(f) { i.addEventListener("input", () => f(i.value)); return this; } }); return this; }
    addButton(cb) { const b = this.controlEl.createEl("button"); cb({ buttonEl: b, setButtonText(t) { b.textContent = t; return this; }, setCta() { b.addClass("mod-cta"); return this; }, setWarning() { return this; }, setIcon() { return this; }, setTooltip() { return this; }, onClick(f) { b.addEventListener("click", f); return this; } }); return this; }
    addToggle(cb) { const i = this.controlEl.createEl("input", { type: "checkbox" }); cb({ setValue(v) { i.checked = !!v; return this; }, onChange(f) { i.addEventListener("change", () => f(i.checked)); return this; } }); return this; }
    addDropdown(cb) { const s = this.controlEl.createEl("select"); cb({ selectEl: s, addOption(v, t) { s.createEl("option", { value: v, text: t }); return this; }, addOptions(o) { for (const [v, t] of Object.entries(o)) this.addOption(v, t); return this; }, setValue(v) { s.value = v; return this; }, onChange(f) { s.addEventListener("change", () => f(s.value)); return this; } }); return this; }
    addSlider(cb) { cb({ setLimits() { return this; }, setValue() { return this; }, setDynamicTooltip() { return this; }, onChange() { return this; } }); return this; }
    addExtraButton(cb) { cb({ setIcon() { return this; }, setTooltip() { return this; }, onClick() { return this; } }); return this; }
  }
  class Menu {
    constructor() { this.items = []; }
    addItem(cb) { const it = { title: "", cb: null, setTitle(t) { this.title = t; return this; }, setIcon() { return this; }, onClick(f) { this.cb = f; return this; }, setChecked() { return this; }, setSection() { return this; }, setDisabled() { return this; }, setWarning() { return this; } }; cb(it); this.items.push(it); return this; }
    addSeparator() { return this; }
    showAtMouseEvent(e) { this.showAtPosition({ x: e.clientX, y: e.clientY }); }
    showAtPosition(p) {
      document.querySelectorAll(".sim-menu").forEach((m) => m.remove());
      const host = document.querySelector(".sim-overlays") || document.body, r = host.getBoundingClientRect();
      const m = host.createDiv("menu sim-menu"); m.style.left = p.x - r.left + "px"; m.style.top = p.y - r.top + "px";
      for (const it of this.items) { const d = m.createDiv({ cls: "menu-item", text: it.title }); d.addEventListener("click", () => { m.remove(); it.cb && it.cb(); }); }
      setTimeout(() => document.addEventListener("click", () => m.remove(), { once: true }), 0);
    }
    hide() { document.querySelectorAll(".sim-menu").forEach((m) => m.remove()); }
  }
  const ICONS = { copy: "⧉", star: "★", "layout-dashboard": "▦", x: "×", check: "✓", plus: "+", trash: "🗑", "chevron-right": "›", "chevron-down": "⌄", "external-link": "↗", settings: "⚙", play: "▶", "file-text": "≡", presentation: "▭" };
  function setIcon(el, name) { el.empty?.(); const s = mk("span", { cls: "sim-icon", text: ICONS[name] || "•" }); el.appendChild(s); }
  function debounce(fn, ms = 0, reset = false) {
    let t = null, args = null;
    const d = (...a) => { args = a; if (t && !reset) return d; clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); return d; };
    d.cancel = () => { clearTimeout(t); t = null; return d; }; d.run = () => { if (t) { clearTimeout(t); t = null; fn(...args); } };
    return d;
  }
  const prepareFuzzySearch = (q) => (t) => (String(t).toLowerCase().includes(String(q).toLowerCase()) ? { score: 0, matches: [] } : null);
  class MarkdownView extends Component {
    constructor(leaf) { super(); this.leaf = leaf; this.file = null; this.containerEl = mk("div", { cls: "workspace-leaf-content", attr: { "data-type": "markdown" } }); this.previewMode = { rerender: () => this.leaf.render() }; this.editor = { getValue: () => "", setCursor() {}, scrollIntoView() {}, getCursor: () => ({ line: 0, ch: 0 }) }; }
    getViewType() { return "markdown"; } getMode() { return "preview"; } getState() { return { mode: "preview" }; } get currentMode() { return this.previewMode; }
  }
  const obsidian = {
    Plugin, PluginSettingTab, Modal, FuzzySuggestModal, EditorSuggest, Setting, Notice, Menu, Component, Events,
    TFile, TFolder, TAbstractFile, MarkdownView, setIcon, debounce, prepareFuzzySearch, parseYaml,
    editorInfoField: {}, Platform: { isMobile: false, isDesktop: true, isMacOS: true },
    normalizePath: (p) => p.replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
    requestUrl: async () => ({ text: "", json: {} }), moment: null, MarkdownRenderer: { render: async (app, md, el) => { el.innerHTML = inline(md); } },
  };
  window.require = (m) => { if (m === "obsidian") return obsidian; throw new Error("not available in the demo: " + m); };

  // ------------------------------------------------------------------ markdown (reading view)
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function inline(s) {
    const codes = [];
    s = esc(s).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s.replace(/%%.*?%%/g, "")
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_, l, a) => `<a class="internal-link" data-href="${l}" href="${l}">${a}</a>`)
      .replace(/\[\[([^\]]+)\]\]/g, (_, l) => `<a class="internal-link" data-href="${l}" href="${l}">${l.split("#")[0]}</a>`)
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a class="external-link" href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/(^|[\s(])_([^_]+)_(?=[\s.,;:)!?]|$)/g, "$1<em>$2</em>")
      .replace(/==([^=]+)==/g, "<mark>$1</mark>").replace(/~~([^~]+)~~/g, "<del>$1</del>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  }
  // split a note body into Obsidian's top-level blocks: [{type, lines, start, end}]
  function blocks(body, offset) {
    const L = body.split("\n"), out = []; let i = 0;
    const push = (type, a, b, extra) => out.push({ type, lines: L.slice(a, b + 1), start: a + offset, end: b + offset, ...extra });
    while (i < L.length) {
      const l = L[i];
      if (!l.trim()) { i++; continue; }
      if (/^%%/.test(l.trim())) { let j = i; if (!/%%.*%%/.test(l.trim()) || l.trim() === "%%") { j++; while (j < L.length && !/%%/.test(L[j])) j++; } push("comment", i, j); i = j + 1; continue; }
      const fence = l.match(/^(```|~~~)\s*(\S*)/);
      if (fence) { let j = i + 1; while (j < L.length && !L[j].startsWith(fence[1])) j++; push("code", i, j, { lang: fence[2] }); i = j + 1; continue; }
      if (/^#{1,6}\s/.test(l)) { push("heading", i, i); i++; continue; }
      if (/^(\s*[-*_]){3,}\s*$/.test(l)) { push("hr", i, i); i++; continue; }
      if (/^\s*>/.test(l)) { let j = i; while (j + 1 < L.length && /^\s*>/.test(L[j + 1])) j++; push("quote", i, j); i = j + 1; continue; }
      if (/^\|/.test(l)) { let j = i; while (j + 1 < L.length && /^\|/.test(L[j + 1])) j++; push("table", i, j); i = j + 1; continue; }
      if (/^\s*([-*+]|\d+\.)\s/.test(l)) { let j = i; while (j + 1 < L.length && (/^\s*([-*+]|\d+\.)\s/.test(L[j + 1]) || /^\s+\S/.test(L[j + 1]))) j++; push("list", i, j); i = j + 1; continue; }
      let j = i; while (j + 1 < L.length && L[j + 1].trim() && !/^(#{1,6}\s|```|~~~|>|\||\s*([-*+]|\d+\.)\s)/.test(L[j + 1])) j++; push("p", i, j); i = j + 1;
    }
    return out;
  }
  function listHTML(lines) {
    const items = lines.map((l) => { const m = l.match(/^(\s*)([-*+]|\d+\.)\s(.*)$/); return m ? { ind: m[1].replace(/\t/g, "    ").length, ord: /\d/.test(m[2]), text: m[3] } : null; }).filter(Boolean);
    let html = "", stack = [];
    for (const it of items) {
      while (stack.length && it.ind < stack[stack.length - 1].ind) { html += `</li></${stack.pop().tag}>`; }
      if (!stack.length || it.ind > stack[stack.length - 1].ind) { const tag = it.ord ? "ol" : "ul"; stack.push({ ind: it.ind, tag }); html += `<${tag}>`; } else html += "</li>";
      const task = it.text.match(/^\[([ xX])\]\s(.*)$/);
      html += task ? `<li class="task-list-item${task[1] !== " " ? " is-checked" : ""}" data-task="${task[1].trim()}"><input type="checkbox" class="task-list-item-checkbox"${task[1] !== " " ? " checked" : ""}>${inline(task[2])}` : `<li>${inline(it.text)}`;
    }
    while (stack.length) html += `</li></${stack.pop().tag}>`;
    return html;
  }
  function blockEl(b) {
    const d = mk("div");
    if (b.type === "heading") { const m = b.lines[0].match(/^(#{1,6})\s+(.*)$/); const h = d.createEl("h" + m[1].length, { attr: { "data-heading": m[2] } }); h.innerHTML = inline(m[2]); d.className = "el-h" + m[1].length; }
    else if (b.type === "p") { d.className = "el-p"; d.innerHTML = `<p>${b.lines.map(inline).join("<br>")}</p>`; }
    else if (b.type === "list") { d.className = /^\s*\d/.test(b.lines[0]) ? "el-ol" : "el-ul"; d.innerHTML = listHTML(b.lines); }
    else if (b.type === "hr") { d.className = "el-hr"; d.innerHTML = "<hr>"; }
    else if (b.type === "table") {
      d.className = "el-table"; const rows = b.lines.filter((l) => !/^\|\s*:?-{2,}/.test(l)).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim())));
      d.innerHTML = `<table><thead><tr>${rows[0].map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    } else if (b.type === "quote") {
      const raw = b.lines.map((l) => l.replace(/^\s*>\s?/, "")), co = raw[0].match(/^\[!(\w+)\][+-]?\s*(.*)$/);
      if (co) { d.className = "el-div"; d.innerHTML = `<div class="callout" data-callout="${co[1].toLowerCase()}"><div class="callout-title"><div class="callout-title-inner">${inline(co[2] || co[1])}</div></div><div class="callout-content"><p>${raw.slice(1).map(inline).join("<br>")}</p></div></div>`; }
      else { d.className = "el-blockquote"; d.innerHTML = `<blockquote><p>${raw.map(inline).join("<br>")}</p></blockquote>`; }
    } else if (b.type === "code") { d.className = "el-pre"; d.innerHTML = `<pre><code>${esc(b.lines.slice(1, -1).join("\n"))}</code></pre>`; }
    return d;
  }

  // ------------------------------------------------------------------ Dataview
  class DataArray extends Array {
    static get [Symbol.species]() { return DataArray; }
    where(f) { return this.filter(f); }
    array() { return Array.from(this); }
    values() { return Array.from(this); }
    first() { return this[0]; } last() { return this[this.length - 1]; }
    limit(n) { return this.slice(0, n); }
    sort(key, dir) {
      if (!key || key.length === 2) return Array.prototype.sort.call(this, key);
      const s = dir === "desc" ? -1 : 1;
      return DataArray.from(this).__sortBy(key, s);
    }
    __sortBy(key, s) { Array.prototype.sort.call(this, (a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * s; }); return this; }
    distinct(f = (x) => x) { const seen = new Set(); return this.filter((x) => { const k = f(x); if (seen.has(k)) return false; seen.add(k); return true; }); }
    groupBy(f) { const m = new Map(); for (const x of this) { const k = f(x); if (!m.has(k)) m.set(k, DataArray.from([])); m.get(k).push(x); } return DataArray.from([...m].map(([key, rows]) => ({ key, rows }))); }
    mutate(f) { this.forEach(f); return this; }
    get file() { return DataArray.from(this.map((p) => p.file)); }
  }
  const linkObj = (path, display) => ({ path, display, type: "file", toString() { return `[[${display || path}]]`; } });
  const dayObj = (ms) => { const d = new Date(ms); return { toISODate: () => isoDay(d), ts: ms, toMillis: () => ms, toJSDate: () => d, toString: () => isoDay(d) }; };

  // ------------------------------------------------------------------ the app
  async function boot(opts) {
    const base = opts.base.replace(/\/?$/, "/");
    const manifest = await (await fetch(base + "manifest.json")).json();
    const files = new Map(), folders = new Map(), texts = new Map(), meta = new Map(), binUrl = new Map();
    const rootF = new TFolder("/"); rootF.name = ""; folders.set("/", rootF);
    const folderOf = (path) => {
      if (!path || path === "/") return rootF;
      if (folders.has(path)) return folders.get(path);
      const f = new TFolder(path); folders.set(path, f);
      const parent = folderOf(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/");
      f.parent = parent; parent.children.push(f); return f;
    };
    const addFile = (path) => {
      if (files.has(path)) return files.get(path);
      const f = new TFile(path); files.set(path, f);
      const parent = folderOf(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "/");
      f.parent = parent; parent.children.push(f); return f;
    };
    const indexMeta = (path) => {
      const t = texts.get(path); if (path.endsWith(".md") && t != null) {
        const { fm, body, fmLines } = splitFm(t), headings = [], links = [];
        body.split("\n").forEach((l, i) => { const m = l.match(/^(#{1,6})\s+(.*)$/); if (m) headings.push({ heading: m[2], level: m[1].length, position: { start: { line: i + fmLines } } }); });
        for (const m of t.matchAll(/\[\[([^\]|#]+)/g)) links.push({ link: m[1] });
        meta.set(path, { frontmatter: fm || undefined, headings, links, frontmatterLinks: [] });
      }
    };
    await Promise.all(Object.entries(manifest.files).map(async ([path, info]) => {
      const f = addFile(path); f.stat.size = info.size;
      if (info.text) { const t = fillDates(await (await fetch(base + info.url)).text()); texts.set(path, t); }
      else binUrl.set(path, base + info.url);
    }));
    for (const p of texts.keys()) indexMeta(p);

    const vaultEv = new Events(), metaEv = new Events(), wsEv = new Events();
    const byName = (name) => {
      name = String(name).replace(/\.md$/, "");
      if (files.has(name + ".md")) return files.get(name + ".md");
      if (files.has(name)) return files.get(name);
      for (const f of files.values()) if (f.basename === name || f.name === name) return f;
      return null;
    };
    const setText = (path, t, isNew) => {
      const f = addFile(path); texts.set(path, t); f.stat.mtime = Date.now(); f.stat.size = t.length; indexMeta(path);
      vaultEv.trigger(isNew ? "create" : "modify", f);
      if (path.endsWith(".md")) { metaEv.trigger("changed", f, t, meta.get(path)); scheduleRefresh(path); }
      return f;
    };
    const removePath = (path) => {
      const f = files.get(path) || folders.get(path); if (!f) return;
      const kids = [...files.keys(), ...folders.keys()].filter((p) => p.startsWith(path + "/"));
      kids.forEach((p) => { files.delete(p); folders.delete(p); texts.delete(p); meta.delete(p); });
      files.delete(path); folders.delete(path); texts.delete(path); meta.delete(path);
      if (f.parent) f.parent.children = f.parent.children.filter((c) => c !== f);
      vaultEv.trigger("delete", f); scheduleRefresh(path);
    };
    const readBin = async (path) => { const u = binUrl.get(path); if (u) return await (await fetch(u)).arrayBuffer(); if (texts.has(path)) return new TextEncoder().encode(texts.get(path)).buffer; throw new Error("no file " + path); };
    const adapter = {
      read: async (p) => { if (!texts.has(p)) throw new Error("ENOENT " + p); return texts.get(p); },
      write: async (p, t) => { setText(p, String(t), !files.has(p)); },
      append: async (p, t) => { setText(p, (texts.get(p) || "") + t, !files.has(p)); },
      exists: async (p) => files.has(p) || folders.has(p),
      list: async (dir) => { const f = folders.get(dir); return { files: (f?.children || []).filter((c) => c instanceof TFile).map((c) => c.path), folders: (f?.children || []).filter((c) => c instanceof TFolder).map((c) => c.path) }; },
      readBinary: readBin, writeBinary: async (p) => { addFile(p); },
      mkdir: async (p) => { folderOf(p); }, remove: async (p) => removePath(p), rmdir: async (p) => removePath(p), trashSystem: async (p) => removePath(p), trashLocal: async (p) => removePath(p),
      rename: async (a, b) => { if (texts.has(a)) { const t = texts.get(a); removePath(a); setText(b, t, true); } },
      stat: async (p) => { const f = files.get(p); return f ? { type: "file", ...f.stat } : folders.has(p) ? { type: "folder" } : null; },
      getResourcePath: (p) => binUrl.get(p) || "", getBasePath: () => "/demo-vault",
    };
    const vault = Object.assign(vaultEv, {
      adapter, configDir: ".obsidian", getName: () => "Demo vault",
      getAbstractFileByPath: (p) => files.get(p) || folders.get(p) || null,
      getFileByPath: (p) => files.get(p) || null, getFolderByPath: (p) => folders.get(p) || null,
      getRoot: () => rootF,
      getMarkdownFiles: () => [...files.values()].filter((f) => f.extension === "md"),
      getFiles: () => [...files.values()], getAllLoadedFiles: () => [...files.values(), ...folders.values()],
      read: async (f) => texts.get(f.path) ?? "", cachedRead: async (f) => texts.get(f.path) ?? "",
      modify: async (f, t) => { setText(f.path, t); }, process: async (f, fn) => { const t = fn(texts.get(f.path) ?? ""); setText(f.path, t); return t; },
      create: async (p, t) => setText(p, t, true), createFolder: async (p) => folderOf(p), createBinary: async (p) => addFile(p),
      delete: async (f) => removePath(f.path), trash: async (f) => removePath(f.path),
      rename: async (f, to) => adapter.rename(f.path, to), getResourcePath: (f) => binUrl.get(f.path) || "",
    });
    const metadataCache = Object.assign(metaEv, {
      getFileCache: (f) => (f ? meta.get(f.path) || null : null), getCache: (p) => meta.get(p) || null,
      getFirstLinkpathDest: (name) => byName(String(name).split("#")[0]),
      fileToLinktext: (f) => f.basename, resolvedLinks: {}, unresolvedLinks: {},
    });

    // ---- the window: ribbon, file tree, one pane with tabs
    const host = opts.host; host.classList.add("sim-root", "theme-dark");
    host.innerHTML = `<div class="sim-ribbon"></div><div class="sim-side"><div class="sim-side-head">Demo vault</div><div class="sim-tree"></div></div>
      <div class="sim-main"><div class="sim-tabs"></div><div class="sim-leaf"></div></div><div class="sim-right"></div><div class="sim-overlays"><div class="sim-notices"></div></div>`;
    if (opts.side === false) host.classList.add("is-side-closed");
    const sideBtn = mk("div", { cls: "sim-ribbon-btn sim-side-toggle", attr: { "aria-label": "Show or hide the file tree", role: "button" } });
    sideBtn.addEventListener("click", () => host.classList.toggle("is-side-closed"));
    const ribbon = host.querySelector(".sim-ribbon"); ribbon.appendChild(sideBtn); const right = host.querySelector(".sim-right");
    const _r = ribbon, tree = host.querySelector(".sim-tree"), tabsEl = host.querySelector(".sim-tabs"), leafHost = host.querySelector(".sim-leaf");
    const overlays = host.querySelector(".sim-overlays");
    // things the plugin and dashboard put on document.body (packs, pills, popovers, toasts) live in the window
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n instanceof Element && n.parentElement === document.body && /\b(kv|kvt|kp|notice|modal|menu|tooltip)/.test(n.className || "")) overlays.appendChild(n); })
      .observe(document.body, { childList: true });

    const app = { vault, metadataCache, workspace: null, commands: { commands: {}, executeCommandById(id) { const c = this.commands[id]; c && c.callback && c.callback(); } },
      plugins: { plugins: {}, enabledPlugins: new Set(["dataview", "kv-tools"]) }, fileManager: null, setting: { open() {}, openTabById() {} },
      openWithDefaultApp: () => {}, isMobile: false, __pp: [], __ribbon: ribbon, loadLocalStorage: (k) => localStorage.getItem("sim-" + k), saveLocalStorage: (k, v) => localStorage.setItem("sim-" + k, v) };
    app.fileManager = {
      trashFile: async (f) => removePath(f.path), renameFile: async (f, to) => adapter.rename(f.path, to),
      processFrontMatter: async (f, fn) => {
        const t = texts.get(f.path) || "", { fm, body } = splitFm(t), o = fm || {}; fn(o);
        const y = Object.entries(o).map(([k, v]) => `${k}: ${v == null ? "" : Array.isArray(v) ? JSON.stringify(v) : typeof v === "string" && /[:\[\]]/.test(v) ? JSON.stringify(v) : v}`).join("\n");
        setText(f.path, `---\n${y}\n---\n${body}`);
      },
      generateMarkdownLink: (f) => `[[${f.basename}]]`,
    };

    // a leaf shows one note in reading view
    class Leaf {
      constructor() { this.view = new MarkdownView(this); this.history = []; }
      getViewState() { return { type: "markdown", state: { file: this.view.file?.path, mode: "preview" } }; }
      async setViewState(st) { if (st?.state?.file) await this.openFile(files.get(st.state.file)); }
      async openFile(f) { if (!f) return; if (this.view.file && this.view.file !== f) this.history.push(this.view.file.path); this.view.file = f; await this.render(); wsEv.trigger("file-open", f); wsEv.trigger("active-leaf-change", this); wsEv.trigger("layout-change"); }
      detach() {} setPinned() {} getDisplayText() { return this.view.file?.basename || ""; }
      async render() { await renderNote(this); }
    }
    const leaf = new Leaf();
    leafHost.appendChild(leaf.view.containerEl);
    const workspace = Object.assign(wsEv, {
      activeLeaf: leaf, containerEl: host, rootSplit: {}, leftSplit: { collapsed: false }, rightSplit: { collapsed: true },
      layoutReady: false, onLayoutReady(fn) { if (this.layoutReady) setTimeout(fn, 0); else (this.__ready = this.__ready || []).push(fn); },
      getLeaf: () => leaf, getMostRecentLeaf: () => leaf, getRightLeaf: () => leaf, getLeftLeaf: () => leaf, createLeafBySplit: () => leaf, splitActiveLeaf: () => leaf,
      getActiveViewOfType: (T) => (leaf.view instanceof T ? leaf.view : null), getActiveFile: () => leaf.view.file,
      iterateAllLeaves: (fn) => fn(leaf), iterateRootLeaves: (fn) => fn(leaf), getLeavesOfType: (t) => (t === "markdown" ? [leaf] : []),
      revealLeaf: async () => {}, setActiveLeaf: () => {}, detachLeavesOfType: () => {}, requestSaveLayout: () => {},
      openLinkText: async (link, src) => { const f = byName(String(link).split("#")[0]); if (f && f.extension === "md") await leaf.openFile(f); },
    });
    app.workspace = workspace;
    window.app = app;

    // ---- rendering a note: Obsidian's reading-view structure, post-processors, dataviewjs blocks
    const dvRuns = new Set(); let refreshT = null, rendering = false;
    function scheduleRefresh(path) { if (rendering) return; clearTimeout(refreshT); refreshT = setTimeout(() => { const f = leaf.view.file; if (f && /```dataviewjs/.test(texts.get(f.path) || "") && !path.startsWith("_meta/")) leaf.render(); }, 900); }
    function makeDv(container, sourcePath) {
      const page = (p) => {
        const f = typeof p === "string" ? byName(p) || files.get(p) : p; if (!f) return undefined;
        const m = meta.get(f.path) || {}, fm = m.frontmatter || {};
        const folder = f.parent && f.parent.path !== "/" ? f.parent.path : "";
        return { ...fm, file: { name: f.basename, path: f.path, folder, ext: f.extension, link: linkObj(f.path, f.basename), frontmatter: fm, size: f.stat.size,
          mtime: dayObj(f.stat.mtime), ctime: dayObj(f.stat.ctime), cday: dayObj(f.stat.ctime), mday: dayObj(f.stat.mtime), tags: [], etags: [], aliases: fm.aliases || [], inlinks: [], outlinks: [], tasks: [] } };
      };
      const dv = {
        container, app, currentFilePath: sourcePath, component: new Component(),
        current: () => page(files.get(sourcePath)), page,
        pages(src = "") {
          const parts = String(src).split(/\s+or\s+/).map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
          const list = [...files.values()].filter((f) => f.extension === "md" && (!parts.length || parts.some((p) => f.path === p + ".md" || f.path.startsWith(p + "/"))));
          return DataArray.from(list.map(page));
        },
        array: (a) => DataArray.from(a || []),
        fileLink: (p, embed, display) => linkObj(p, display || p),
        date: (s) => (s ? { toISODate: () => String(s).slice(0, 10), toString: () => String(s) } : null),
        el: (tag, text, o = {}) => { const e = container.createEl(tag, { cls: o.cls, attr: o.attr }); if (text instanceof Node) e.appendChild(text); else if (text != null) e.innerHTML = inline(String(text)); return e; },
        paragraph: (t, o) => dv.el("p", t, o), span: (t, o) => dv.el("span", t, o), header: (n, t, o) => dv.el("h" + n, t, o),
        list: (items) => { const u = container.createEl("ul"); for (const x of items || []) u.createEl("li", { text: String(x) }); return u; },
        table: (h, rows) => { const t = container.createEl("table"); const tr = t.createEl("thead").createEl("tr"); h.forEach((x) => tr.createEl("th", { text: x })); const tb = t.createEl("tbody"); (rows || []).forEach((r) => { const row = tb.createEl("tr"); r.forEach((c) => row.createEl("td", { text: String(c ?? "") })); }); return t; },
        io: { load: async (p) => texts.get(p), csv: async () => [] },
        async view(path, input) {
          let src = texts.get(path + ".js"), css = null;
          if (src == null) { src = texts.get(path + "/view.js"); css = texts.get(path + "/view.css"); }
          if (src == null) { container.createDiv({ cls: "dataview-error", text: "Dataview: no view at " + path }); return; }
          if (css) container.createEl("style", { text: css });
          try { await new AsyncFunction("dv", "input", src)(dv, input); } catch (e) { console.error("dv.view " + path, e); container.createEl("pre", { cls: "dataview-error", text: String(e && e.stack || e) }); }
        },
        luxon: null,
      };
      return dv;
    }
    async function renderNote(lf) {
      const f = lf.view.file, view = lf.view, ce = view.containerEl; if (!f) return;
      rendering = true;
      try {
        const text = texts.get(f.path) || "", { fm, body, fmLines } = splitFm(text);
        const css = [].concat(fm?.cssclasses || fm?.cssclass || []).filter(Boolean);
        ce.innerHTML = "";
        const header = ce.createDiv("view-header"); header.createDiv({ cls: "view-header-title", text: f.basename });
        const vc = ce.createDiv("view-content");
        const reading = vc.createDiv("markdown-reading-view");
        const pv = reading.createDiv("markdown-preview-view markdown-rendered node-insert-event is-readable-line-width allow-fold-headings allow-fold-lists show-indentation-guide");
        css.forEach((c) => pv.addClass(String(c)));
        const sizer = pv.createDiv("markdown-preview-sizer markdown-preview-section");
        sizer.createDiv("markdown-preview-pusher");
        const mh = sizer.createDiv("mod-header"); mh.createDiv({ cls: "inline-title", text: f.basename });
        const bl = blocks(body, fmLines);
        const ctx = (el, b) => ({ sourcePath: f.path, frontmatter: fm || undefined, docId: f.path, addChild() {}, getSectionInfo: () => ({ text, lineStart: b.start, lineEnd: b.end }) });
        const pending = [];
        for (const b of bl) {
          if (b.type === "comment") continue;
          if (b.type === "code" && b.lang === "dataviewjs") {
            const wrap = sizer.createDiv("el-pre"); const box = wrap.createDiv("block-language-dataviewjs node-insert-event");
            const code = b.lines.slice(1, -1).join("\n"), dv = makeDv(box, f.path);
            pending.push((async () => { try { await new AsyncFunction("dv", "input", code)(dv, undefined); } catch (e) { console.error(e); box.createEl("pre", { cls: "dataview-error", text: String(e && e.stack || e) }); } })());
            continue;
          }
          const el = blockEl(b); sizer.appendChild(el);
          el.querySelectorAll("a.internal-link").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); workspace.openLinkText(a.dataset.href, f.path); }));
          for (const pp of app.__pp) { try { pp(el, ctx(el, b)); } catch (e) { console.error("post-processor", e); } }
        }
        sizer.createDiv("mod-footer");
        await Promise.all(pending);
        markTree();
        opts.onOpen && opts.onOpen(f);
      } finally { setTimeout(() => { rendering = false; }, 50); }
    }

    // ---- file tree
    function drawTree() {
      tree.innerHTML = "";
      const show = (opts.tree || ["Dashboard.md", "Topics", "Degrees", "Sessions", "Dailies", "Pocket.md"]);
      const walk = (node, depth, box) => {
        const kids = [...node.children].filter((c) => !c.name.startsWith(".") && c.name !== "_meta").sort((a, b) => (b instanceof TFolder) - (a instanceof TFolder) || a.name.localeCompare(b.name));
        for (const c of kids) {
          if (depth === 0 && !show.includes(c.path)) continue;
          if (c instanceof TFolder) {
            const d = box.createDiv({ cls: "sim-tree-folder", attr: { style: `--d:${depth}` } }); d.createSpan({ cls: "sim-caret", text: "›" }); d.createSpan({ text: c.name });
            const sub = box.createDiv("sim-tree-kids"); sub.hidden = true;
            d.addEventListener("click", () => { sub.hidden = !sub.hidden; d.classList.toggle("is-open", !sub.hidden); if (!sub.hidden && !sub.childElementCount) walk(c, depth + 1, sub); });
          } else if (c.extension === "md") {
            const d = box.createDiv({ cls: "sim-tree-file", text: c.basename, attr: { style: `--d:${depth}`, "data-path": c.path } });
            d.addEventListener("click", () => leaf.openFile(c));
          }
        }
      };
      walk(rootF, 0, tree);
    }
    function markTree() { const p = leaf.view.file?.path; tree.querySelectorAll(".sim-tree-file").forEach((d) => d.classList.toggle("is-active", d.dataset.path === p)); tabsEl.innerHTML = ""; const t = tabsEl.createDiv("sim-tab is-active"); t.createSpan({ text: leaf.view.file?.basename || "" }); }
    drawTree();

    // ---- load the plugin from the vault like Obsidian does
    const pluginDir = ".obsidian/plugins/kv-tools/";
    for (const css of [pluginDir + "styles.css", ".obsidian/snippets/kv-dashboard.css"]) { const s = document.createElement("style"); s.textContent = texts.get(css) || ""; s.dataset.sim = css; document.head.appendChild(s); }
    const module = { exports: {} };
    new Function("module", "exports", "require", texts.get(pluginDir + "main.js"))(module, module.exports, window.require);
    const plugin = new module.exports(app, JSON.parse(texts.get(pluginDir + "manifest.json")));
    app.plugins.plugins["kv-tools"] = plugin;
    await plugin.onload();
    workspace.layoutReady = true; (workspace.__ready || []).forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

    const sim = {
      app, plugin, leaf, files, texts, byName, right, host,
      open: async (path) => { const f = files.get(path) || byName(path); if (f) await leaf.openFile(f); return f; },
      back: async () => { const p = leaf.history.pop(); if (p) { const f = files.get(p); leaf.view.file = f; await leaf.render(); } },
      rerender: () => leaf.render(),
      read: (p) => texts.get(p), write: (p, t) => setText(p, t, !files.has(p)),
      dashTab: async (k) => { localStorage.setItem("kv-dash-tab", k); if (leaf.view.file?.path !== "Dashboard.md") await sim.open("Dashboard.md"); else await leaf.render(); },
      today: dayOffset(0), dayOffset,
    };
    return sim;
  }
  window.KVSim = { boot };
})();
