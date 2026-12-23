import { necklace, streetArt } from "./lib/art.mjs";
import { guideView, townExamples } from "./lib/views.mjs";

let ctx, trigger;
const panel = document.getElementById("guide");
const root = document.documentElement;
const sizes = [100,125,150,200];

function narrow() {
  const area=ctx.app.querySelector(".schedule");
  const date=area.querySelector("select[data-date]");
  const day=area.querySelector("[data-day-link]");
  day.hidden=!date.value;
  day.href="#/day/"+date.value;
  area.classList.toggle("one-day",!!date.value);
  const name=area.querySelector("[data-find]").value;
  const q=name.trim().toLowerCase();
  let count=0;
  for(const group of area.querySelectorAll(".day-group")) {
    let any=false;
    for(const ticket of group.querySelectorAll(".pass")){
      ticket.hidden=!!(date.value && date.value!==group.dataset.date) || !ticket.querySelector(".name").textContent.toLowerCase().includes(q);
      if(!ticket.hidden) {count++;any=true;}
    }
    group.hidden=!any;
  }
  const total=area.querySelector("[data-count]");
  total.textContent=count+" "+(total.dataset.count || "parade")+(count===1?"":"s");
  area.querySelector(".matching").textContent=!q?"":count?count+" found":date.value?"No matches on this date. Try All dates.":"No matches. Try a shorter name.";
  const clear=area.querySelector("[data-action=clear-name]");
  clear.hidden=!q;
  clear.textContent="Clear search for “"+name.trim()+"”";
  history.replaceState({...history.state,guideDate:date.value,guideName:name},"");
}

function dateStep(by){
  const date=ctx.app.querySelector("select[data-date]");
  date.selectedIndex=(date.selectedIndex+by+date.length)%date.length;
  narrow();
}

function close() {
  if (!trigger) return;
  panel.hidden = true;
  for (const node of document.querySelectorAll("[data-guide-inert]")) {
    node.inert = false;
    node.removeAttribute("data-guide-inert");
  }
  trigger.setAttribute("aria-expanded", "false");
  trigger.focus({preventScroll:true});
  trigger = null;
}

function toggle(el) {
  const again = trigger === el;
  close();
  if (again) return;
  trigger = el;
  trigger.setAttribute("aria-expanded","true");
  for (const node of document.querySelectorAll("body > :is(main,.tabs,#notices,.region-bar):not([inert])")) {
    node.inert = true;
    node.dataset.guideInert = "";
  }
  const { state, read } = ctx;
  const prefix = state.config.storagePrefix;
  const links = ctx.featureLinks?.() ?? {};
  panel.innerHTML = guideView({ regionName: state.regions.find(r=>r.id===state.region)?.name,
    links:{...links,saved: state.on("offline-ui") ? "#/saved" : null},
    size:Number(root.dataset.size)||100,sizes:el.id==="type",
    hasSign:!!read(prefix+"sign"),hasCar:!!read(prefix+"parked") });
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.querySelector("button").focus({preventScroll:true});
}

export function mount(context) {
  ctx = context;
  const key=ctx.state.config.storagePrefix+"bring";
  // Keep decorative graphics out of generated social previews and public codes.
  new MutationObserver(()=>{
    if (ctx.app.querySelector(".schedule")) restore();
    else if (history.state?.search) {
      const field=ctx.app.querySelector("[data-find]");
      if(field) {
        field.value=history.state.search;
        field.dispatchEvent(new Event("input",{bubbles:true}));
      }
    }
    const band=ctx.app.querySelector(".band:not(.hero)");
    if (band && band.nextElementSibling?.matches(".beads:empty")) {
      band.insertAdjacentHTML("afterbegin",streetArt.replace("<svg ", '<svg class="street-art" '));
      band.nextElementSibling.innerHTML=necklace();
    }
    const checks=ctx.app.querySelectorAll("[data-bring]");
    if(checks.length){
      const checked=ctx.read(key);
      checks.forEach((el,i)=>el.checked=checked?.[i]===true);
    }
  }).observe(ctx.app,{childList:true});
  ctx.app.addEventListener("change",e=>{
    // If the second choice is already selected, swap the pair.
    if(e.target.matches(".pair-form select")){
      const other=[...e.target.form.querySelectorAll("select")].find(el=>el!==e.target);
      if(other.value===e.target.value) other.value=[...e.target.options].find(o=>o.defaultSelected).value;
    }
    if(e.target.matches("[data-bring]")&&!ctx.save(key,[...ctx.app.querySelectorAll("[data-bring]")].map(el=>el.checked))) ctx.say("Checklist changed for this visit only.");
  });
  const season=ctx.state.regions[0]?.first?.slice(0,4);
  if (season) document.getElementById("edition").textContent=season+" ";
  // Keep the disclosure containing the last link open when the visitor comes back.
  ctx.app.addEventListener("click",e=>{
    const link=e.target.closest("a");
    if(link && ctx.app.querySelector(".schedule")) {
      const open=link.closest("details");
      history.replaceState({...history.state,disclosure:open ? [...ctx.app.querySelectorAll("details")].indexOf(open) : -1},"");
    }
  });
  document.addEventListener("change",e=>{if(e.target.matches("select[data-date]")) narrow();});
  window.addEventListener("hashchange",close);
  // The first render focuses a heading for readers. Show its ring after keyboard input.
  document.addEventListener("keydown",()=>document.documentElement.classList.add("keys"),{once:true});
  document.addEventListener("keydown",e=>{ if (e.key==="Escape" && trigger) { e.preventDefault(); close(); } });
  panel.addEventListener("click",e=>{ if(e.target.closest("a")) close(); });
  document.addEventListener("input",e=>{
    if(!e.target.matches("[data-find]")) return;
    if(e.target.closest(".schedule")) return narrow();
    history.replaceState({...history.state,search:e.target.value},"");
    const normalize = s=>s.normalize("NFD").replace(/[\u0300-\u036f.'’]/g,"").toLowerCase();
    const q=normalize(e.target.value.trim());
    const matches = name => normalize(name).includes(q);
    const scope=e.target.closest("section");
    let count=0;
    for(const a of scope.querySelectorAll("[data-match]")){
      const towns = a.querySelector("[data-towns]");
      if (towns) {
        towns.textContent = townExamples(towns.dataset.towns, matches);
        a.hidden = !towns.textContent && !matches(a.dataset.match);
      } else a.hidden = !matches(a.textContent+" "+a.dataset.match);
      if(!a.hidden) count++;
    }
    scope.querySelector(".matching").textContent = !q ? "" : count ? count+" found" : "No matches. Try a shorter name.";
  });
}

export function click(el) {
  const a=el?.dataset.action;
  if(a==="prev-date"||a==="next-date") dateStep(a==="next-date"?1:-1);
  else if(a==="clear-name") {
    ctx.app.querySelector("[data-find]").value="";
    narrow();
    ctx.app.querySelector(".filter-box summary").focus();
  }
  else if(a==="guide") toggle(el);
  else if(a==="guide-close") close();
  else if(a==="text-size" && sizes.includes(Number(el.dataset.size))) {
    root.dataset.size=el.dataset.size;
    if(ctx.save(ctx.state.config.storagePrefix+"size",Number(el.dataset.size))===false) ctx.say("Text size changed for this visit only.");
    close();
  } else return false;
  return true;
}

export function restore() {
  const area=ctx.app.querySelector(".schedule");
  if(!area) return;
  const date=area.querySelector("select[data-date]");
  const {guideDate,guideName,disclosure}=history.state??{};
  const open=area.querySelectorAll("details")[disclosure];
  if(open) open.open=true;
  if(!guideDate&&!guideName&&!date.value) return;
  if([...date.options].some(o=>o.value===guideDate)) date.value=guideDate;
  area.querySelector("[data-find]").value=guideName||"";
  narrow();
}
