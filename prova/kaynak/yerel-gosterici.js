// Local test shim for .dc.html (approximation of the canvas runtime, for click-testing only)
(function () {
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(p) { const n = typeof p === 'function' ? p(this.state) : p; this.state = Object.assign({}, this.state, n); window.__rerender && window.__rerender(); }
    forceUpdate() { window.__rerender && window.__rerender(); }
  }
  window.DCLogic = DCLogic;
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  function look(scope, path) {
    path = path.trim();
    if (path === 'true') return true; if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    if (/^'.*'$/.test(path)) return path.slice(1, -1);
    let v = scope;
    for (const k of path.split('.')) { if (v == null) { window.__errs.push('undefined path ' + path); return undefined; } v = v[k]; }
    if (v === undefined) window.__errs.push('undefined path ' + path);
    return v;
  }
  function val(str, scope) {
    const m = str.match(/^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/);
    if (m) return look(scope, m[1]);
    return str.replace(HOLE, (_, p) => { const v = look(scope, p); return v == null ? '' : String(v); });
  }
  function render(node, scope, out) {
    if (node.nodeType === 3) { out.appendChild(document.createTextNode(val(node.textContent, scope) + '')); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'helmet') { for (const c of node.childNodes) if (c.nodeType === 1) document.head.appendChild(c.cloneNode(true)); return; }
    if (tag === 'sc-for') {
      const list = val(node.getAttribute('list'), scope) || []; const as = node.getAttribute('as');
      if (!Array.isArray(list)) window.__errs.push('sc-for list not array');
      (list || []).forEach((it, i) => { const s = Object.assign(Object.create(scope), { [as]: it, $index: i }); for (const c of node.childNodes) render(c, s, out); });
      return;
    }
    if (tag === 'sc-if') { if (val(node.getAttribute('value'), scope)) for (const c of node.childNodes) render(c, scope, out); return; }
    const el = node.namespaceURI === 'http://www.w3.org/2000/svg' ? document.createElementNS(node.namespaceURI, node.tagName) : document.createElement(tag);
    for (const a of node.attributes) {
      if (a.name.startsWith('hint-')) continue;
      if (/^on[a-z]+$/i.test(a.name)) {
        const fn = val(a.value, scope); const ev = a.name.slice(2).toLowerCase();
        if (typeof fn !== 'function') window.__errs.push('handler not fn ' + a.value);
        else el.addEventListener(ev === 'change' && el.tagName === 'INPUT' ? 'change' : ev, fn);
        continue;
      }
      const v = val(a.value, scope);
      if (a.name === 'checked') { if (v && v !== 'false') el.setAttribute('checked', ''); el.checked = !!v && v !== 'false'; continue; }
      if (v === false || v == null) continue;
      el.setAttribute(a.name, v === true ? '' : v);
    }
    for (const c of node.childNodes) render(c, scope, el);
    out.appendChild(el);
  }
  window.addEventListener('DOMContentLoaded', () => {
    window.__errs = [];
    const xdc = document.querySelector('x-dc');
    const tpl = xdc.cloneNode(true); xdc.remove();
    const sc = document.querySelector('script[data-dc-script]');
    const props = {};
    try { const dp = JSON.parse(sc.getAttribute('data-props') || '{}'); for (const k in dp) if (k[0] !== '$' && 'default' in dp[k]) props[k] = dp[k].default; } catch (e) { window.__errs.push('data-props JSON: ' + e.message); }
    const Component = new Function('DCLogic', sc.textContent + '\nreturn Component;')(DCLogic);
    const inst = new Component(props); inst.props = props; inst.state = inst.state || {};
    const root = document.createElement('div'); root.id = '__root'; document.body.appendChild(root);
    window.__inst = inst;
    window.__rerender = () => { root.innerHTML = ''; const vals = inst.renderVals(); for (const c of tpl.childNodes) render(c, vals, root); };
    window.__rerender();
    if (inst.componentDidMount) inst.componentDidMount();
  });
})();
