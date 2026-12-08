/* Batch physical receipt confirmation for equipment returned by departments. */
let memsReturnChecksLoading = false;
let memsReturnChecksSaving = false;
const memsSelectedReturnChecks = new Set();

async function memsLoadReturnChecks() {
  if (memsReturnChecksLoading || memsReturnChecksSaving) return;
  memsReturnChecksLoading = true;
  const list = document.getElementById('returnChecksList');
  const refresh = document.getElementById('refreshReturnChecks');
  refresh.disabled = true;
  list.textContent = 'กำลังโหลดรายการรอตรวจรับ…';
  try {
    const enabled = await fetchReturnReceiptEnabled();
    document.querySelector('.return-check-card').hidden = !enabled;
    if (!enabled) return;
    const [rows, canCancel] = await Promise.all([
      fetchPendingEquipmentReturns(),
      memsReturnCancellationAvailable()
    ]);
    rows.sort((a, b) => Date.parse(a.record.recorded_at) - Date.parse(b.record.recorded_at) || Number(a.return_id) - Number(b.return_id));
    const availableIds = new Set(rows.map(row => String(row.return_id)));
    for (const id of memsSelectedReturnChecks) if (!availableIds.has(id)) memsSelectedReturnChecks.delete(id);
    document.getElementById('returnChecksCount').textContent = `(${rows.length} เครื่อง)`;
    list.replaceChildren();
    if (!rows.length) {
      list.textContent = 'ไม่มีเครื่องรอตรวจและยืนยันการคืน';
      return;
    }

    const toolbar = document.createElement('div');
    toolbar.className = 'return-check-toolbar';
    const selectAllLabel = document.createElement('label');
    selectAllLabel.className = 'return-check-select-label';
    const selectAll = document.createElement('input');
    selectAll.type = 'checkbox';
    selectAll.setAttribute('aria-label', 'เลือกเครื่องรอตรวจคืนทั้งหมด');
    const selectAllText = document.createElement('span');
    selectAllText.textContent = 'เลือกทั้งหมด';
    selectAllLabel.append(selectAll, selectAllText);
    const selectionSummary = document.createElement('span');
    selectionSummary.className = 'return-check-selection-summary';
    const confirmSelected = document.createElement('button');
    confirmSelected.type = 'button';
    confirmSelected.className = 'return-check-bulk-confirm';
    toolbar.append(selectAllLabel, selectionSummary, confirmSelected);
    list.append(toolbar);

    const checkboxes = [];
    rows.forEach(row => {
      const record = row.record;
      const item = document.createElement('div');
      item.className = 'return-check-item';
      const selectLabel = document.createElement('label');
      selectLabel.className = 'return-check-row-select';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = String(row.return_id);
      checkbox.checked = memsSelectedReturnChecks.has(checkbox.value);
      checkbox.setAttribute('aria-label', `เลือก ${record.equipment_name} No.${record.equipment_number} เพื่อตรวจรับ`);
      const selectText = document.createElement('span');
      selectText.textContent = 'เลือก';
      selectLabel.append(checkbox, selectText);
      const details = document.createElement('div');
      details.className = 'return-check-details';
      const title = document.createElement('strong');
      title.textContent = `${record.equipment_name} No.${record.equipment_number}`;
      const meta = document.createElement('p');
      const when = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(record.recorded_at));
      meta.textContent = `หน่วยงาน ${record.ward} · ผู้แจ้งคืน ${record.staff_name} · ${when}`;
      details.append(title, meta);
      item.append(selectLabel, details);
      if (canCancel) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'return-check-remove';
        remove.textContent = 'ลบแจ้งคืน';
        remove.setAttribute('aria-label', `ลบแจ้งคืน ${title.textContent}`);
        remove.onclick = () => memsOpenCancelReturnCheck(row, remove);
        item.append(remove);
      }
      list.append(item);
      checkboxes.push(checkbox);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) memsSelectedReturnChecks.add(checkbox.value);
        else memsSelectedReturnChecks.delete(checkbox.value);
        updateSelection();
      });
    });

    function updateSelection() {
      const selectedRows = rows.filter(row => memsSelectedReturnChecks.has(String(row.return_id)));
      const count = selectedRows.length;
      selectionSummary.textContent = `เลือก ${count} จาก ${rows.length} เครื่อง`;
      confirmSelected.disabled = count === 0 || memsReturnChecksSaving;
      confirmSelected.textContent = `ตรวจรับเครื่องที่เลือก (${count})`;
      selectAll.checked = count === rows.length;
      selectAll.indeterminate = count > 0 && count < rows.length;
      confirmSelected.onclick = () => memsOpenReturnCheckBatch(selectedRows, confirmSelected);
    }
    selectAll.addEventListener('change', () => {
      checkboxes.forEach(checkbox => {
        checkbox.checked = selectAll.checked;
        if (checkbox.checked) memsSelectedReturnChecks.add(checkbox.value);
        else memsSelectedReturnChecks.delete(checkbox.value);
      });
      updateSelection();
    });
    updateSelection();
  } catch (error) {
    document.getElementById('returnChecksCount').textContent = '';
    list.textContent = 'โหลดรายการไม่สำเร็จ: ' + (error.message || error) + ' กรุณากดรีเฟรชรายการ';
  } finally {
    refresh.disabled = false;
    memsReturnChecksLoading = false;
  }
}

async function memsOpenReturnCheckBatch(rows, opener) {
  if (!rows.length || memsReturnChecksSaving) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'lifecycle-return-confirm return-check-dialog';
  dialog.setAttribute('aria-labelledby', 'returnCheckDialogTitle');
  const form = document.createElement('form');
  const title = document.createElement('h2');
  title.id = 'returnCheckDialogTitle';
  title.textContent = `ยืนยันการรับคืนเครื่อง ${rows.length} เครื่อง`;
  const intro = document.createElement('p');
  intro.textContent = 'ตรวจสอบรายการที่เลือก และลงชื่อยืนยันว่าได้รับเครื่องจริงทุกรายการ';
  const deviceList = document.createElement('ul');
  deviceList.className = 'return-check-device-list';
  rows.forEach(row => {
    const li = document.createElement('li');
    li.textContent = `${row.record.equipment_name} No.${row.record.equipment_number} · ${row.record.ward}`;
    deviceList.append(li);
  });
  const nameLabel = document.createElement('label');
  nameLabel.htmlFor = 'returnCheckName';
  nameLabel.textContent = 'ลงชื่อเจ้าหน้าที่ผู้ตรวจรับ';
  const name = document.createElement('select');
  name.id = 'returnCheckName';
  name.className = 'field';
  name.required = true;
  name.disabled = true;
  const namePlaceholder = new Option('กำลังโหลดรายชื่อเจ้าหน้าที่…', '');
  name.append(namePlaceholder);
  const attestLabel = document.createElement('label');
  attestLabel.className = 'return-check-attestation';
  const attest = document.createElement('input');
  attest.type = 'checkbox';
  attest.required = true;
  const attestText = document.createElement('span');
  attestText.textContent = 'ตรวจพบและได้รับเครื่องจริงครบทุกเครื่องที่เลือก';
  attestLabel.append(attest, attestText);
  const error = document.createElement('p');
  error.className = 'return-check-error';
  error.setAttribute('role', 'alert');
  const actions = document.createElement('div');
  actions.className = 'lifecycle-return-confirm-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'ยกเลิก';
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'lifecycle-return-confirm-accept';
  submit.textContent = `ยืนยันรับคืน ${rows.length} เครื่อง`;
  submit.disabled = true;
  actions.append(cancel, submit);
  form.append(title, intro, deviceList, nameLabel, name, attestLabel, error, actions);
  dialog.append(form);
  cancel.onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (memsReturnChecksSaving) event.preventDefault(); });
  dialog.addEventListener('close', () => { dialog.remove(); opener?.focus(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (memsReturnChecksSaving) return;
    const selectedName = name.value;
    if (!selectedName || name.disabled || !attest.checked) return;
    memsReturnChecksSaving = true;
    form.querySelectorAll('button,input,select').forEach(element => { element.disabled = true; });
    error.textContent = 'กำลังบันทึกการตรวจรับ…';
    let succeeded = 0;
    const failed = [];
    await memsWithSaveFeedback(async () => {
      for (const [index, row] of rows.entries()) {
        error.textContent = `กำลังบันทึกการตรวจรับ ${index + 1}/${rows.length} เครื่อง…`;
        try {
          await confirmEquipmentReturn(row.return_id, selectedName);
          memsSelectedReturnChecks.delete(String(row.return_id));
          succeeded++;
        } catch (saveError) {
          failed.push(`${row.record.equipment_name} No.${row.record.equipment_number}: ${saveError.message || saveError}`);
        }
      }
    });
    dialog.close();
    memsReturnChecksSaving = false;
    await memsLoadReturnChecks();
    document.dispatchEvent(new CustomEvent('mems-equipment-status-changed'));
    if (failed.length) {
      console.error('ตรวจรับคืนไม่สำเร็จบางรายการ', failed);
      toast(`ยืนยันสำเร็จ ${succeeded} เครื่อง · ไม่สำเร็จ ${failed.length} เครื่อง กรุณาตรวจรายการที่เหลือ`);
    } else toast(`ยืนยันรับคืนแล้ว ${succeeded} เครื่อง สามารถเลือกไปเตรียมได้`);
  });
  document.body.append(dialog);
  dialog.showModal();
  try {
    const names = await fetchAllPages(() => supabase.rpc('list_return_receipt_staff'));
    if (!dialog.open) return;
    if (!names.length && !memsStaffName()) {
      namePlaceholder.text = 'ไม่มีรายชื่อเจ้าหน้าที่ผู้ตรวจรับ';
      return;
    }
    namePlaceholder.text = '— เลือกเจ้าหน้าที่ผู้ตรวจรับ —';
    for (const { staff_name } of names) name.append(new Option(staff_name, staff_name));
    memsSelectStaffName(name);
    name.disabled = false;
    submit.disabled = false;
  } catch (loadError) {
    if (!dialog.open) return;
    console.error('โหลดรายชื่อเจ้าหน้าที่ผู้ตรวจรับไม่สำเร็จ', loadError);
    namePlaceholder.text = 'โหลดรายชื่อไม่สำเร็จ';
    error.textContent = 'กรุณาปิดหน้าต่างแล้วเปิดใหม่เพื่อลองอีกครั้ง';
  }
}

async function memsReturnCancellationAvailable() {
  // A code deployment without the database migration must not show a dead action.
  try {
    const { data, error } = await supabase.from('app_settings').select('bool_value')
      .eq('id', 'return_cancel_enabled').limit(1);
    return !error && data?.[0]?.bool_value === true;
  } catch {
    return false;
  }
}

function memsOpenCancelReturnCheck(row, opener) {
  if (memsReturnChecksLoading || memsReturnChecksSaving) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'lifecycle-return-confirm return-check-dialog';
  dialog.setAttribute('aria-labelledby', 'cancelReturnCheckTitle');
  const form = document.createElement('form');
  form.innerHTML = `
    <h2 id="cancelReturnCheckTitle">ลบรายการแจ้งคืน</h2>
    <p id="cancelReturnCheckEquipment"></p>
    <p>ใช้เมื่อไม่ได้รับเครื่องจริงเท่านั้น ระบบจะให้ยืมต่อจากครั้งเดิมและไม่นับรายการนี้เป็นการคืน</p>
    <label for="cancelReturnReason">เหตุผล</label>
    <select id="cancelReturnReason" class="field" required>
      <option value="">— เลือกเหตุผล —</option>
      <option value="ward_returned_by_mistake">หน่วยงานกดคืนผิด</option>
      <option value="other">อื่น ๆ (ระบุหมายเหตุ)</option>
    </select>
    <label for="cancelReturnNote">หมายเหตุเพิ่มเติม</label>
    <textarea class="field" id="cancelReturnNote" maxlength="300" rows="2"></textarea>
    <p class="return-check-error" role="alert"></p>
    <div class="lifecycle-return-confirm-actions">
      <button type="button">กลับ</button>
      <button type="submit" class="return-check-remove">ลบแจ้งคืนและให้ยืมต่อ</button>
    </div>`;
  const record = row.record;
  form.querySelector('#cancelReturnCheckEquipment').textContent =
    `${record.equipment_name} No.${record.equipment_number} · ${record.ward}`;
  const reason = form.querySelector('#cancelReturnReason');
  const note = form.querySelector('#cancelReturnNote');
  const message = form.querySelector('[role=alert]');
  const save = form.querySelector('button[type=submit]');
  function validate() {
    note.required = reason.value === 'other';
    save.disabled = !reason.value || (note.required && !note.value.trim());
  }
  reason.onchange = note.oninput = validate;
  validate();
  form.querySelector('button[type=button]').onclick = () => dialog.close();
  dialog.append(form);
  dialog.addEventListener('cancel', event => { if (memsReturnChecksSaving) event.preventDefault(); });
  dialog.addEventListener('close', () => { dialog.remove(); opener?.focus(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (memsReturnChecksSaving || save.disabled) return;
    memsReturnChecksSaving = true;
    const controls = [...form.querySelectorAll('button,select,textarea')];
    controls.forEach(control => { control.disabled = true; });
    message.textContent = '';
    try {
      await memsWithSaveFeedback(async () => {
        const { error } = await supabase.rpc('mems_cancel_pending_equipment_return', {
          p_return_id: row.return_id,
          p_reason: reason.value,
          p_remark: note.value.trim() || null
        });
        if (error) {
          if (error.code === 'PGRST202') throw new Error('ระบบยังไม่เปิดใช้การลบแจ้งคืน');
          throw error;
        }
      });
    } catch (error) {
      message.textContent = error.message || 'ลบแจ้งคืนไม่สำเร็จ กรุณารีเฟรชรายการ';
      controls.forEach(control => { control.disabled = false; });
      validate();
      return;
    } finally {
      memsReturnChecksSaving = false;
    }
    memsSelectedReturnChecks.delete(String(row.return_id));
    dialog.close();
    await memsLoadReturnChecks();
    document.getElementById('refreshReturnChecks').focus();
    document.dispatchEvent(new CustomEvent('mems-equipment-status-changed'));
    toast('ลบแจ้งคืนแล้ว เครื่องยังยืมอยู่ต่อจากรายการเดิม');
  });
  document.body.append(dialog);
  dialog.showModal();
  reason.focus();
}

document.getElementById('refreshReturnChecks').addEventListener('click', async () => {
  await memsLoadReturnChecks();
  document.dispatchEvent(new CustomEvent('mems-equipment-status-changed'));
});

document.addEventListener('DOMContentLoaded', () => { memsLoadReturnChecks(); });
