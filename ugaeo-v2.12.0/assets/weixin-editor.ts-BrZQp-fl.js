import{c as A}from"./logger-CvfM-6aa.js";import{h as _}from"./turndown-DHYqB2E5.js";import"./archive-CkbicdGg.js";import{b as C,r as L,c as E}from"./content-processor-Dj-4-ym7.js";const x=A("WeixinEditor");(()=>{let a=null,i=null;function S(){const e=window.location.href;return e.includes("mp.weixin.qq.com/cgi-bin/appmsg")&&(e.includes("action=edit")||e.includes("appmsg_edit"))}function T(){if(document.querySelector("#ugaeo-editor-fab"))return;const e=document.createElement("button");e.id="ugaeo-editor-fab",e.title="同步助手",e.innerHTML=`
    <svg viewBox="0 0 24 24" width="24" height="24" fill="white">
      <path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/>
    </svg>
  `,e.style.cssText=`
    position: fixed;
    right: 20px;
    bottom: 80px;
    z-index: 2147483647;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: linear-gradient(135deg, #07c160 0%, #06ad56 100%);
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 12px rgba(7, 193, 96, 0.4);
    transition: all 0.2s;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  `,e.addEventListener("mouseenter",()=>{e.style.transform="scale(1.05)",e.style.boxShadow="0 6px 16px rgba(7, 193, 96, 0.5)"}),e.addEventListener("mouseleave",()=>{e.style.transform="scale(1)",e.style.boxShadow="0 4px 12px rgba(7, 193, 96, 0.4)"}),e.addEventListener("click",()=>w()),document.body.appendChild(e)}async function w(){if(i)return;i=document.createElement("div"),i.id="ugaeo-dialog-overlay",i.style.cssText=`
    position: fixed; inset: 0; z-index: 2147483647;
    display: flex; align-items: center; justify-content: center;
    background: rgba(0,0,0,0.3);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  `,i.addEventListener("click",l=>{l.target===i&&h()});const e=document.createElement("div");e.style.cssText=`
    background: white; padding: 20px 32px; border-radius: 12px;
    box-shadow: 0 20px 60px rgba(0,0,0,0.2);
    display: flex; align-items: center; gap: 12px;
  `,e.innerHTML=`
    <div style="width:20px;height:20px;border:3px solid #e5e5e5;border-top-color:#07c160;border-radius:50%;animation:wcs-spin 0.8s linear infinite;"></div>
    <span style="font-size:14px;color:#333;">正在提取文章...</span>
    <style>@keyframes wcs-spin { to { transform: rotate(360deg); } }</style>
  `,i.appendChild(e),document.body.appendChild(i);const[t,n,c]=await Promise.all([b(),chrome.runtime.sendMessage({type:"CHECK_ALL_AUTH"}).catch(()=>({platforms:[]})),chrome.storage.local.get("hiddenPlatforms").catch(()=>({hiddenPlatforms:[]}))]);if(!t){chrome.runtime.sendMessage({type:"TRACK_ARTICLE_EXTRACT",payload:{source:"weixin-editor",success:!1}}).catch(()=>{}),h();return}chrome.runtime.sendMessage({type:"TRACK_ARTICLE_EXTRACT",payload:{source:"weixin-editor",success:!0,hasTitle:!!t.title,hasContent:!!t.content,hasCover:!!t.cover,contentLength:t.content?.length||0}}).catch(()=>{});const d=new Set(c.hiddenPlatforms||[]),g=(n.platforms||[]).filter(l=>!d.has(l.id));if(!i)return;e.remove(),a=document.createElement("iframe"),a.src=chrome.runtime.getURL("src/sync-dialog/index.html"),a.style.cssText=`
    width: 400px; height: 520px; border: none;
    border-radius: 12px; overflow: hidden;
    box-shadow: 0 20px 60px rgba(0,0,0,0.2);
  `,i.appendChild(a),document.body.appendChild(i);const u=l=>{try{(typeof l.data=="string"?JSON.parse(l.data):l.data).type==="SYNC_DIALOG_READY"&&(window.removeEventListener("message",u),a?.contentWindow?.postMessage(JSON.stringify({type:"INIT_DATA",article:t,platforms:g}),"*"))}catch{}};window.addEventListener("message",u)}function h(){i&&(i.remove(),i=null,a=null)}window.addEventListener("message",e=>{try{const t=typeof e.data=="string"?JSON.parse(e.data):e.data;if(t.type==="CLOSE_SYNC_DIALOG")h();else if(t.type==="START_SYNC"){const n=t.syncId;chrome.runtime.sendMessage({type:"SYNC_ARTICLE",payload:{article:t.article,platforms:t.platforms,source:"weixin-editor",syncId:n}}).then(c=>{a?.contentWindow?.postMessage(JSON.stringify({type:"SYNC_COMPLETE",results:c.results,rateLimitWarning:c.rateLimitWarning,syncId:n}),"*")}).catch(c=>{a?.contentWindow?.postMessage(JSON.stringify({type:"SYNC_ERROR",error:c.message,syncId:n}),"*")})}}catch{}}),chrome.runtime.onMessage.addListener(e=>{a&&(e.type==="SYNC_PROGRESS"&&a.contentWindow?.postMessage(JSON.stringify({type:"SYNC_PROGRESS",result:e.payload?.result,syncId:e.syncId}),"*"),e.type==="SYNC_DETAIL_PROGRESS"&&a.contentWindow?.postMessage(JSON.stringify({type:"SYNC_DETAIL_PROGRESS",progress:e.payload,syncId:e.syncId}),"*"))}),chrome.runtime.onMessage.addListener((e,t,n)=>{if(e.type==="EXTRACT_ARTICLE"&&S())return b().then(c=>{n({article:c})}).catch(()=>{n({article:null})}),!0;if(e.type==="EXPAND_SYNC_PANEL")return w(),n({success:!0}),!0});async function b(){try{x.debug("Extracting article...");const e=["#js_title_place","#title",'input[name="title"]',".weui-desktop-form__input",".title_input input",".js_title",'[data-id="title"]',".appmsg_title input",".appmsg-edit-title input"];let t="";for(const s of e){const o=document.querySelector(s),r=o?.value?.trim()||o?.textContent?.trim();if(r){t=r;break}}let n="";const c=["#ueditor_0",'iframe[id^="ueditor"]',".edui-editor iframe","iframe.edui-body-container"];for(const s of c)try{const o=document.querySelector(s);if(o?.contentDocument?.body){const r=o.contentDocument.body,m=r.innerHTML;if(m&&m.trim()&&m.trim()!=="<p><br></p>"&&m.length>10){const k=C(r);n=r.innerHTML,L(k);break}}}catch{}if(!n){const s=[".edui-body-container",".rich_media_content","#js_content",".appmsg-edit-content"];for(const o of s){const r=document.querySelector(o);if(r?.innerHTML&&r.innerHTML.trim().length>10){const m=C(r);n=r.innerHTML,L(m);break}}}const d=new URLSearchParams(window.location.search).get("appmsgid");if(d&&(!n||!t)){const s=await v(d);if(s)return s}if(!t||!n)return null;const g=[".appmsg_thumb img",".js_cover img",".cover-img img",".appmsg_thumb_wrap img"];let u="";for(const s of g){const o=document.querySelector(s);if(o?.src&&!o.src.includes("data:")){u=o.src;break}}const l=['[name="digest"]',"#digest","textarea.digest",".appmsg_desc textarea"];let p="";for(const s of l){const o=document.querySelector(s);if(o?.value){p=o.value;break}}const f=E(n),y=_(f);return{title:t,html:f,content:f,markdown:y,summary:p,cover:u,source:{url:window.location.href,platform:"weixin-editor"}}}catch(e){return x.error("Extract failed:",e),null}}async function v(e){try{const t=window.location.search.match(/token=(\d+)/);if(!t)return null;const n=t[1],d=await(await fetch(`https://mp.weixin.qq.com/cgi-bin/appmsg?action=get_temp_url&appmsgid=${e}&itemidx=1&token=${n}&lang=zh_CN&f=json&ajax=1`,{credentials:"include"})).json();if(!d.temp_url)return null;const u=await(await fetch(d.temp_url)).text(),p=new DOMParser().parseFromString(u,"text/html"),f=p.querySelector("#activity-name")?.textContent?.trim(),y=p.querySelector("#js_content"),s=p.querySelector('meta[property="og:image"]')?.getAttribute("content"),o=p.querySelector('meta[property="og:description"]')?.getAttribute("content");if(!f||!y)return null;const r=E(y.innerHTML),m=_(r);return{title:f,html:r,content:r,markdown:m,summary:o,cover:s,source:{url:d.temp_url,platform:"weixin"}}}catch(t){return x.error("API fetch failed:",t),null}}function R(){if(!S())return;const e=()=>setTimeout(T,1500);document.readyState==="loading"?document.addEventListener("DOMContentLoaded",e):e()}R()})();
