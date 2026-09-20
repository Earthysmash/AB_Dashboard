"use strict";
// Shared visual shell. Navigation controls never publish robot commands.
(function(){
  const mobile=matchMedia("(max-width: 760px)");
  const navPage=document.body.dataset.page==="navigation";
  const icons={panel:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',robot:'<rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 3v4M8 12v2m8-2v2M9 17h6"/>',compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',topics:'<path d="M6 4v12a3 3 0 0 0 3 3h9M6 8h12"/><circle cx="6" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="18" cy="19" r="2"/>',settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',guide:'<path d="M12 6v15M12 6C8 3 5 3 3 4v15c3-1 6 0 9 2 3-2 6-3 9-2V4c-2-1-5-1-9 2Z"/>',play:'<path d="m8 5 11 7-11 7z"/>'};
  const icon=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';
  const sidebar=document.createElement("aside");sidebar.id="appSidebar";sidebar.className="app-sidebar";sidebar.setAttribute("aria-label","Workspace navigation");
  sidebar.innerHTML=`<div class="side-top"><button class="side-icon" id="sidebarClose" aria-label="Hide sidebar" title="Hide sidebar">${icon("panel")}</button></div>
    <nav aria-label="Pages">
    <a class="side-link" data-side-page="live" href="x2_command_center.html#live" aria-label="Dashboard" title="Dashboard">${icon("robot")}</a>
    <a class="side-link" data-side-page="navigation" href="navigation.html" aria-label="Navigation" title="Navigation">${icon("compass")}</a>
    <div class="side-divider"></div>
    <button class="side-link" data-side-action="topicsBtn" aria-label="ROS 2 topics" title="ROS 2 topics">${icon("topics")}</button>
    <button class="side-link" data-side-action="setBtn" aria-label="Connections" title="Connections">${icon("settings")}</button>
    <a class="side-link" data-side-page="demo" href="x2_command_center.html#demo" aria-label="Demo studio" title="Demo studio">${icon("play")}</a>
    <a class="side-link" data-side-page="guide" href="x2_command_center.html#guide" aria-label="Setup guide" title="Setup guide">${icon("guide")}</a></nav>`;
  const shade=document.createElement("button");shade.className="sidebar-shade";shade.tabIndex=-1;shade.setAttribute("aria-label","Close navigation sidebar");
  document.body.prepend(sidebar,shade);
  const toggle=document.createElement("button");toggle.className="hbtn sidebar-toggle";toggle.id="sidebarToggle";toggle.innerHTML=icon("panel");toggle.setAttribute("aria-controls",sidebar.id);
  document.querySelector("header .hd").prepend(toggle);
  let open=false,saved=true;
  try{saved=localStorage.getItem("agibot.sidebar")!=="closed";}catch{}
  function setOpen(value,persist=false,focus=false){
    open=value;document.body.classList.toggle("sidebar-open",open);
    sidebar.inert=!open;sidebar.setAttribute("aria-hidden",String(!open));
    toggle.setAttribute("aria-expanded",String(open));toggle.setAttribute("aria-label",open?"Hide sidebar":"Show sidebar");toggle.title=open?"Hide sidebar":"Show sidebar";
    if(persist&&!mobile.matches){saved=open;try{localStorage.setItem("agibot.sidebar",open?"open":"closed");}catch{}}
    if(focus){if(open&&mobile.matches)sidebar.querySelector("#sidebarClose").focus();else if(!open)toggle.focus();}
    if(typeof measureHeader==="function")requestAnimationFrame(measureHeader);
  }
  toggle.onclick=()=>setOpen(!open,true,true);
  sidebar.querySelector("#sidebarClose").onclick=shade.onclick=()=>setOpen(false,true,true);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&open&&!document.querySelector(".modal.on")){setOpen(false,true,true);}
    if(e.key==="Tab"&&open&&mobile.matches){
      const items=[...sidebar.querySelectorAll("a,button")];const first=items[0],last=items[items.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }
  });
  sidebar.querySelectorAll("[data-side-action]").forEach(button=>button.onclick=()=>{
    if(mobile.matches)setOpen(false,false);
    const target=document.getElementById(button.dataset.sideAction);target?.click();
    document.querySelector(".modal.on input, .modal.on button")?.focus();
  });
  sidebar.querySelectorAll("[data-side-page]").forEach(link=>link.addEventListener("click",e=>{
    if(!navPage&&link.dataset.sidePage!=="navigation"){
      e.preventDefault();Tabs.go(link.dataset.sidePage);sync();if(mobile.matches)setOpen(false,false,true);
    }
  }));
  function sync(){
    const current=navPage?"navigation":(["demo","guide"].includes(location.hash.slice(1))?location.hash.slice(1):"live");
    sidebar.querySelectorAll("[data-side-page]").forEach(link=>{const active=link.dataset.sidePage===current;link.classList.toggle("active",active);if(active)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");});
  }
  window.addEventListener("hashchange",sync);
  document.querySelectorAll(".tab").forEach(tab=>tab.addEventListener("click",()=>queueMicrotask(sync)));
  // Tabs use replaceState, so track their visible pane for keyboard shortcuts too.
  const panes=document.querySelectorAll(".pane");if(panes.length){const observer=new MutationObserver(sync);panes.forEach(p=>observer.observe(p,{attributes:true,attributeFilter:["class"]}));}
  mobile.addEventListener("change",()=>setOpen(mobile.matches?false:saved));
  document.body.classList.add("has-sidebar");setOpen(mobile.matches?false:saved);sync();
  document.querySelectorAll(".card").forEach((card,i)=>card.style.setProperty("--enter-delay",Math.min(i,6)*45+"ms"));
  requestAnimationFrame(()=>document.body.classList.add("shell-ready"));
})();
