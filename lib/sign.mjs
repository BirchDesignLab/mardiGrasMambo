// Meeting signs are private. Never consult a live fix or move a saved car.
const text = (s,n) => typeof s === "string" && s.length <= n;
export function readSign(o) {
  if (o?.v !== 1 || !Number.isInteger(o.symbol) || o.symbol < 0 || o.symbol > 3 ||
      !text(o.number,2) || !/^\d{1,2}$/.test(o.number) || !text(o.landmark,28) || !text(o.side,24)) return null;
  const c = o.corner;
  if (c !== null && (!c || !text(c.parade,100) || !/^[a-z0-9-]+$/.test(c.parade) ||
      !Number.isSafeInteger(c.n) || c.n < 1 || !text(c.season,4) || !/^\d{4}$/.test(c.season) ||
      ![c.street,c.to,c.place].every(s=>text(s,140) && s.trim()))) return null;
  const {symbol,number,landmark,side,corner}=o;
  return {v:1,symbol,number,landmark,side,corner};
}

export function draftSign(saved, corner) {
  const base = readSign(saved) || {v:1,symbol:0,number:"27",landmark:"",side:"",corner:null};
  if (!corner) return base;
  const old = base.corner;
  const same = old && ["parade","n","season","street","to"].every(k=>old[k]===corner[k]);
  return {...base,corner,side:same?base.side:"",landmark:old&&!same?"":base.landmark};
}
