const CalStudio = (() => {
const paths={
scale:"M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M7 8q5-4 10 0l-2 4H9zM12 12l2-4",
clock:"M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5l3 2M5 2 2 5m17-3 3 3",
lab:"M8 3h8m-6 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8",
gauge:"M4 18a10 10 0 1 1 16 0zM12 14l4-6M6 12h1m5-6v1m5 5h1",
xray:"M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M12 7v10m-4-7 4-2 4 2m-8 4 4-2 4 2",
history:'M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2',
box:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
activity:'M2 12h5l3-9 4 18 3-9h5',
trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
settings:'M10 2h4l.8 2.5 2.1 1.2 2.7-.4 2 3.5-1.8 2V13l1.8 2.2-2 3.5-2.7-.4-2.1 1.2L14 22h-4l-.8-2.5-2.1-1.2-2.7.4-2-3.5 1.8-2.2v-2.2l-1.8-2 2-3.5 2.7.4 2.1-1.2zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01',
panel:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16',
bell:'M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 20q2 3 4 0',
plus:'M5 12h14M12 5v14',download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
file:'M14 2H6Q4 2 4 4v16q0 2 2 2h12q2 0 2-2V8zM14 2v6h6M8 13h8m-8 4h5',
clip:'M9 5H6q-2 0-2 2v13q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-3M9 3h6v4H9zM9 14l2 2 4-5',
calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M9 15l2 2 4-4',
filter:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
more:'M5 12h.1m6.9 0h.1m6.9 0h.1',left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6',close:'M6 6l12 12M6 18 18 6',sort:'M6 10l6 6 6-6',eye:'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'}
function icon(k){return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="'+(k==='more'?3.3:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>'}
function graph(index,values){
 if(values.length<2||!values.some(Boolean))return "";
 const max=Math.max(...values,1),min=Math.min(...values)-.3
 let y=values.map(x=>44-(x-min)/(max-min)*38),w=144/(y.length-1),d='M0 '+y[0]
 for(let i=1;i<y.length;i++)d+=' C'+(i-.5)*w+' '+y[i-1]+' '+(i-.5)*w+' '+y[i]+' '+i*w+' '+y[i]
 return '<svg class="graph" viewBox="0 0 144 56" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="g'+index+'" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><g color="var(--tone)"><path d="'+d+' L144 56 H0Z" fill="url(#g'+index+')"/><path d="'+d+'" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" fill="none" vector-effect="non-scaling-stroke"/></g></svg>'
}
function art(t){
 const rect=(x,y,w,h,c,r=2)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>'
 const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>'
 const navy='#274461',gray='#bbcbd9',white='#fff',blue='#4487ce',mint='#32c7ad'
 const screen=rect(0,0,23,16,navy)+ '<path d="M2 8h4l2-5 3 10 2-6 2 1h6" stroke="#52efd1" fill="none" stroke-width="1.5"/>'
 const keys=Array.from({length:6},(_,i)=>rect(25+i%3*4,28+Math.floor(i/3)*4,3,2.5,'#8b9eb7',.6)).join('')
 if(t<0)return icon('activity');
 let a=[
 rect(18,5,19,47,gray,4)+rect(14,5,21,46,'#e3e9ef',4)+rect(15,9,19,15,blue)+rect(17,11,15,7,navy)+rect(19,13,9,2,'#8ffedf')+dot(31,21,1.4,'#fff')+rect(16,26,6,22,'#b3c7db')+rect(17,28,4,15,white)+keys+dot(29,42,4,blue)+dot(29,42,2,white),
 rect(15,9,24,17,navy,6)+rect(18,12,18,15,white,4)+rect(7,18,44,30,'#dcb635',5)+rect(6,17,42,29,'#ffdb54',5)+'<g transform="translate(10 21)">'+screen+'</g>'+dot(40,26,4,navy)+dot(40,36,3,'#eb6746')+rect(11,40,18,2,navy),
 '<path d="M35 37q17 20 15-6" fill="none" stroke="#455a72" stroke-width="2"/>'+rect(37,12,15,24,'#466488',4)+rect(38,14,12,7,navy)+rect(6,11,30,36,gray,5)+rect(6,10,28,34,white,5)+rect(9,14,22,17,'#aacbcf')+'<text x="14" y="23" fill="#254056" font-size="9">120</text><text x="20" y="29" font-size="6">80</text>'+dot(25,37,4,blue)+rect(10,35,8,3,gray),
 rect(18,34,19,11,gray)+rect(12,42,32,4,navy)+rect(5,10,46,28,gray,4)+rect(4,9,45,28,white,4)+'<g transform="translate(7 12) scale(1.45 1.32)">'+screen+'</g>'+dot(44,29,2,blue)+dot(44,15,1.4,mint)+dot(44,20,1.4,gray),
 rect(5,18,46,24,gray,5)+rect(4,16,45,23,'#dfe8ef',5)+rect(6,17,42,9,'#278cc0')+rect(8,18,14,7,navy)+rect(10,20,8,2,mint)+dot(43,21,3,white)+rect(7,30,39,3,navy)+rect(11,28,22,7,white)+rect(15,29,14,5,'#9addf4'),
 rect(20,5,12,15,gray)+rect(18,9,17,20,'#47aac1')+rect(22,24,10,27,navy,5)+rect(24,32,6,9,blue)+dot(27,18,6,white)+dot(27,18,3,navy)]
 return '<svg viewBox="0 0 56 56" aria-hidden="true"><ellipse cx="28" cy="49" rx="19" ry="3" fill="#dbe3ed"/><g transform="translate(3 1) scale(.91)">'+a[t]+'</g></svg>'
}

const el = id => document.getElementById(id);
const menu = el("calMenu");
const small = matchMedia("(max-width: 1080px)");
function toggleMenu(open) {
  document.body.classList.toggle("studio-toggle", open !== !small.matches);
  menu.setAttribute("aria-expanded", String(open));
}
toggleMenu(!small.matches);
small.addEventListener("change", () => toggleMenu(!small.matches));
menu.onclick = () => toggleMenu(menu.getAttribute("aria-expanded") !== "true");
el("calShade").onclick = () => toggleMenu(false);
el("calNav").addEventListener("click", () => { if (small.matches) toggleMenu(false); });
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && small.matches) toggleMenu(false);
});
el("calOptions").onclick = () => el("calConfig").showModal();
el("calHelp").onclick = () => el("calGuide").showModal();
el("calConfig").addEventListener("click", event => {
  if (event.target.closest("button[type=button]")) el("calConfig").close();
}, true);
for (const control of document.querySelectorAll("[data-icon]")) {
  control.insertAdjacentHTML("afterbegin", icon(control.dataset.icon));
}

const names = ["ทั้งหมด", "สอบเทียบทั่วไป", "สอบเทียบประจำปี"];
const scopes = ["all", "general", "annual"];
for (const [i, scope] of scopes.entries()) {
  const tab = document.createElement("button");
  tab.type = "button";
  tab.dataset.scope = scope;
  tab.textContent = names[i];
  tab.append(document.createElement("em"));
  el("calScopes").append(tab);
  const card = document.createElement("button");
  card.dataset.scope = scope;
  card.type = "button";
  card.innerHTML = '<span><i>' + icon(["file","clip","calendar"][i]) + '</i>' +
    (i === 0 ? "ประวัติทั้งหมด" : names[i]) + '</span><strong>—</strong> รายการ';
  el("calSummary").append(card);
}

function summary(counts, daily) {
  for (const [i, card] of [...el("calSummary").children].entries()) {
    const number = counts[i] == null ? "—" : counts[i].toLocaleString("th-TH");
    card.querySelector("strong").textContent = number;
    el("calScopes").children[i].querySelector("em").textContent = number;
    card.querySelector(".graph")?.remove();
    if (daily) {
      card.title = "จำนวนทั้งหมด · กราฟแสดง 12 วันล่าสุด";
      card.insertAdjacentHTML("beforeend", graph(i, daily[i]));
    }
  }
}
function scopeChanged(scope) {
  for (const tab of el("calScopes").children) {
    tab.setAttribute("aria-pressed", String(tab.dataset.scope === scope));
  }
  el("calHistoryScope").hidden = scope !== "annual";
}
function entry(cell, main, sub) {
  cell.textContent = main || "—";
  if (sub) {
    const small = document.createElement("small");
    small.textContent = sub;
    cell.append(small);
  }
}
function instrumentArt(type) {
  const picture = [/infusion/i,/defib/i,/blood pressure|nibp/i,/patient monitor/i,/syringe/i,/thermo/i]
    .findIndex(pattern => pattern.test(type));
  if (picture >= 0) return art(picture);
  if (/weight|balance/i.test(type)) return icon("scale");
  if (/timer|clock/i.test(type)) return icon("clock");
  if (/x[- ]?ray/i.test(type)) return icon("xray");
  if (/flow|gas|suction|regulator|vacuum|anaesthesia/i.test(type)) return icon("gauge");
  if (/fuge|hematocrit|bath|amalgam|rotator/i.test(type)) return icon("lab");
  return icon("activity");
}
function renderRow(row, date, trash, complete, savedAt) {
  const tr = document.createElement("tr");
  const a = row.asset_snapshot || {};
  const first = tr.insertCell();
  const device = document.createElement("div");
  device.className = "studio-device";
  device.innerHTML = instrumentArt(row.equipment_type);
  const label = document.createElement("div");
  const details = [a.name !== row.equipment_type && a.name, a.manufacturer, a.model,
    a.serial_number && "S/N " + a.serial_number].filter(Boolean).join(" · ");
  entry(label, row.equipment_type, details);
  device.append(label);
  first.append(device);
  entry(tr.insertCell(), a.tool_code || a.asset_id, a.inventory_no || a.asset_code);
  tr.insertCell().textContent = row.department;
  const badge = document.createElement("span");
  badge.className = "studio-badge" + (row.folder_id ? " annual" : "");
  badge.textContent = row.folder_id ? "ประจำปี" : "ทั่วไป";
  const folder = [...el("calFolder").options].find(o => o.value === row.folder_id);
  if (folder) badge.title = folder.text;
  tr.insertCell().append(badge);
  const edit = document.createElement("button");
  edit.className = "studio-cert";
  edit.type = "button";
  edit.textContent = row.certificate_no;
  edit.title = "รายละเอียด / แก้ไข";
  edit.dataset.edit = row.id;
  tr.insertCell().append(edit, progressBadge(complete));
  entry(tr.insertCell(), date, savedAt && "บันทึกครั้งแรก " + savedAt);
  const pdf = document.createElement("button");
  pdf.type = "button";
  pdf.dataset.report = row.id;
  pdf.title = "PDF / พิมพ์";
  pdf.setAttribute("aria-label", pdf.title + " " + row.certificate_no);
  pdf.innerHTML = icon("download");
  trash.title = "ย้ายลงถังขยะ";
  trash.innerHTML = icon("trash");
  tr.insertCell().append(pdf, trash);
  tr.onclick = event => {
    if (!event.target.closest("button") && !window.getSelection()?.toString()) edit.click();
  };
  return tr;
}
function progressBadge(complete) {
  const badge = document.createElement("span");
  badge.className = "studio-progress" + (complete ? " complete" : "");
  badge.textContent = complete ? "สำเร็จ" : "ยังดำเนินการไม่เสร็จ";
  badge.title = complete ? "ค่าที่ต้องใช้กรอกครบ ไม่ได้หมายความว่าผลผ่านเกณฑ์" : "แบบร่างหรือค่าที่ต้องใช้ยังไม่ครบ";
  return badge;
}
return { summary, scopeChanged, renderRow, instrumentArt, progressBadge };
})();
