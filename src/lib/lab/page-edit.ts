/**
 * Lets a learner change a web page by pressing on the page itself. Each part of the page gets a number
 * from its place in the code; a change made on the page is written back to that very place, and
 * nothing else in the code is touched.
 */
type Part = { tag: string; /** The opening tag. */ from: number; opened: number; /** What stands inside. */ closes: number; to: number; attrs: string; words: boolean; parent: number };
const ALONE = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'track', 'param']);
/** Parts whose inside is code, or is not on the page. */
const PIECES = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|head|title|textarea|svg|template|select|iframe|video|audio)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;

export function partsOf(html: string): Part[] {
  const parts: Part[] = [], open: number[] = [];
  for (const found of html.matchAll(PIECES)) {
    const [whole, , closing, name, attrs] = found, tag = name?.toLowerCase(), from = found.index;
    if (!tag || tag === 'html' || tag === 'body') continue;
    if (closing) {
      const at = open.findLastIndex((one) => parts[one].tag === tag);
      if (at < 0) continue;
      for (const one of open.splice(at)) { parts[one].closes = from; parts[one].to = parts[one].tag === tag ? from + whole.length : from; }
      continue;
    }
    const parent = open.at(-1) ?? -1;
    if (parent >= 0 && tag !== 'br') parts[parent].words = false;
    if (tag === 'br') continue;
    const alone = ALONE.has(tag) || attrs.trim().endsWith('/');
    parts.push({ tag, from, opened: from + whole.length, closes: from + whole.length, to: from + whole.length, attrs, words: !alone, parent });
    if (!alone) open.push(parts.length - 1);
  }
  // Something never closed goes on to the end, and is left alone.
  for (const one of open) { parts[one].closes = html.length; parts[one].to = html.length; parts[one].words = false; }
  return parts;
}
const cut = (html: string, from: number, to: number, put: string) => html.slice(0, from) + put + html.slice(to);
const forPage = (words: string) => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const forAttr = (words: string) => words.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The same page with each part's number on it. Lines stay where they are, so an error still names the right line. */
export function withNumbers(html: string): string {
  let made = html;
  const parts = partsOf(html);
  for (let i = parts.length - 1; i >= 0; i -= 1) { const at = parts[i].from + 1 + parts[i].tag.length; made = cut(made, at, at, ` data-rc="${i}"${parts[i].words ? ' data-rcw' : ''}`); }
  return made;
}
export function setWords(html: string, at: number, words: string): string {
  const part = partsOf(html)[at];
  return part?.words ? cut(html, part.opened, part.closes, forPage(words.replace(/\n+$/, '')).replace(/\n/g, '<br>')) : html;
}
export function setAttribute(html: string, at: number, name: string, value: string): string {
  const part = partsOf(html)[at];
  if (!part) return html;
  const now = new RegExp(`(\\s${name}\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s>]+)`, 'i').exec(part.attrs), start = part.from + 1 + part.tag.length;
  if (now) { const from = start + now.index + now[1].length; return cut(html, from, from + now[2].length, `"${forAttr(value)}"`); }
  return cut(html, start, start, ` ${name}="${forAttr(value)}"`);
}
export function setStyle(html: string, at: number, name: string, value: string): string {
  const part = partsOf(html)[at];
  if (!part) return html;
  const now = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(part.attrs);
  const rules = (now?.[2] ?? now?.[3] ?? '').split(';').map((one) => one.trim()).filter((one) => one && one.split(':')[0].trim().toLowerCase() !== name);
  return setAttribute(html, at, 'style', [...rules, ...(value ? [`${name}: ${value}`] : [])].join('; ').replace(/&quot;/g, "'"));
}
const lineStart = (html: string, at: number) => { let from = at; while (from > 0 && /[ \t]/.test(html[from - 1])) from -= 1; return from > 0 && html[from - 1] !== '\n' ? at : from; };
export function takeAway(html: string, at: number): string {
  const part = partsOf(html)[at];
  if (!part) return html;
  const from = lineStart(html, part.from);
  return cut(html, from, html[part.to] === '\n' && from !== part.from ? part.to + 1 : part.to, '');
}
export function copyPart(html: string, at: number): string {
  const part = partsOf(html)[at];
  return part ? cut(html, part.to, part.to, `\n${html.slice(lineStart(html, part.from), part.from)}${html.slice(part.from, part.to)}`) : html;
}
/** Changes places with the part beside it. Returns the page and the part's new number. */
export function movePart(html: string, at: number, by: -1 | 1): { html: string; at: number } | null {
  const parts = partsOf(html), part = parts[at];
  if (!part) return null;
  const beside = parts.map((one, i) => ({ ...one, i })).filter((one) => one.parent === part.parent);
  const other = beside[beside.findIndex((one) => one.i === at) + by];
  if (!other) return null;
  const [a, b] = by < 0 ? [other, part] : [part, other];
  const made = html.slice(0, a.from) + html.slice(b.from, b.to) + html.slice(a.to, b.from) + html.slice(a.from, a.to) + html.slice(b.to);
  const start = by < 0 ? a.from : b.to - (part.to - part.from);
  return { html: made, at: partsOf(made).findIndex((one) => one.from === start) };
}
/** Puts a new piece after the chosen part, or at the end of the page. */
export function addPiece(html: string, piece: string, after: number | null): string {
  const part = after == null ? null : partsOf(html)[after];
  if (part) return cut(html, part.to, part.to, `\n${piece}`);
  const end = html.toLowerCase().lastIndexOf('</body>');
  return end >= 0 ? cut(html, end, end, `${piece}\n`) : `${html.replace(/\n*$/, '')}\n${piece}\n`;
}

/**
 * Runs first inside the learner's page. The page is locked away from the rest of the site, so a few
 * things pages expect are given to it here: a memory, links that open, forms that do not wipe the
 * page. Errors are told in words. All on one line, so the learner's own line numbers stay true.
 */
const HELPER = `(function(){var tell=function(m){parent.postMessage({lab:m},'*')};
['localStorage','sessionStorage'].forEach(function(n){try{window[n].length}catch(e){var m={};Object.defineProperty(window,n,{value:{getItem:function(k){return k in m?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}})}});
var say=function(k){return function(){tell({does:k,words:[].map.call(arguments,function(a){try{return typeof a==='object'?JSON.stringify(a):String(a)}catch(e){return String(a)}}).join(' ')})}};['log','info','warn','error'].forEach(function(k){var old=console[k];console[k]=function(){old.apply(console,arguments);say(k==='error'?'error':'log').apply(null,arguments)}});
addEventListener('error',function(e){if(e.message)tell({does:'error',words:e.message.replace(/^Uncaught /,''),line:e.lineno||0})});addEventListener('unhandledrejection',function(e){tell({does:'error',words:String(e.reason&&e.reason.message||e.reason)})});
addEventListener('submit',function(e){if(!e.defaultPrevented){e.preventDefault();tell({does:'log',words:'The form was sent. A form needs JavaScript to do something with it.'})}});
addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a||e.defaultPrevented)return;var h=a.getAttribute('href')||'';if(h[0]==='#'){e.preventDefault();var t=h.length>1&&document.getElementById(decodeURIComponent(h.slice(1)));if(t)t.scrollIntoView({behavior:'smooth'});else scrollTo({top:0,behavior:'smooth'})}else if(/^https?:/i.test(h)){a.target='_blank';a.rel='noopener'}else if(!/^(mailto|tel|javascript):/i.test(h)){e.preventDefault();tell({does:'log',words:'The page "'+h+'" is not here. This work has one page.'})}});
addEventListener('scroll',function(){tell({does:'scroll',y:scrollY})},{passive:true});addEventListener('message',function(e){var m=e.data&&e.data.lab;if(!m||e.source!==parent)return;if(m.does==='scroll')scrollTo(0,m.y);if(m.does==='style'||m.does==='attr'){var el=document.querySelector('[data-rc="'+m.at+'"]');if(el){if(m.does==='style')el.style.setProperty(m.name,m.value);else el.setAttribute(m.name,m.value)}}});})();`.replace(/\n/g, '');

/** Added while the learner is changing the page: press a part to choose it, press words to type. */
const TOUCH = `(function(){var tell=function(m){parent.postMessage({lab:m},'*')},on=null;
var css=document.createElement('style');css.textContent='[data-rc]{cursor:pointer}[data-rc]:hover{outline:2px dashed #60a5fa;outline-offset:2px}[data-rc].rc-on{outline:3px solid #2563eb!important;outline-offset:2px}[data-rcw].rc-on{cursor:text}';
var ready=function(){document.head.appendChild(css);var w=window.__rcOn;if(w!=null){var el=document.querySelector('[data-rc="'+w+'"]');if(el)pick(el,true)}};
var hex=function(c){var m=c.match(/[\\d.]+/g);if(!m||(m.length>3&&+m[3]===0))return '';return '#'+m.slice(0,3).map(function(n){return('0'+Math.round(n).toString(16)).slice(-2)}).join('')};
var pick=function(el,quiet){if(on&&on!==el){on.classList.remove('rc-on');on.removeAttribute('contenteditable')}on=el;el.classList.add('rc-on');var s=getComputedStyle(el);if(el.hasAttribute('data-rcw')&&!quiet){el.setAttribute('contenteditable','true');el.focus()}tell({does:'pick',at:+el.dataset.rc,tag:el.tagName.toLowerCase(),words:el.hasAttribute('data-rcw'),color:hex(s.color),back:hex(s.backgroundColor),size:parseFloat(s.fontSize),middle:s.textAlign==='center',href:el.getAttribute('href')||''})};
addEventListener('click',function(e){e.preventDefault();e.stopImmediatePropagation();var el=e.target.closest&&e.target.closest('[data-rc]');if(el){if(el!==on)pick(el)}else{if(on){on.classList.remove('rc-on');on.removeAttribute('contenteditable');on=null}tell({does:'pick',at:-1,made:e.target!==document.body&&e.target!==document.documentElement})}},true);
addEventListener('input',function(e){var el=e.target;if(el===on)tell({does:'words',at:+el.dataset.rc,words:el.innerText})},true);
addEventListener('paste',function(e){if(e.target.closest('[contenteditable]')){e.preventDefault();document.execCommand('insertText',false,(e.clipboardData||{getData:function(){return''}}).getData('text/plain'))}},true);
if(document.readyState==='loading')addEventListener('DOMContentLoaded',ready);else ready()})();`.replace(/\n/g, '');

/** The page as the preview shows it. `chosen` keeps the same part chosen after the page is drawn again. */
export function pageInFrame(html: string, changing: boolean, chosen: number | null = null): string {
  const script = `<script>${HELPER}${changing ? `window.__rcOn=${chosen ?? 'null'};${TOUCH}` : ''}</script>`;
  const body = changing ? withNumbers(html) : html;
  const top = /^\s*<!doctype[^>]*>/i.exec(body)?.[0] ?? '';
  return `${top}${script}${body.slice(top.length)}`;
}
