/* Registry-backed preparation and ward-scoped borrowing/returning. */
function memsConfirmUnreturnedEquipment(items) {
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "lifecycle-return-confirm";
    dialog.setAttribute("aria-labelledby", "unreturnedConfirmTitle");
    const title = document.createElement("h2");
    title.id = "unreturnedConfirmTitle";
    title.textContent = "เครื่องยังมีสถานะยืมอยู่";
    const message = document.createElement("p");
    const formatBorrowedAt = value => {
      if (!value) return "ไม่ทราบเวลา";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "ไม่ทราบเวลา";
      return new Intl.DateTimeFormat("th-TH", {
        timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).format(date) + " น.";
    };
    message.textContent = items.map(i =>
      i.equipment + " No." + i.number + " ถูกยืมอยู่ที่ " + (i.ward || "ไม่ระบุหน่วยงาน") +
      " (ล่าสุด " + formatBorrowedAt(i.lastUpdate) + ")"
    ).join("\n") +
      "\nเครื่องกลับมาที่ศูนย์แล้วโดยไม่ได้คีย์คืน ต้องการคืนเครื่องและเตรียมต่อเลยไหม?\nจะบันทึกเหตุผล: " +
      items.map(i => "หน่วยงาน " + (i.ward || "ไม่ระบุหน่วยงาน") + " ไม่คีย์คืนเครื่อง").join("\n");
    const actions = document.createElement("div");
    actions.className = "lifecycle-return-confirm-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "ยกเลิก";
    cancel.autofocus = true;
    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = "lifecycle-return-confirm-accept";
    accept.textContent = "คืนเลย";
    const finish = accepted => {
      dialog.close();
      dialog.remove();
      previousFocus?.focus();
      resolve(accepted);
    };
    cancel.onclick = () => finish(false);
    accept.onclick = () => finish(true);
    dialog.addEventListener("cancel", event => { event.preventDefault(); finish(false); });
    actions.append(cancel, accept);
    dialog.append(title, message, actions);
    document.body.append(dialog);
    dialog.showModal();
  });
}

(() => {
  const $ = (id) => document.getElementById(id);
  let registry = [],
    status = [],
    prepared = [],
    selected = new Map(),
    version = 0;
  let returnType = null;
  let otherReturnOpen = false;
  let confirmingReturn = false;
  let saving = false,
    retry = null;
  const isPrepare = !!$("equipGrid");
  const key = (i) => memsMachineKey(i.equipment, i.number);
  const limit = (items) =>
    items.every((i) => memsTypeKey(i.equipment) === "infusion pump") ? 10 : 5;
  const error = (e) => alert(e.message || String(e));
  const button = (label, click, active = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "equip-chip lifecycle-number";
    b.textContent = label;
    b.setAttribute("aria-pressed", String(active));
    b.classList.toggle("active", active);
    b.onclick = click;
    return b;
  };
  function preparationTypeButton(type, click, active) {
    const target = button(type, click, active);
    target.classList.add("lifecycle-type-choice");
    const src = window.memsEquipmentPhotos?.[memsTypeKey(type)];
    if (src) {
      const picture = document.createElement("img");
      picture.src = src;
      picture.alt = "";
      picture.width = 56;
      picture.height = 56;
      picture.addEventListener("error", () => picture.remove(), { once: true });
      const label = document.createElement("span");
      label.textContent = type;
      target.replaceChildren(picture, label);
    }
    return target;
  }
  function addMachineThumbnail(target, type, number) {
    const original = [...document.querySelectorAll(".equip-grid .equip-btn")]
      .find(item => memsTypeKey(item.dataset.e) === memsTypeKey(type));
    const sample = original?.querySelector("img.ei");
    const thumbnail = document.createElement("span");
    thumbnail.className = "lifecycle-machine-thumbnail";
    thumbnail.setAttribute("aria-hidden", "true");
    // Show the equipment name if no photo exists, never another device's photo.
    const fallback = () => { thumbnail.textContent = type; };
    if (sample) {
      const picture = document.createElement("img");
      picture.src = sample.getAttribute("src");
      picture.alt = "";
      picture.addEventListener("error", fallback, { once: true });
      thumbnail.append(picture);
    } else fallback();
    const label = document.createElement("span");
    label.className = "lifecycle-machine-label";
    label.textContent = "No. " + number;
    target.replaceChildren(thumbnail, label);
    target.classList.add("lifecycle-machine-choice");
    target.setAttribute("aria-label", type + " No. " + number);
  }
  async function refresh() {
    const results = await Promise.all([
      fetchRegistryEquipment(!isPrepare),
      fetchEquipmentStatus(),
      fetchPreparedList(),
      fetchPreparationWards(),
    ]);
    [registry, status, prepared] = results;
    const select = $("wardSel");
    const existing = new Set([...select.options].map(option => option.value));
    const other = [...select.options].find(option => option.value === "อื่นๆ โปรดระบุชื่อตึก");
    const names = [...new Set([...results[3], ...prepared.map(item => item.ward),
      ...status.map(item => item.ward)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "th"));
    for (const name of names) {
      if (existing.has(name)) continue;
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      select.insertBefore(option, other || null);
      existing.add(name);
    }
  }
  function usable(a) {
    const k = memsMachineKey(a.type, a.no);
    return (
      a.no != null &&
      a.status === "ใช้งานได้" &&
      !status.some(s => s.isReturnPending && key(s) === k) &&
      registry.filter((b) => memsMachineKey(b.type, b.no) === k).length === 1 &&
      (isPrepare || !status.some(
        (s) => s.isBorrowed && memsMachineKey(s.equipment, s.number) === k,
      )) &&
      !prepared.some((p) => key(p) === k)
    );
  }
  function toggle(item, render) {
    if (saving) return;
    if (selected.has(key(item))) selected.delete(key(item));
    else {
      const all = [...selected.values(), item];
      if (!isPrepare && all.length > limit(all))
        return alert(
          "เลือกได้สูงสุด 5 เครื่อง หรือ Infusion Pump อย่างเดียว 10 เครื่อง",
        );
      selected.set(key(item), item);
    }
    if (!isPrepare && typeof memsQrBatchItems !== "undefined")
      memsQrBatchItems = [];
    retry = null;
    render();
  }
  function renderNumbers() {
    const wrap = $("numberInputs");
    wrap.replaceChildren();
    wrap.hidden = true;
    let manual = $("lifecycleManualNumber");
    if (!manual) {
      manual = document.createElement("form");
      manual.id = "lifecycleManualNumber";
      const input = document.createElement("input");
      input.className = "field";
      input.type = "text";
      input.inputMode = "numeric";
      input.placeholder = "กรอกหมายเลขเครื่อง เช่น 5";
      input.setAttribute("aria-label", "กรอกหมายเลขเครื่อง");
      const add = button("＋ เพิ่มเครื่อง", () => {});
      add.type = "submit";
      manual.append(input, add);
      manual.onsubmit = (event) => {
        event.preventDefault();
        if (saving) return;
        const number = normalizeMachineNo(input.value.trim());
        const asset = registry.find((a) =>
          memsTypeKey(a.type) === memsTypeKey(selectedEquip) &&
          normalizeMachineNo(a.no) === number && usable(a));
        if (!asset) return alert("ไม่พบเครื่องพร้อมใช้หมายเลขนี้ในประเภทที่เลือก กรุณาตรวจสอบทะเบียนหรือสถานะเครื่อง");
        const item = { equipment: asset.type, number };
        selected.set(key(item), item);
        retry = null;
        input.value = "";
        renderNumbers();
        input.focus();
      };
      wrap.before(manual);
    }
    manual.querySelector("input").disabled = !selectedEquip;
    if (!selectedEquip) manual.querySelector("input").value = "";
    $("addNumberBtn").hidden = true;
    renderRecommendations();
    let summary = $("lifecycleSelection");
    if (!summary) {
      summary = document.createElement("p");
      summary.id = "lifecycleSelection";
      wrap.after(summary);
    }
    summary.textContent =
      "เลือกแล้ว " +
      selected.size +
      " เครื่อง: " +
      [...selected.values()]
        .map((i) => i.equipment + " No." + i.number)
        .join(", ");
  }
  function renderRecommendations() {
    const card = $("readyEquipmentCard");
    card.style.display = selectedEquip ? "block" : "none";
    card.classList.toggle("show", !!selectedEquip);
    card.setAttribute("aria-hidden", String(!selectedEquip));
    $("readyEquipmentContext").textContent = (selectedEquip || "") +
      " · เครื่องพร้อมใช้ทั้งหมด เรียงจากวันคืนเก่าสุดก่อน";
    const items = registry.filter((a) =>
      memsTypeKey(a.type) === memsTypeKey(selectedEquip) && usable(a)
    ).flatMap((a) => {
      const item = { equipment: a.type, number: normalizeMachineNo(a.no) };
      const record = status.find((s) => key(s) === key(item));
      if (record?.isBorrowed) return [];
      const time = record ? Date.parse(record.lastUpdate) : NaN;
      // A registry entry alone does not establish that the machine is back at the center.
      if (!String(record?.lastAction || "").includes("คืน") || !Number.isFinite(time))
        return [];
      return [{ ...item, time: Number.isFinite(time) ? time : Infinity }];
    }).sort((a, b) => {
      if (a.time !== b.time) return a.time < b.time ? -1 : 1;
      return a.number.localeCompare(b.number, "th", { numeric: true });
    });
    $("readyEquipmentCount").textContent = items.length + " ลำดับ";
    const list = $("readyEquipmentList");
    list.replaceChildren();
    const bangkokDay = (date) => Date.parse(bkkDateStr(date) + "T00:00:00+07:00");
    items.forEach((item, index) => {
      const row = button("", () => {
        if (saving) return;
        toggle(item, renderNumbers);
        const input = $("lifecycleManualNumber").querySelector("input");
        input.value = selected.has(key(item)) ? item.number : "";
      }, selected.has(key(item)));
      row.classList.add("ready-item");
      const rank = document.createElement("span");
      rank.className = "ready-rank";
      rank.textContent = index + 1;
      const description = document.createElement("span");
      description.textContent = "No. " + item.number;
      const meta = document.createElement("small");
      meta.className = "ready-meta";
      const holder = status.find(s => s.isBorrowed && key(s) === key(item));
      meta.textContent = holder ? "ยังถูกยืมอยู่ที่ " + holder.ward : Number.isFinite(item.time)
        ? formatReadyEquipmentDate(new Date(item.time).toISOString())
        : "ยังไม่มีประวัติคืน";
      description.append(meta);
      const duration = document.createElement("span");
      duration.className = "ready-duration";
      duration.textContent = Number.isFinite(item.time)
        ? Math.max(0, Math.round((bangkokDay(new Date()) - bangkokDay(new Date(item.time))) / 86400000)) + " วัน"
        : "—";
      row.append(rank, description, duration);
      list.append(row);
    });
    if (!items.length) list.textContent = "ยังไม่มีเครื่องพร้อมใช้สำหรับประเภทนี้";
  }
  function renderTypes() {
    const types = [
      ...new Set(registry.filter((a) => a.type).map((a) => a.type)),
    ].sort((a, b) => a.localeCompare(b, "th"));
    if (isPrepare) {
      $("equipGrid").replaceChildren(
        ...types.map((type) =>
          preparationTypeButton(
            type,
            () => {
              const input = $("lifecycleManualNumber")?.querySelector("input");
              if (input && selectedEquip !== type) input.value = "";
              selectedEquip = type;
              $("otherEquipNameCard").style.display = "none";
              renderTypes();
              renderNumbers();
            },
            selectedEquip === type,
          ),
        ),
      );

      document.querySelector(".number-help").textContent =
        "กรอกหมายเลขแล้วกดเพิ่ม หรือแตะรายการแนะนำเครื่องที่ควรใช้ก่อน รวมหลายประเภทได้";
    } else {
      const grid = document.querySelector(".equip-grid");
      // Keep image buttons for QR compatibility; extend from the registry.
      types.forEach((type) => {
        let b = [...grid.querySelectorAll(".equip-btn")].find(
          (b) => memsTypeKey(b.dataset.e) === memsTypeKey(type),
        );
        if (!b) {
          b = button(type, () => {});
          b.classList.add("equip-btn");
          grid.append(b);
        }
        b.dataset.e = type;
      });
    }
  }
  function hideManual() {
    [
      "normalNumCard",
      "c2BorrowCard",
      "c2GridCard",
      "otherEquipNameCard",
    ].forEach((id) => {
      if ($(id)) $(id).style.display = "none";
    });
    document.querySelector(".equip-grid").closest(".card").style.display =
      "none";
  }
  function returnWard() {
    return $("wardSel").value === "อื่นๆ โปรดระบุชื่อตึก"
      ? $("otherWard").value.trim() : $("wardSel").value;
  }
  // Only Infusion Pump has explicit center/ward classification in the registry.
  function regularReturnList(ward) {
    const infusion = new Map();
    for (const asset of registry) {
      if (memsTypeKey(asset.type) !== "infusion pump") continue;
      const number = normalizeMachineNo(asset.no);
      infusion.set(number, !infusion.has(number) && asset.is_center_reserve === true);
    }
    return status.filter(item => memsCanReturnEquipment(item, ward) &&
      (memsTypeKey(item.equipment) !== "infusion pump" ||
       infusion.get(normalizeMachineNo(item.number)) === true));
  }
  function otherReturnLabel(item, ward) {
    return item.equipment + " No. " + item.number +
      " · ยืมโดย " + (item.originalWard || "ไม่ทราบวอร์ด") +
      (item.ward && item.ward !== item.originalWard ? " · วอร์ดที่ถือเครื่องล่าสุด " + item.ward : "") +
      " · คืนโดย " + ward;
  }
  function renderOtherReturn(el) {
    const details = document.createElement("details");
    details.className = "lifecycle-other-return";
    details.open = otherReturnOpen;
    details.addEventListener("toggle", () => {
      if (details.isConnected) otherReturnOpen = details.open;
    });
    const summary = document.createElement("summary");
    summary.textContent = "คืนหมายเลขอื่น";
    const hint = document.createElement("p");
    hint.textContent = "ใช้กับเครื่องที่ไม่แสดงในรายการ รวมถึงเครื่องที่วอร์ดอื่นยืมอยู่";
    const form = document.createElement("form");
    form.className = "lifecycle-other-return-fields";
    const typeLabel = document.createElement("label");
    typeLabel.textContent = "ประเภทเครื่อง";
    const type = document.createElement("select");
    type.className = "field";
    type.setAttribute("aria-label", "ประเภทเครื่อง");
    type.required = true;
    const labels = new Map();
    for (const asset of registry) {
      const k = memsTypeKey(asset.type);
      if (k && !labels.has(k)) labels.set(k, asset.type);
    }
    type.add(new Option("เลือกประเภทเครื่อง", ""));
    for (const label of [...labels.values()].sort((a, b) => a.localeCompare(b, "th"))) {
      type.add(new Option(label, label));
    }
    if (labels.has(returnType)) type.value = labels.get(returnType);
    const numberLabel = document.createElement("label");
    numberLabel.textContent = "หมายเลขเครื่อง (No.)";
    const number = document.createElement("input");
    number.className = "field";
    number.setAttribute("aria-label", "หมายเลขเครื่อง (No.)");
    number.required = true;
    number.maxLength = 24;
    number.placeholder = "เช่น 23";
    number.autocomplete = "off";
    number.inputMode = "numeric";
    typeLabel.append(type);
    numberLabel.append(number);
    const search = document.createElement("button");
    search.type = "submit";
    search.className = "equip-chip";
    search.textContent = "ค้นหาเครื่อง";
    const resultText = document.createElement("p");
    resultText.setAttribute("role", "status");
    const resultActions = document.createElement("div");
    const clearResult = () => {
      resultText.textContent = "";
      resultActions.replaceChildren();
    };
    type.addEventListener("change", clearResult);
    number.addEventListener("input", clearResult);
    form.append(typeLabel, numberLabel, search);
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || search.disabled) return;
      clearResult();
      const ward = returnWard(), requestedType = type.value, requestedNo = number.value;
      if (!ward) { resultText.textContent = "กรุณาระบุวอร์ดที่นำเครื่องมาคืน"; return; }
      if (!/^-?\d{1,10}$/.test(requestedNo.trim())) {
        resultText.textContent = "กรุณากรอกหมายเลขเครื่องตามทะเบียน";
        return;
      }
      const current = () => details.isConnected && S.action === "return" &&
        returnWard() === ward && type.value === requestedType && number.value === requestedNo;
      search.disabled = true;
      resultText.textContent = "กำลังค้นหา…";
      try {
        const row = await fetchOtherEquipmentReturn(requestedType, requestedNo);
        if (!current()) { if (details.isConnected) clearResult(); return; }
        if (!row) {
          resultText.textContent = "ไม่พบเครื่องหมายเลขนี้ที่ยังยืมอยู่ กรุณาตรวจประเภทและหมายเลข";
          return;
        }
        const item = { equipment: row.equipment, number: row.number, ward: row.holding_ward,
          originalWard: row.borrowing_ward, returnFromRecordId: row.record_id };
        resultText.textContent = otherReturnLabel(item, ward);
        if (selected.has(key(item))) {
          resultText.textContent += " · เลือกไว้แล้ว";
          return;
        }
        const pick = button("เลือกคืนเครื่องนี้", () => {
          if (!current() || saving || selected.has(key(item))) return;
          otherReturnOpen = true;
          toggle(item, renderWard);
          $("otherReturnSelected")?.focus();
        });
        resultActions.append(pick);
      } catch (e) {
        if (current()) resultText.textContent = e.message || "ค้นหาไม่สำเร็จ กรุณาลองใหม่";
      } finally {
        search.disabled = false;
      }
    };
    details.append(summary, hint, form, resultText, resultActions);
    const manual = [...selected.values()].filter(item => item.returnFromRecordId);
    if (manual.length) {
      const list = document.createElement("ul");
      list.id = "otherReturnSelected";
      list.tabIndex = -1;
      for (const item of manual) {
        const li = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = otherReturnLabel(item, returnWard());
        const remove = button("เอาออก", () => toggle(item, renderWard));
        remove.setAttribute("aria-label", "เอา " + item.equipment + " No. " + item.number + " ออกจากรายการคืน");
        li.append(label, remove);
        list.append(li);
      }
      details.append(list);
    }
    el.append(details);
  }
  function renderWard() {
    hideManual();
    const el = $("preparedBanner"),
      ward = $("wardSel").value;
    el.replaceChildren();
    el.dataset.action = S.action || "";
    el.style.display = ward && S.action ? "" : "none";
    if (!ward || !S.action) return;
    const source =
      S.action === "borrow"
        ? prepared.filter((p) => p.ward === ward)
        : regularReturnList(ward);
    const title = document.createElement("h3");
    title.textContent =
      S.action === "borrow"
        ? "เครื่องที่เตรียมไว้สำหรับ " + ward
        : "เครื่องที่ " + ward + " สามารถคืนได้";
    el.append(title);
    if (!source.length) {
      const p = document.createElement("p");
      p.textContent =
        S.action === "borrow"
          ? "หน่วยงานนี้ยังไม่มีเครื่องที่เตรียมไว้"
          : "ไม่มีเครื่องในรายการคืนปกติ หากมีเครื่องมาคืนให้ใช้ “คืนหมายเลขอื่น”";
      el.append(p);
    }
    const returnLabels = new Map();
    if (S.action === "return" && source.length) {
      for (const item of source) {
        const typeKey = memsTypeKey(item.equipment);
        if (!returnLabels.has(typeKey)) {
          returnLabels.set(typeKey, typeKey === "syringe pump" ? "Syringe Pump" : item.equipment);
        }
      }
      const types = [...returnLabels].sort((a, b) => a[1].localeCompare(b[1], "th"));
      if (!returnLabels.has(returnType)) returnType = null;
      const prompt = document.createElement("p");
      prompt.textContent = "เลือกประเภทเครื่องที่จะคืน";
      el.append(prompt);
      const choices = document.createElement("div");
      choices.className = "lifecycle-grid lifecycle-return-types";
      el.append(choices);
      for (const [typeKey, type] of types) {
        const choice = button(type, () => {
          if (saving) return;
          returnType = typeKey;
          renderWard();
        }, typeKey === returnType);
        const original = [...document.querySelectorAll(".equip-grid .equip-btn")]
          .find(item => memsTypeKey(item.dataset.e) === memsTypeKey(type));
        const sample = original?.querySelector(".ei, .ei-fb");
        const picture = sample ? sample.cloneNode(true) : document.createElement("span");
        if (!sample) {
          picture.className = "ei-fb";
          picture.textContent = "🏥";
        }
        picture.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.className = "ei-label";
        label.textContent = type;
        const check = document.createElement("span");
        check.className = "ei-check";
        check.setAttribute("aria-hidden", "true");
        choice.replaceChildren(picture, label, check);
        choice.dataset.returnType = type;
        choice.classList.remove("lifecycle-number");
        choice.classList.add("equip-btn", "lifecycle-return-type");
        choice.setAttribute("aria-current", String(typeKey === returnType));
        choice.removeAttribute("aria-pressed");
        choice.setAttribute("aria-label", "เลือกประเภทคืน " + type);
        choices.append(choice);
      }
    }
    const groups = new Map();
    source.forEach((i) => {
      const typeKey = memsTypeKey(i.equipment);
      if (S.action === "return" && typeKey !== returnType) return;
      const label = S.action === "return" ? returnLabels.get(typeKey) : i.equipment;
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(i);
    });
    groups.forEach((items, type) => {
      const h = document.createElement("h4");
      h.textContent = type;
      el.append(h);
      const group = document.createElement("div");
      group.className = "lifecycle-grid";
      el.append(group);
      items.forEach((item) => {
        const b = button(
          "No. " + item.number,
          () => toggle(item, renderWard),
          selected.has(key(item)),
        );
        addMachineThumbnail(b, item.equipment, item.number);
        const container = document.createElement("div");
        container.className = "lifecycle-return-machine";
        if (S.action === "return") {
          container.append(b);
          if (item.ward !== ward) {
            const holder = document.createElement("small");
            holder.textContent = "ยืมโดย " + item.ward;
            container.append(holder);
          }
          const transfer = button("ย้าย", () =>
            openTransferModal(item.equipment, item.number, item.ward));
          transfer.classList.add("lifecycle-transfer");
          transfer.setAttribute("aria-label", "ย้าย " + item.equipment + " No. " + item.number);
          if (typeof memsCanTransferWard === "function" && memsCanTransferWard()) container.append(transfer);
          group.classList.add("lifecycle-return-grid");
          group.append(container);
        } else group.append(b);
      });
    });
    if (S.action === "return") renderOtherReturn(el);
    const info = document.createElement("p");
    info.textContent = "เลือกแล้ว " + selected.size + " เครื่อง";
    el.append(info);
  }
  async function submit(mode, items, ward, name, options = {}) {
    if (saving) return false;
    if (mode !== "prepare" && items.length > limit(items))
      throw new Error(
        "เลือกได้สูงสุด 5 เครื่อง หรือ Infusion Pump อย่างเดียว 10 เครื่อง",
      );
    if (!items.length) throw new Error("กรุณาเลือกเครื่องจากรายการแนะนำ หรือกรอกหมายเลขเครื่องก่อนบันทึก");
    if (!ward) throw new Error("กรุณาเลือกหรือระบุชื่อตึก/หน่วยงาน");
    if (!name) throw new Error("กรุณาระบุชื่อผู้ทำรายการ");
    saving = true;
    const b = $(isPrepare ? "saveBtn" : "submitBtn");
    b.disabled = true;
    const signature = JSON.stringify({
      mode,
      items: items.map((i) => ({ equipment: i.equipment, number: i.number, returnFromRecordId: i.returnFromRecordId })),
      ward,
      name,
      options,
    });
    if (!retry || retry.signature !== signature)
      retry = { signature, id: crypto.randomUUID() };
    try {
      await memsWithSaveFeedback(() => saveEquipmentBatch(mode, items, ward, name, {
        ...options,
        requestId: retry.id,
      }));
      retry = null;
      selected.clear();
      otherReturnOpen = false;
      if (isPrepare) {
        memsResetPrepareQrBatch();
        resetPrepareForm();
        loadList();
      } else {
        if (typeof memsClearQrReturnContext === "function")
          memsClearQrReturnContext();
        resetForm();
      }
      b.disabled = true;
      if (isPrepare) toast("✅ บันทึกสำเร็จครบ " + items.length + " เครื่อง");
      else
        showSuccess({
          action: mode === "return" ? "🟥 คืน" : "🟩 ยืม",
          ward,
          name,
          shift: options.shift,
          equipmentNumbers: items.map((i) => i.number),
          equipmentItems: items.map((i) => ({
            equipment: i.equipment,
            equipmentNumber: i.number,
          })),
          savedCount: items.length,
        });
      try {
        await refresh();
        if (isPrepare) {
          renderTypes();
          renderNumbers();
        } else renderWard();
      } catch (e) {
        console.warn("บันทึกแล้ว แต่โหลดข้อมูลล่าสุดไม่ได้", e);
      }
      return true;
    } finally {
      saving = false;
      b.disabled = false;
    }
  }
  if (isPrepare) {
    // Keep legacy cancellation callbacks on the same registry-backed list.
    loadReadyEquipmentRecommendations = async () => renderRecommendations();
    const cancelPreparation = doCancel;
    doCancel = async function (reason) {
      await cancelPreparation(reason);
      try {
        await refresh();
        renderNumbers();
      } catch (e) {
        console.warn("โหลดเครื่องหลังยกเลิกไม่ได้", e);
      }
    };
    window.savePrepare = async () => {
      if (saving || confirmingReturn) return;
      const qr =
        typeof memsPrepareQrBatchItems !== "undefined"
          ? memsPrepareQrBatchItems
          : [];
      const combined = new Map(
        [...selected.values(), ...qr].map((i) => [key(i), i]),
      );
      const items = [...combined.values()];
      const ward =
        $("wardSel").value === "อื่นๆ โปรดระบุชื่อตึก"
          ? $("otherWard").value.trim()
          : $("wardSel").value;
      const name =
        $("preparedBySel").value === "อื่นๆ"
          ? $("preparedByOther").value.trim()
          : $("preparedBySel").value;
      try {
        // Saving also accepts a valid number still typed in the entry field.
        const input = $("lifecycleManualNumber")?.querySelector("input");
        const number = normalizeMachineNo((input?.value || "").trim());
        if (number) {
          const asset = registry.find((a) =>
            memsTypeKey(a.type) === memsTypeKey(selectedEquip) &&
            normalizeMachineNo(a.no) === number && usable(a));
          if (!asset) throw new Error("ไม่พบเครื่องพร้อมใช้หมายเลขนี้ในประเภทที่เลือก กรุณาตรวจสอบทะเบียนหรือสถานะเครื่อง");
          const item = { equipment: asset.type, number };
          if (!items.some((existing) => key(existing) === key(item))) items.push(item);
        }
        if (!items.length || !ward || !name) throw new Error("กรุณาเลือกเครื่อง หน่วยงาน และผู้เตรียมให้ครบ");
        const current = await fetchEquipmentStatus();
        if (items.some(item => current.some(s => s.isReturnPending && key(s) === key(item)))) {
          throw new Error("เครื่องรอตรวจและยืนยันการคืน กรุณาตรวจรับก่อนเตรียม");
        }
        const unreturned = items.flatMap(item => {
          const holder = current.find(s => s.isBorrowed && key(s) === key(item));
          return holder ? [{ equipment: item.equipment, number: item.number, ward: holder.ward, lastUpdate: holder.lastUpdate }] : [];
        });
        if (unreturned.length) {
          confirmingReturn = true;
          let accepted;
          try { accepted = await memsConfirmUnreturnedEquipment(unreturned); }
          finally { confirmingReturn = false; }
          if (!accepted) return;
        }
        await submit(
          prepareMode === "deliver" ? "deliver" : "prepare",
          items,
          ward,
          name ? name + " เจ้าหน้าที่ศูนย์เครื่องมือแพทย์" : "",
          { shift: detectShiftTH(), unreturned },
        );
      } catch (e) {
        error(e);
      }
    };
  } else {
    // Fixed submit controls must sit above the shared footer's stacking context.
    document.body.appendChild(document.querySelector(".submit-bar"));
    const oldAction = setAction,
      oldWard = onWardChange,
      oldPick = pickEquip,
      oldTransfer = submitTransfer;
    pickEquip = function (...args) {
      oldPick(...args);
      hideManual();
    };
    submitTransfer = async function () {
      await oldTransfer();
      selected.clear();
      retry = null;
      await refresh();
      renderWard();
    };
    const selectQr = async (items) => {
      await refresh();
      const ward = $("wardSel").value;
      const source =
        S.action === "borrow"
          ? prepared.filter((p) => p.ward === ward)
          : status.filter((p) => memsCanReturnEquipment(p, ward));
      if (items.some((i) => !source.some((p) => key(p) === key(i))))
        throw new Error("เครื่องไม่ได้อยู่ในรายการของหน่วยงานนี้");
      if (items.length > limit(items))
        throw new Error("เกินจำนวนเครื่องสูงสุดต่อครั้ง");
      selected = new Map(items.map((i) => [key(i), i]));
      if (S.action === "return") returnType = items[0] ? memsTypeKey(items[0].equipment) : null;
      renderWard();
    };
    memsApplyQrReturnSelection = async function () {
      if (!memsQrReturnAsset || S.action !== "return") return;
      const asset = memsQrReturnAsset;
      const current = await fetchEquipmentStatusForMachine(
        asset.type,
        asset.no,
      );
      if (
        !memsCanReturnEquipment(current, $("wardSel").value)
      )
        throw new Error("เครื่องไม่ได้อยู่ในรายการของหน่วยงานนี้");
      await selectQr([
        { equipment: asset.type, number: normalizeMachineNo(asset.no) },
      ]);
      memsSetQrBanner(
        "เลือกคืนแล้ว: " + asset.type + " No." + asset.no,
        "success",
      );
    };
    const oldQrBatch = memsApplyQrBatchItems,
      oldQrBorrow = memsApplyQrBorrowBatchItems;
    memsApplyQrBatchItems = async function (items, action) {
      const result = await oldQrBatch(items, action);
      if (result && $("wardSel").value) await selectQr(items);
      return result;
    };
    memsApplyQrBorrowBatchItems = async function (items) {
      const result = await oldQrBorrow(items);
      if (result) await selectQr(items);
      return result;
    };
    setAction = function (a) {
      returnType = null;
      otherReturnOpen = false;
      selected.clear();
      selectedPrepared.clear();
      retry = null;
      oldAction(a);
      renderWard();
    };
    onWardChange = async function (sel) {
      returnType = null;
      otherReturnOpen = false;
      selected.clear();
      selectedPrepared.clear();
      c2SelectedNums.clear();
      retry = null;
      // A ward change invalidates every selection, including a previous QR batch.
      if (typeof memsClearQrReturnContext === "function")
        memsClearQrReturnContext();
      const v = ++version;
      await oldWard(sel);
      try {
        await refresh();
        if (v === version) renderWard();
      } catch (e) {
        error(e);
      }
    };
    $("otherWard").addEventListener("change", () => {
      if (S.action !== "return" || $("wardSel").value !== "อื่นๆ โปรดระบุชื่อตึก") return;
      selected.clear();
      retry = null;
      renderWard();
    });
    renderPreparedBanner = renderWard;
    filterEquipButtons = hideManual;
    window.handleSubmit = async () => {
      if (saving) return;
      const qr =
        typeof memsQrBatchItems !== "undefined" ? memsQrBatchItems : [];
      let items = selected.size ? [...selected.values()] : qr;
      if (!items.length && selectedPrepared.size)
        items = [...selectedPrepared.values()];
      if (!items.length && S.equip)
        items = getEquipNumbers().map((number) => ({
          equipment: S.equip,
          number,
        }));
      const actual = readActualTime();
      if (actual === false) return;
      const ward =
        $("wardSel").value === "อื่นๆ โปรดระบุชื่อตึก"
          ? $("otherWard").value.trim()
          : $("wardSel").value;
      try {
        await submit(S.action, items, ward, $("staffName").value.trim(), {
          shift: { morning: "เวรเช้า", afternoon: "เวรบ่าย", night: "เวรดึก" }[
            S.shift
          ],
          timestamp: actual ? actual.toISOString() : null,
        });
      } catch (e) {
        error(e);
      }
    };
  }
  window.memsInitEquipmentLifecycle = async function () {
    try {
      await refresh();
      renderTypes();
      if (isPrepare) {
        renderNumbers();
        memsLoadReturnChecks();
        document.addEventListener("mems-equipment-status-changed", async () => {
          try { await refresh(); renderNumbers(); } catch (e) { error(e); }
        });
      }
      else renderWard();
    } catch (e) {
      error(e);
    }
  };
})();
