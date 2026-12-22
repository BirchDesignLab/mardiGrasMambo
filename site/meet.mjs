import { readSign, draftSign } from "./lib/sign.mjs";
import { symbols } from "./lib/art.mjs";
import { meetView, signFace } from "./lib/views.mjs";

let ctx, key, saved, draft, previous, reverse;
const dialog = document.createElement("dialog");
dialog.className="beacon";
dialog.setAttribute("aria-label","Meeting sign");

export function mount(context) {
  ctx=context;
  key=ctx.state.config.storagePrefix+"sign";
  saved=readSign(ctx.read(key));
  document.body.append(dialog);
  window.addEventListener("hashchange",()=>dialog.close());
  ctx.app.addEventListener("input",e=>{
    if(!e.target.closest(".editor")) return;
    const input=e.target;
    if(input.name==="number") input.value=input.value.replace(/\D/g,"");
    draft[input.name]=input.value;
    input.setCustomValidity("");
    update();
  });
}
export function getSign(){return saved;}

export function view({corner}) {
  draft=draftSign(saved,corner);
  return editor();
}
function editor(){return meetView({sign:draft,saved,undo:!!previous});}

function update() {
  const area=ctx.app.querySelector(".editor");
  area.querySelector("[data-look]").textContent=symbols[draft.symbol]+" "+draft.number;
  area.querySelector(".beacon").innerHTML=signFace(draft);
  const same=JSON.stringify(draft)===JSON.stringify(saved);
  const save=area.querySelector('[data-action="sign-save"]');
  save.textContent=same?"Sign saved":saved?"Replace saved sign":"Save meeting sign";
  save.disabled=same;
  const restore=area.querySelector('[data-action="sign-restore"]');
  if(restore) restore.hidden=same;
}

export function click(el) {
  const a=el?.dataset.action;
  if(!a?.startsWith("sign-")) return false;
  if(a==="sign-close") {dialog.close();return true;}
  if(a==="sign-pick"){
    draft.symbol=Number(el.dataset.symbol);
    for(const b of el.parentNode.children) b.setAttribute("aria-pressed",String(b===el));
    update();return true;
  }
  if(a==="sign-save" || a==="sign-show"){
    const input=ctx.app.querySelector(".editor input");
    if(!readSign(draft)){
      input.setCustomValidity("Enter one or two digits.");
      input.reportValidity();return true;
    }
  }
  if(a==="sign-show" || a==="sign-flip"){
    reverse=a==="sign-flip" && !reverse;
    dialog.innerHTML=signFace(draft,true,reverse);
    if(!dialog.open) dialog.showModal();
    else dialog.querySelector("button").focus();
    return true;
  }
  if(a==="sign-detach") draft={...draft,corner:null,side:""};
  else if(a==="sign-restore") draft=draftSign(saved);
  else {
    const next=a==="sign-clear" ? null : a==="sign-undo" ? previous : readSign(draft);
    if(!ctx.save(key,next)) {
      ctx.say("Could not change the saved sign. Check storage on this phone.");
      return true;
    }
    previous=next?null:saved;
    saved=next;
    draft=draftSign(saved);
    ctx.say(next?"Meeting sign saved.":"Sign cleared. You can undo this.");
  }
  ctx.app.innerHTML=editor();
  update();
  ctx.app.querySelector(previous?'[data-action="sign-undo"]':'[data-action="sign-show"]').focus();
  return true;
}
