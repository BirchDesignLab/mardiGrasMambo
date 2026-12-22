// Shared brass instruments, balcony and enamel signs. All graphics are decorative.
const crown=`<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#59208c" d="M24 0L47 24 24 48 1 24Z"/><path d="M10 17L19 22 24 10 29 22 38 17 34 30H14Z" fill="#ffcd37"/><path d="M15 33H33L24 41Z" fill="#61ebac"/><circle cx="24" cy="24" r="3" fill="#59208c"/></svg>`;
const gem=(x,y,s,c)=>`<path fill="${c}" transform="translate(${x} ${y}) scale(${s})" d="M0-10Q1-1 7 0Q1 1 0 10Q-1 1-7 0Q-1-1 0-10"/>`;
const emblem=i=>`<svg class="seal" viewBox="0 0 48 48" aria-hidden="true"><path fill="${['#59208c','#006448','#ffcd37'][i]}" stroke="#1d0b32" stroke-width="2" d="M2 2h44v44H2z"/><path fill="none" stroke="${i===2?'#31123d':'#fff5cb'}" d="M5 5h38v38H5Z" opacity=".48"/>${i===0?'<path fill="#ffd34a" d="M24 6q-9 10-3 16l2 6h-2C16 10 5 17 9 25q2 3 6 3-4-8 4 0h-2v3h5l-4 4 6 6 6-6-4-4h5v-3h-2q8-8 4 0 4 0 6-3c4-8-7-15-12 3h-2l2-6q6-6-3-16Z"/>':i===1?Array.from({length:6},(_,j)=>`<path fill="#fff5cb" stroke="#006448" stroke-width="1" transform="rotate(${j*60} 24 24)" d="M24 25Q12 15 24 7Q36 15 24 25Z"/>`).join('')+'<circle cx="24" cy="24" r="5" fill="#ffbe2c" stroke="#0d4938"/>':'<path fill="#45126d" d="M9 6l15 13L39 6h4v6L29 24l14 12v6h-4L24 29 9 42H5v-6l14-12L5 12V6Z"/>'+gem(24,24,1,'#fff5cb')}</svg>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const ink='#1d0b32',gold='#ffbe2c',white='#fff5cb',mint='#64f4b2',violet='#8348cc';
const glitter=(x,y,k,c=white)=>`<g transform="translate(${x} ${y})"><g class="shine">${gem(0,0,k,c)}</g></g>`;
function notes(x,y,size,angle,c=white,single=false){
 return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${size})" fill="${c}"><g class="twinkle">
 <path d="M0 0v-29l${single?'10 9 3 10q-6-8-9-8V0Z':'25-5v27h-4v-18L4-21V0Z'}"/>
 <ellipse rx="7.8" ry="5.3" cx="-3.7" cy=".5" transform="rotate(-24 -4 0)"/>
 ${single?'':'<ellipse rx="7.8" ry="5.3" cx="17" cy="-6" transform="rotate(-24 17 -6)"/>'}</g></g>`
}
function pearls(x,y,rr,n,from,to,c,m=1,sz=4){
 const at=i=>[x+rr*Math.cos((from+(to-from)*i/(n-1))*Math.PI/180),y+rr*m*Math.sin((from+(to-from)*i/(n-1))*Math.PI/180)];
 return `<g stroke="${ink}" stroke-width="1.45"><polyline points="${Array.from({length:n},(_,i)=>at(i).map(z=>z.toFixed(2)).join(',')).join(' ')}" stroke-width="2.4" fill="none"/>${repeat(n,i=>`<g transform="translate(${at(i).map(z=>z.toFixed(2)).join(' ')})"><circle r="${sz}" fill="${Array.isArray(c)?c[i%c.length]:c}"/><circle cx="-1" cy="-1.45" r="${sz*.34}" fill="#fffcec" stroke="none"/></g>`)}</g>`
}
function burst(x,y,col='#7026a4',tone='#45126d',n=18){
 return `<path fill="${tone}" d="M-400-500H820V800H-400Z"/><g transform="translate(${x} ${y})" fill="${col}">${repeat(n,i=>`<path transform="rotate(${i*360/n})" d="M0 0L-43-545L${545*Math.tan(Math.PI/(1.85*n))}-545Z"/>`)}</g>`
}
const trumpet=`<g stroke="${ink}" stroke-width="3.5" fill="#ed8625" stroke-linejoin="round">
 <path fill="#006448" d="M19 11h112l18 7h-17q31 0 31 24t-29 26H70Q45 67 44 46v-9h11v7q1 12 14 12h65q17-1 16-15t-18-15H45L19 20Z" transform="translate(4,2)"/>
 <path d="M23 0h114q30-1 30 25t-30 26H70q-22 0-22-20V8h13v21q0 9 10 9h63q20 0 20-12 0-13-19-13H23Z"/>
 <path d="M25 1h111q27 0 28 24t-26 23H64" fill="none" stroke="#ffcd37" stroke-width="5"/>
 <path d="M162 21q6 21-18 24H95" fill="none" stroke="#fff5cb" stroke-width="2.3"/>
 <path d="M47 22H29q-9 0-9-10V6q0-10 9-10h16v9H31v7h16Z" fill="#eda43e"/>
 <path d="M8-4h31v12H8z" fill="#ffd34a"/><path d="M10-2h30" stroke="#fff5cb" stroke-width="3"/>
 <path d="M0-10h7l8 6v12L7 14H0Z" fill="#ffbe2c"/><path d="M0-10h5v24H0Z" fill="#fff5cb" stroke-width="2"/>
 <path d="M30-5h82Q177-5 213-70L214 69Q184 12 118 12H30Z" fill="#ffbe2c"/>
 <path d="M32-4h83Q178-4 212-68L211-46Q171-2 114 1H32Z" fill="#fff0a4" stroke="none"/>
 <path d="M30 5h91q55-1 91-24v78Q184 7 119 10H30Z" fill="#ed8625" stroke="none"/>
 <path d="M121 9q50-1 85 23l4 21q-32-41-89-44" fill="#ad3647" stroke="none"/>
 <path d="M147-5Q185-17 209-53M147 8Q182 10 208 25" stroke="#ffd34a" stroke-width="3.8" fill="none"/>
 <path d="M138-7q5 10 0 20M143-8q5 10 0 22M175-24q8 22 1 50" fill="none" stroke-width="2"/>
 <path d="M111 10h16v28h-10V16h-6Z" fill="#ffcd37" stroke-width="2.6"/>
 <path d="M126 11v25" stroke="#ffef93" stroke-width="2"/>
 <path d="M130 38h9v14h-9Zm13 0 8-3 5 12-9 4Z" stroke-width="2" fill="#ffd34a"/>
 <path d="M74 20h62q7 0 7 5t-7 5H74Z" fill="#ed8625" stroke-width="2.8"/><path d="M82 23h54" stroke="#ffdd5a" stroke-width="3"/>
 ${repeat(3,i=>`<g transform="translate(${54+22*i} 0)">
 <path d="M-3-10v-${11+(i%2)*5}H3V-10Z" fill="#fff5cb" stroke-width="2.8"/>
 <path d="M-9-${27+(i%2)*5}H9v7H-9Z" fill="#61ebac" stroke-width="2.8"/><path d="M-6-${25+(i%2)*5}h10" stroke="#fffcec" stroke-width="1.6"/>
 <path d="M-7-8H7V52H-7Z" fill="#ffbe2c"/><path d="M2-7h4v59H2Z" fill="#e45a31" stroke="none"/>
 <path d="M-3-6v56" stroke="#fff0a4" stroke-width="4"/><path d="M-9-10H9v8H-9Zm0 56H9v8H-9Z" fill="#ffd34a" stroke-width="2.9"/>
 <path d="M-7 4H7M-7 41H7M-6-6H7M-6 50H6" stroke-width="1.65"/>
 </g>`)}
 <path d="M104 1h22M36 1h9" fill="none" stroke="#fff5b8" stroke-width="3"/>
 <ellipse cx="212" cy="-1" rx="34" ry="74" fill="#ffba0f" stroke-width="4"/>
 <path d="M214-71C178-78 166 39 207 70C172 15 188-62 214-71" fill="#fff5cb" stroke="none"/>
 <ellipse cx="215" cy="-1" rx="25" ry="65" fill="#ed7022" stroke-width="3.2"/>
 <path d="M220-64C197-79 170 45 221 62Q239 51 238 2T220-64" fill="#c4353c" stroke="none"/>
 <path d="M221-55C196-7 201 16 220 52Q232 40 232-2T221-55" stroke="none" fill="#632051"/>
 <path d="M225-42Q202 3 224 38Q240 0 225-42Z" fill="#31123d" stroke="none"/>
 <path d="M216-61Q234-50 237-17M233 30Q231 49 218 60" stroke="#ffbe2c" stroke-width="3" fill="none"/>
 <path d="M246-24L260-33M249-9L277-13M250 7L272 12M245 23L258 32" stroke="#ffef93" stroke-width="3.6"/>
 <g stroke="none">${glitter(185,-42,1.4)}${glitter(109,2,.83)}${glitter(61,33,.61)}</g>
 </g>`;
const sax=`<g stroke="#140e2c" stroke-linejoin="round" stroke-width="3.3">
 <path d="M4 12Q35-4 48 21T57 78l2 16-17 5Q51 65 44 37T5 23Z" fill="#eda43e"/>
 <path d="M13 13q27-9 34 15l6 17" fill="none" stroke="#fff0a4" stroke-width="3"/>
 <path fill="#140e2c" d="M-15 31q-2-9 20-22l10-2 5 15-13 3Z"/><path d="M-8 25q12-11 21-12" fill="none" stroke="#67debe" stroke-width="2.3"/>
 <path d="M14 7l6 16 7-3-5-14Z" fill="#ffdd5a" stroke-width="2.4"/>
 <path d="M41 46h20L52 173Q50 201 77 202q22 2 22-23 0-42-4-60l39 5 5 52q5 62-59 64-60 1-58-64Z" fill="#ffbe2c"/>
 <path d="M47 48h6L38 173q-3 43 33 55-47-4-42-56Z" stroke="none" fill="#fff5b8"/>
 <path d="M54 61l-9 114q-4 39 33 39 33 0 32-38l-4-47 28 1 4 49q-2 58-59 58 46-6 46-54l-7-1q-4 47-50 41-35-6-31-53Z" stroke="none" fill="#e45a31"/>
 <path d="M100 173q1 30-22 30t-25-27l6-61-11 60q-3 35 28 36 31-3 30-39Z" stroke="none" fill="#ad3647"/>
 <path d="M40 45h23v10H40ZM36 78h23v7H36ZM29 126h27v7H29ZM19 169h36v10H19Z" fill="#ffdd70" stroke-width="2.5"/>
 <path d="M27 74L12 169m20-84-11 80m34-81-7 70" stroke="#382047" stroke-width="4" fill="none"/>
 <path d="M27 74L12 169m20-84-11 80" stroke="#ffdd70" stroke-width="1.55" fill="none"/>
 ${repeat(7,i=>`<g transform="translate(${40-i*2.16} ${60+i*16.2})"><path d="M3-4h12l4 6 6-1v5H3Z" fill="#f4a720" stroke-width="2"/><ellipse rx="${6+i/3}" ry="${6+i/3}" fill="#ffcd37" stroke-width="2.8"/><circle r="${2.8+i/4}" fill="${i%3===1?'#76efae':'#fff5cb'}" stroke-width="1.25"/></g>`)}
 <path d="M57 149q15-7 19 5l22 11-2 8-28-10q-7-9-12-4Z" fill="#ffbe2c" stroke-width="2.4"/>
 <path d="M94 183q5-45-11-69Q76 100 68 87l75-26q-19 36-2 112-24 17-47 10Z" fill="#ffcd37"/>
 <path d="M96 175Q97 123 72 89l19-8q22 52 14 94Z" fill="#ffd34a" stroke="none"/>
 <path d="M74 91q30 33 29 80l6-7Q114 111 86 87Z" fill="#fff0a4" stroke="none"/>
 <path d="M119 169q-1-60 19-98-6 40 1 102l-18 7Z" fill="#e45a31" stroke="none"/>
 <path d="M89 119q19 2 43-14m-38 25q25 1 39-11M96 169q19 3 43-11" fill="none" stroke-width="2"/>
 <path d="m116 128 6 9 6-6-4 16-8 2-9-12 8 3Z" fill="#006448" stroke-width="1.8"/>
 <ellipse cx="104" cy="77" rx="50" ry="24" transform="rotate(-21 104 77)" fill="#ffcd37"/>
 <ellipse cx="105" cy="76" rx="43" ry="18" transform="rotate(-21 104 77)" fill="#ed7433" stroke-width="2.3"/>
 <path d="M70 94Q79 79 104 71T143 65Q148 78 121 89T70 94" fill="#9b2840" stroke="none"/>
 <path d="M85 95Q107 74 139 76 124 92 85 95" fill="#31123d" stroke="none"/>
 <path d="M63 87Q84 59 135 54M30 199q7 22 31 26" stroke="#fff5b8" stroke-width="3" fill="none"/>
 ${repeat(3,i=>`<g transform="translate(${54+i*17} ${211+(i===1?5:2)})"><circle r="7.4" stroke-width="2.6" fill="#ffcd37"/><circle r="3.2" fill="#fff5cb" stroke="none"/></g>`)}
 <g stroke="none">${glitter(134,58,1.5)}${glitter(48,41,.65)}${glitter(45,205,.92)}</g>
 </g>`;
function letters(x,y,str,w,h,c,dy=5){
 const type=(dx,dy,f,outline='',thick=0)=>`<text x="${x+dx}" y="${y+dy}" fill="${f}" stroke="${outline||f}" stroke-width="${thick}" paint-order="stroke" textLength="${w}" lengthAdjust="spacingAndGlyphs" style="font:900 ${h}px 'Hepta Slab',Georgia;letter-spacing:-.045em">${str}</text>`;
 return type(dy+1,dy+4,ink,ink,4)+type(3,dy,'#008160',ink,3)+type(0,0,c,ink,1.7)
}
const lamp=`<g>
 <circle cy="53" r="59" fill="#ffba38" opacity=".12"/><circle cy="53" r="41" fill="#ffa642" opacity=".21"/>
 <g stroke="#140e2c" stroke-width="3" stroke-linejoin="round">
 <path fill="#008160" d="M-6 98H6v199H-6Z"/><path d="M2 100v155" stroke="#60cc9f" stroke-width="2"/>
 <path d="M-11 89H11v12l-5 6H-6l-5-6Z" fill="#0d4938"/>
 <path d="M-25 29H25L16 81H-16Z" fill="#ffba38"/>
 <path d="M-13 31H13L9 81H-9Z" fill="#fff5b8"/>
 <path fill="#006448" d="M-30 31L-21 18Q-8 14 0 5 8 14 21 18L30 31Z"/>
 <path fill="#31123d" d="M-29 32h58v-6h-58ZM-19 81H19L12 90H-12Z"/>
 <path fill="#ffd34a" d="M0-7Q-11 6 0 9 11 6 0-7Z"/>
 <path d="M-10 23H8m-24 62h25" stroke="#ffd34a" stroke-width="2"/>
 <path d="M0 106q8 13 19 12c15-2 8-18 0-12q-4 3 2 5M0 106q-8 13-19 12c-15-2-8-18 0-12q4 3-2 5" fill="none" stroke-width="4"/>
 </g>${glitter(-1,55,1.55,'white')}</g>`;
function porch(x,y,s=1){
 return `<g transform="translate(${x} ${y}) scale(${s} ${Math.abs(s)}) skewY(10)" fill="#1d0b32">
 <path d="M-9-6H86V3H-9Zm0 7H80V152H-9Z"/><path d="M-5 4H78V130H-5Z" fill="#382047"/>
 ${repeat(3,i=>`<g transform="translate(${i*25+3},16)"><path d="M0 38V7A9 9 0 0 1 18 7V38Z" fill="#ffba38"/><path d="M0 34V18H18V34Z" fill="#ed7433"/><path d="M9 0V38M0 13H18M0 24H18" stroke="#382047" stroke-width="3"/></g>`)}
 <path d="M-4 25H91V30H-4ZM-4 48H94V54H-4ZM-5 58H90V63H-5Z"/>
 ${repeat(8,i=>`<path d="M${i*11} 30v18m0-8q6-17 11 0q-5 15-11 0ZM${i*11} 62q1 10 5 11 6-1 6-11" stroke="#140e2c" stroke-width="2" fill="none"/>`)}
 <path d="M0 23H90M0 47H94" stroke="#bc6ad5" stroke-width="1.8"/>
 <path d="M85 53v79M-8 57h86M84 75q-36 7-37 31" stroke="#140e2c" fill="none" stroke-width="4"/></g>`
}
const festoon=(x,y,w,angle)=>`<g transform="translate(${x} ${y}) rotate(${angle})">
<path d="M0 0Q${w/2} 49 ${w} 0" fill="none" stroke="${ink}" stroke-width="3"/>
${repeat(7,i=>{const t=(i+.5)/7;return `<path d="M-9 0H9L-1 18Z" fill="${[mint,gold,'#eab9ff'][i%3]}" stroke="${ink}" stroke-width="1.9" transform="translate(${w*t} ${98*t*(1-t)}) rotate(${33-i*11})"/>`})}</g>`;
const staff=(x,y,angle)=>`<g transform="translate(${x} ${y}) rotate(${angle})" stroke="#d782fd" stroke-width="1.5" fill="none" opacity=".57">${repeat(5,i=>`<path transform="translate(0 ${i*7})" d="M-32 0C120 106 215-120 358-43S459 0 573-81"/>`)}</g>`;
const showpiece=()=>`<svg viewBox="0 0 480 257" class="illustration" aria-hidden="true">
${burst(244,146,'#7026a4','#45126d',21)}
${staff(-33,98,11)}
${festoon(-45,-26,133,9)}${festoon(399,-15,133,-6)}
<path d="M-10 211H18V191H65V180H89V218H121V189H156V209H201V234H244V196H311V216H329V159H371V198H391V175H420V146H493V261H-10Z" fill="#31123d"/>
${porch(-31,161,1)}${porch(496,149,-.98)}
${glitter(17,98,1.25,mint)}${glitter(145,18,.69)}${glitter(280,12,.48,gold)}${glitter(346,24,1,gold)}${glitter(474,128,1.18)}${glitter(431,32,.73)}
${notes(12,54,.76,9,white,true)}${notes(402,42,.74,16,mint)}${notes(190,26,.67,14,gold)}
<g transform="translate(109 10) scale(.774)">${lamp}</g>
<g transform="translate(377 137) scale(.58)">${lamp}</g>
${pearls(86,164,89,26,211,31,[mint,mint,gold,'#efcdfc'],.94,4.55)}
<path d="M29 158c-24 5-26-26-11-27s10 21-4 15L-4 139M440 211q13 27 29 9c10-13-7-20-9-11s7 27 21 35" fill="none" stroke="#64f4b2" stroke-width="4.3"/>
<g transform="translate(122 177) scale(-.68 .68) rotate(-59)">${trumpet}</g>
<g transform="translate(337 8) rotate(2 77 130) scale(.909)">${sax}</g>
${glitter(56,174,.89)}${glitter(58,212,.98,gold)}${glitter(451,113,.8)}${glitter(92,83,.5,gold)}
${notes(316,148,.87,15,mint,true)}${glitter(145,141,1.1,gold)}
<g transform="rotate(-4.6 239 130)">
${letters(139,86,'Mardi',204,66,white,6)}
${letters(151,155,'Gras',174,77,white,6)}
</g>
<g transform="translate(107 181) rotate(-4.6)">
 <path d="M-5-4H266V74H-5Z" fill="#140e2c"/><path d="M0 0H258V65H0Z" fill="#006448"/>
 <path d="M4 4H254V61H4Z" fill="#006448" stroke="#fff5cb" stroke-width="2.35"/>
 ${[14,244].map(a=>`<circle cx="${a}" cy="32" r="4" fill="#ffdd70" stroke="#13243e" stroke-width="1.75"/><path d="M${a-1.7} 33.5l3.4-3" stroke="#654727" stroke-width="1.2"/>`).join('')}
 <text x="26" y="51" style="font:900 47px 'Hepta Slab',serif;letter-spacing:-.04em" textLength="209" lengthAdjust="spacingAndGlyphs" fill="#140e2c">Mambo</text>
 <text x="24" y="48" style="font:900 47px 'Hepta Slab',serif;letter-spacing:-.04em" textLength="209" lengthAdjust="spacingAndGlyphs" fill="#ffdd5a">Mambo</text>
</g>
${pearls(435,160,76,17,124,4,[mint,mint,white,gold],1.05,4.22)}
${notes(86,222,.96,-9,mint)}${glitter(381,235,.72,gold)}${glitter(299,242,.75,white)}
</svg>`;

function necklace() {
 const n=49,step=466/(n-1);
 const swatches=[['#ffcd37','#bf5e1a'],['#76efae','#008160'],['#c38bfa','#7026a4'],['#fff5b8','#db8841']];
 const pattern=[0,1,1,1,0,2,2,2,0,3,0,3];
 const at=i=>[7+step*i, 6+7.8*Math.sin(Math.PI*i/(n-1))];
 const cord=repeat(n,i=>at(i).join(',')+' ');
 return `<div class="strand" aria-hidden="true"><svg viewBox="0 0 480 21" preserveAspectRatio="xMidYMid meet"><polyline points="${cord}" stroke="#ffef93" fill="none" stroke-width="1.8"/>${repeat(n,i=>{
  const [u,v]=at(i),p=pattern[Math.abs(i-(n-1)/2)%pattern.length],[t,b]=swatches[p],focus=i%12===0;
  return `<g transform="translate(${u.toFixed(2)} ${v.toFixed(2)}) scale(${focus?1.27:1})"><circle r="4.9" cy=".7" fill="#140e2c"/><circle r="4.35" fill="${b}"/><circle r="3.85" cy="-.5" fill="${t}"/><circle r="1.42" cx="-1.25" cy="-2" fill="#fffcec"/>${focus&&i!==n-1&&i!==0?gem(2,-2,.52,'#fffcec'):''}</g>`
 })}</svg></div>`
}
function brassStreet(){
 return `<svg class="illustration" viewBox="0 0 470 152" aria-hidden="true">
 ${burst(337,118,'#59208c','#45126d',17)}
 ${staff(0,75,3)}${porch(485,79,-.8)}
 ${festoon(336,-14,170,-6)}${glitter(321,28,1,mint)}
 <g transform="translate(348 12) scale(.63)">${lamp}</g>
 ${notes(450,43,.63,4,white,true)}${glitter(465,64,.67,mint)}
 <g transform="translate(285 147) rotate(-32) scale(.38)">${trumpet}</g>
 <g transform="translate(379 14) rotate(4 42 78) scale(.54)">${sax}</g>
 ${glitter(386,110,.93)}${glitter(398,42,.61,gold)}
 ${pearls(356,75,87,15,135,31,[mint,white,gold],.81,3.85)}
 </svg>`
}
const symbols=['Trumpet','Saxophone','Crown','Lamp'];
function charm(i){
 if(i===3)return `<svg class="sign-mini" aria-hidden="true" viewBox="-115 -16 230 146">
 <g transform="translate(-1,-3) scale(1.06)">${lamp}</g>
 ${glitter(-55,47,1.1,gold)}${glitter(46,89,1.12,mint)}
 </svg>`;
 const shape=i===0?`<g transform="translate(69 144) rotate(-23) scale(.96)">${trumpet}</g>`:i===1?`<g transform="translate(149 -9) rotate(21 54 100) scale(.89)">${sax}</g>`:`<g transform="translate(102 24) rotate(-6 91 73)" stroke="#140e2c" stroke-width="5" stroke-linejoin="round">
 <path d="M0 26 53 57 91 0l38 57 53-31-23 103H22Z" fill="#ffcd37"/>
 <path d="M19 50 57 71 91 18l33 53 40-21-19 53H34Z" fill="#763298"/>
 <path d="M91 38l23 35-23 23-23-23Z" fill="#61ebac"/>
 <path d="M20 108h142v32H20Z" fill="#ffba38"/>
 ${repeat(5,j=>`<circle cx="${37+j*27}" cy="124" r="7" fill="${j%2?'#fff5b8':'#06a572'}"/>`)}
 <circle cx="0" cy="26" r="10" fill="#fff5cb"/><circle cx="182" cy="26" r="10" fill="#fff5cb"/><circle cx="91" cy="0" r="11" fill="#fff5cb"/>
 </g>`;
 return `<svg class="sign-mini" aria-hidden="true" viewBox="34 -12 322 238">
 ${shape}</svg>`
}

export const streetArt = `<svg viewBox="0 0 124 110" preserveAspectRatio="xMaxYMid meet" aria-hidden="true">
 ${porch(138,45,-.48)}${notes(29,73,.66,-8,mint)}${glitter(20,31,.87,gold)}${glitter(98,25,.96)}${glitter(40,99,.67)}
 <g transform="translate(66 10) scale(.77)">${lamp}</g>
 ${pearls(100,75,45,11,151,24,[mint,gold,white],.53,3)}
</svg>`;
export {crown, emblem, charm, symbols, necklace, showpiece, brassStreet, porch, festoon, burst, glitter};
