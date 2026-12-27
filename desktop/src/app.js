/* PflegERP Desktop – Oberflächenlogik (Vanilla JS, spricht mit der REST-API des Backends) */

const defaultServerUrl =
  location.protocol === 'http:' || location.protocol === 'https:'
    ? location.origin
    : 'http://localhost:3100';

function storedValue(key) {
  return localStorage.getItem(key) || sessionStorage.getItem(key) || '';
}

function storedUser() {
  try {
    return JSON.parse(storedValue('pflegerp.user') || 'null');
  } catch {
    return null;
  }
}

const state = {
  serverUrl: localStorage.getItem('pflegerp.serverUrl') || defaultServerUrl,
  token: storedValue('pflegerp.token'),
  user: storedUser(),
};

function applyTheme(theme) {
  document.body.dataset.theme = theme;
  localStorage.setItem('pflegerp.theme', theme);
}

const savedTheme = localStorage.getItem('pflegerp.theme');
document.body.dataset.theme =
  savedTheme || (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

const ROLE_LABELS = {
  GESCHAEFTSFUEHRUNG: 'Geschäftsführung',
  VERWALTUNG: 'Verwaltung',
  PFLEGE: 'Pflegekraft',
};

const PRIORITY_LABELS = {
  NIEDRIG: 'Niedrig',
  NORMAL: 'Normal',
  HOCH: 'Hoch',
  DRINGEND: 'Dringend',
};

const PRIORITY_CLASSES = {
  NIEDRIG: 'priority-low',
  NORMAL: 'priority-normal',
  HOCH: 'priority-high',
  DRINGEND: 'priority-urgent',
};

const PRIORITY_DESCRIPTIONS = {
  NIEDRIG: 'bei Zeit erledigen',
  NORMAL: 'regulär bearbeiten',
  HOCH: 'zeitnah bearbeiten',
  DRINGEND: 'sofort bearbeiten',
};

const STATUS_LABELS = {
  OFFEN: 'Offen',
  IN_ARBEIT: 'In Arbeit',
  ERREICHT: 'Erreicht',
  ERLEDIGT: 'Erledigt',
  ENTWURF: 'Entwurf',
  BEZAHLT: 'Bezahlt',
  STORNIERT: 'Storniert',
  BESTANDEN: 'Bestanden',
  NICHT_BESTANDEN: 'Nicht bestanden',
  NICHT_BEWERTET: 'Nicht bewertet',
};

const CATEGORY_LABELS = {
  PFLEGEVERLAUF: 'Pflegeverlauf',
  MEDIKATION: 'Medikation',
  HYGIENE: 'Hygiene',
  BEOBACHTUNG: 'Beobachtung',
  SONSTIGES: 'Sonstiges',
};

const SHIFT_LABELS = { FRUEH: 'Früh', SPAET: 'Spät', NACHT: 'Nacht' };

const REPEAT_LABELS = { DAILY: 'Täglich', WEEKLY: 'Wöchentlich', MONTHLY: 'Monatlich', YEARLY: 'Jährlich' };

function esc(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function formatDate(value) {
  if (!value) return '–';
  const [y, m, d] = String(value).slice(0, 10).split('-');
  return d ? `${d}.${m}.${y}` : '–';
}

function dateInput(value) {
  return value ? String(value).slice(0, 10) : '';
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function euro(value) {
  return Number(value ?? 0).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

function label(map, value) {
  return map[value] ?? value ?? '–';
}

function toast(message) {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.classList.add('visible');
  setTimeout(() => el.classList.remove('visible'), 3000);
}

function closeModal() {
  const modal = document.querySelector('#modal');
  const previewUrl = modal?.dataset.previewUrl;
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    delete modal.dataset.previewUrl;
  }
  modal?.classList.remove('visible');
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const modal = document.querySelector('#modal');
  if (modal?.classList.contains('visible')) modal.querySelector('#modal-cancel')?.click();
});

document.querySelector('#modal').addEventListener('click', (event) => {
  if (event.target.id === 'modal') event.target.querySelector('#modal-cancel')?.click();
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('.field-picker');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  const input = button.parentElement.querySelector('input');
  if (!input) return;
  try {
    if (typeof input.showPicker === 'function') input.showPicker();
    else {
      input.focus();
      input.click();
    }
  } catch {
    input.focus();
  }
});

async function api(path, options = {}) {
  const res = await fetch(state.serverUrl + path, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 && path !== '/api/auth/login') {
    logout();
    throw new Error('Sitzung abgelaufen. Bitte erneut anmelden.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Fehler ${res.status}`);
  return data;
}

/* ---------- Export-/Backup-Helfer ---------- */

async function fetchText(path) {
  const res = await fetch(state.serverUrl + path, { headers: { Authorization: 'Bearer ' + state.token } });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || 'Export fehlgeschlagen');
  }
  return res.text();
}

async function saveTextFile(filename, content) {
  if (window.pflegerp?.saveFile) {
    const result = await window.pflegerp.saveFile(filename, content);
    if (result?.saved) toast('Datei gespeichert: ' + result.filePath);
    return;
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Datei heruntergeladen: ' + filename);
}

async function printHtmlFile(filename, html) {
  if (window.pflegerp?.printHtml) {
    const result = await window.pflegerp.printHtml(filename, html);
    if (result?.saved) toast('PDF gespeichert: ' + result.filePath);
    return;
  }
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    toast('Druck ist in diesem Browser nicht möglich.');
    return;
  }
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

function showDocumentPreview(title, filename, html) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const modal = document.querySelector('#modal');
  const previousPreviewUrl = modal.dataset.previewUrl;
  if (previousPreviewUrl) URL.revokeObjectURL(previousPreviewUrl);
  modal.dataset.previewUrl = url;
  modal.innerHTML = `
    <div class="modal-box document-preview">
      <h2>${esc(title)}</h2>
      <iframe class="document-preview-frame" src="${esc(url)}" title="${esc(title)}"></iframe>
      <div class="form-actions">
        <button type="button" class="primary" id="preview-save">PDF speichern</button>
        <button type="button" class="secondary" id="modal-cancel">Schließen</button>
      </div>
    </div>`;
  modal.classList.add('visible');
  modal.querySelector('#modal-cancel').onclick = closeModal;
  modal.querySelector('#preview-save').onclick = async () => {
    try {
      await printHtmlFile(filename, html);
    } catch (error) {
      toast(error.message);
    }
  };
}

/* ---------- Tabellen ---------- */

function tableHTML(columns, rows, emptyText = 'Keine Einträge vorhanden.') {
  if (!rows.length) return `<p>${esc(emptyText)}</p>`;
  const head = columns
    .map((c, index) => `<th${c.label ? ` data-sort-index="${index}" style="cursor:pointer"` : ''}>${esc(c.label)}</th>`)
    .join('');
  const body = rows
    .map((row) => `<tr>${columns.map((c) => `<td${c.className ? ` class="${c.className}"` : ''}>${c.render(row)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function tableSortValue(text) {
  const value = text.trim();
  const date = value.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (date) return `${date[3]}-${date[2]}-${date[1]}`;
  return value.toLowerCase();
}

document.addEventListener('click', (event) => {
  const header = event.target.closest('th[data-sort-index]');
  if (!header) return;
  const table = header.closest('table');
  const index = Number(header.dataset.sortIndex);
  const direction = header.dataset.direction === 'asc' ? 'desc' : 'asc';
  table.querySelectorAll('th').forEach((cell) => delete cell.dataset.direction);
  header.dataset.direction = direction;
  const body = table.tBodies[0];
  const rows = [...body.rows];
  rows.sort((a, b) => {
    const left = tableSortValue(a.cells[index]?.textContent || '');
    const right = tableSortValue(b.cells[index]?.textContent || '');
    const result = left.localeCompare(right, 'de', { numeric: true });
    return direction === 'asc' ? result : -result;
  });
  rows.forEach((row) => body.appendChild(row));
});

function actionsHTML(id, { edit = true, remove = false, extra = '' } = {}) {
  return `
    ${edit ? `<button class="secondary small edit" data-id="${id}">Bearbeiten</button>` : ''}
    ${extra}
    ${remove ? `<button class="danger small delete" data-id="${id}">Löschen</button>` : ''}`;
}

function bindActions(rows, { onEdit, onDelete, onExtra, deleteConfirm = 'Eintrag wirklich löschen?' } = {}) {
  const content = document.querySelector('#content');
  const byId = (btn) => rows.find((row) => row.id === Number(btn.dataset.id));
  content.querySelectorAll('button.edit').forEach((btn) => {
    btn.onclick = () => onEdit(byId(btn));
  });
  content.querySelectorAll('button.delete').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm(deleteConfirm)) return;
      try {
        await onDelete(byId(btn));
        toast('Eintrag gelöscht.');
        navigate(currentView);
      } catch (error) {
        toast(error.message);
      }
    };
  });
  if (onExtra) {
    content.querySelectorAll('button.extra').forEach((btn) => {
      btn.onclick = () => onExtra(byId(btn), btn);
    });
  }
}

/* ---------- Formulare (Modal) ---------- */

function fieldHTML(field, value) {
  const required = field.required ? 'required' : '';
  if (field.type === 'checkbox') {
    return `<label class="checkbox-label"><input type="checkbox" name="${field.name}" ${value ? 'checked' : ''} /> ${esc(field.label)}</label>`;
  }
  if (field.type === 'select') {
    const options = (field.options || [])
      .map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(value ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`)
      .join('');
    return `<label>${esc(field.label)}<select name="${field.name}" ${required}>${options}</select></label>`;
  }
  if (field.type === 'textarea') {
    const readonly = field.readonly ? 'readonly' : '';
    return `<label>${esc(field.label)}<textarea name="${field.name}" ${required} ${readonly}>${esc(value ?? '')}</textarea></label>`;
  }
  if (field.type === 'tax_rate') {
    const rates = field.rates || ['0', '7', '19'];
    const current = value === null || value === undefined || value === '' ? '' : String(value);
    const normalized = current !== '' && Number.isFinite(Number(current)) ? String(Number(current)) : current;
    const isCustom = normalized !== '' && !rates.includes(normalized);
    const options = [
      `<option value="" ${current === '' ? 'selected' : ''}>– wählen –</option>`,
      ...rates.map((rate) => `<option value="${esc(rate)}" ${normalized === rate ? 'selected' : ''}>${esc(rate)} %</option>`),
      `<option value="custom" ${isCustom ? 'selected' : ''}>Eigener Steuersatz</option>`,
    ].join('');
    return `<label>${esc(field.label)}<span class="tax-rate-control"><select name="${field.name}" data-tax-rate-select ${required}>${options}</select><input type="number" step="any" name="${field.name}_custom" data-tax-rate-custom value="${esc(isCustom ? normalized : '')}" placeholder="Eigener Satz" aria-label="Eigener Steuersatz" /></span></label>`;
  }
  let val = value ?? '';
  if (field.type === 'date') val = dateInput(value);
  if (field.type === 'time') val = String(val).slice(0, 5);
  const step = field.type === 'number' ? 'step="any"' : '';
  const readonly = field.readonly ? 'readonly' : '';
  const list = field.list ? ` list="${esc(field.list)}"` : '';
  const datalist = field.datalist
    ? `<datalist id="${esc(field.list)}">${field.datalist.map((option) => `<option value="${esc(option)}"></option>`).join('')}</datalist>`
    : '';
  const input = `<input type="${field.type || 'text'}" name="${field.name}" value="${esc(val)}" ${required} ${step} ${readonly} ${list} />`;
  if (field.type === 'date' || field.type === 'time') {
    const pickerLabel = field.type === 'date' ? 'Kalender öffnen' : 'Uhrzeit öffnen';
    const icon = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 2v3M17 2v3M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>';
    return `<label>${esc(field.label)}<span class="field-with-picker">${input}<button type="button" class="field-picker" aria-label="${pickerLabel}" title="${pickerLabel}">${icon}</button></span>${datalist}</label>`;
  }
  return `<label>${esc(field.label)}${input}${datalist}</label>`;
}

function mountTaxRateControls(form) {
  form.querySelectorAll('[data-tax-rate-select]').forEach((select) => {
    const custom = select.parentElement.querySelector('[data-tax-rate-custom]');
    if (!custom) return;
    const update = () => {
      const active = select.value === 'custom';
      custom.readOnly = !active;
      custom.required = active;
      if (!active) custom.value = '';
    };
    select.addEventListener('change', update);
    update();
  });
}

async function formModal(title, fieldsOrLoader, initial, onSubmit, options = {}) {
  const fields = typeof fieldsOrLoader === 'function' ? await fieldsOrLoader() : fieldsOrLoader;
  const modal = document.querySelector('#modal');
  const inputs = fields.map((f) => fieldHTML(f, initial?.[f.name])).join('');
  modal.innerHTML = `
    <div class="modal-box">
      <h2>${esc(title)}</h2>
      <form id="modal-form">
        ${inputs}
        ${options.extraHtml || ''}
        <p class="error" id="modal-error"></p>
        <div class="form-actions">
          <button type="submit" class="primary">Speichern</button>
          <button type="button" class="secondary" id="modal-cancel">Abbrechen</button>
        </div>
      </form>
    </div>`;
  modal.classList.add('visible');
  const form = modal.querySelector('#modal-form');
  modal.querySelector('#modal-cancel').onclick = () => closeModal();
  if (options.onMount) options.onMount(form);
  mountTaxRateControls(form);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = {};
    for (const field of fields) {
      const input = form.querySelector(`[name="${field.name}"]`);
      if (!input) continue;
      if (field.type === 'tax_rate') {
        const select = form.querySelector(`[name="${field.name}"]`);
        const custom = form.querySelector(`[name="${field.name}_custom"]`);
        const raw = select.value === 'custom' ? custom.value : select.value;
        data[field.name] = raw === '' ? null : Number(raw);
        continue;
      }
      if (field.type === 'checkbox') {
        data[field.name] = input.checked;
      } else if (field.type === 'number') {
        data[field.name] = input.value === '' ? null : Number(input.value);
      } else {
        data[field.name] = input.value === '' ? null : input.value;
      }
    }
    try {
      await onSubmit(data, form);
      closeModal();
    } catch (error) {
      modal.querySelector('#modal-error').textContent = error.message;
    }
  };
}

/* ---------- Positions- und Checklisten-Editoren ---------- */

function invoiceItemsHtml(items) {
  const rows = (items && items.length ? items : [{ description: '', quantity: 1, unit_price: 0 }])
    .map(
      (item) => `<div class="item-row">
        <input class="item-desc" type="text" placeholder="Beschreibung" value="${esc(item.description)}" />
        <input class="item-qty" type="number" step="any" style="width:90px" value="${esc(item.quantity ?? 1)}" title="Menge" />
        <input class="item-price" type="number" step="any" style="width:110px" value="${esc(item.unit_price ?? 0)}" title="Einzelpreis" />
        <button type="button" class="danger small remove-item">×</button>
      </div>`,
    )
    .join('');
  return `<div class="items-editor" data-type="invoice">
    <strong>Positionen</strong>
    <div class="item-rows">${rows}</div>
    <button type="button" class="secondary small" id="add-item">+ Position</button>
  </div>`;
}

function collectInvoiceItems(form) {
  return [...form.querySelectorAll('.items-editor[data-type="invoice"] .item-row')]
    .map((row) => ({
      description: row.querySelector('.item-desc').value,
      quantity: Number(row.querySelector('.item-qty').value || 1),
      unit_price: Number(row.querySelector('.item-price').value || 0),
    }))
    .filter((item) => item.description.trim() !== '');
}

function auditItemsHtml(items) {
  const rows = (items || [])
    .map(
      (item) => `<div class="item-row">
        <input class="item-text" type="text" placeholder="Prüfpunkt" value="${esc(item.item_text)}" style="flex-grow:1" />
        <label class="checkbox-label"><input class="item-checked" type="checkbox" ${item.checked ? 'checked' : ''} /> erfüllt</label>
        <input class="item-comment" type="text" placeholder="Kommentar" value="${esc(item.comment ?? '')}" />
        <button type="button" class="danger small remove-item">×</button>
      </div>`,
    )
    .join('');
  return `<div class="items-editor" data-type="audit">
    <strong>Checklistenpunkte</strong>
    <div class="item-rows">${rows}</div>
    <button type="button" class="secondary small" id="add-item">+ Prüfpunkt</button>
  </div>`;
}

function collectAuditItems(form) {
  return [...form.querySelectorAll('.items-editor[data-type="audit"] .item-row')]
    .map((row) => ({
      item_text: row.querySelector('.item-text').value,
      checked: row.querySelector('.item-checked').checked,
      comment: row.querySelector('.item-comment').value,
    }))
    .filter((item) => item.item_text.trim() !== '');
}

function mountItemsEditor(form, type, emptyRowHtml) {
  const editor = form.querySelector(`.items-editor[data-type="${type}"]`);
  if (!editor) return;
  editor.querySelector('#add-item').onclick = () => {
    editor.querySelector('.item-rows').insertAdjacentHTML('beforeend', emptyRowHtml);
    bindRemoveButtons(editor);
  };
  bindRemoveButtons(editor);
}

function bindRemoveButtons(editor) {
  editor.querySelectorAll('.remove-item').forEach((btn) => {
    btn.onclick = () => btn.closest('.item-row').remove();
  });
}

const emptyInvoiceRow = `<div class="item-row">
  <input class="item-desc" type="text" placeholder="Beschreibung" />
  <input class="item-qty" type="number" step="any" style="width:90px" value="1" title="Menge" />
  <input class="item-price" type="number" step="any" style="width:110px" value="0" title="Einzelpreis" />
  <button type="button" class="danger small remove-item">×</button>
</div>`;

const emptyAuditRow = `<div class="item-row">
  <input class="item-text" type="text" placeholder="Prüfpunkt" style="flex-grow:1" />
  <label class="checkbox-label"><input class="item-checked" type="checkbox" /> erfüllt</label>
  <input class="item-comment" type="text" placeholder="Kommentar" />
  <button type="button" class="danger small remove-item">×</button>
</div>`;

/* ---------- Updates ---------- */

const APP_VERSION = '2.3.1';
let updateStateListenerRegistered = false;

async function checkForUpdates() {
  if (window.pflegerp?.checkUpdates) {
    registerUpdateListener();
    await window.pflegerp.checkUpdates();
    return;
  }
  try {
    const res = await api('/api/updates/check?current=' + encodeURIComponent(APP_VERSION));
    if (res.updateAvailable) {
      renderUpdateBanner({ status: 'available', version: res.serverVersion, downloadUrl: res.downloadUrl });
    }
  } catch {
    // Update-Prüfung fehlgeschlagen
  }
}

function registerUpdateListener() {
  if (updateStateListenerRegistered) return;
  updateStateListenerRegistered = true;
  window.pflegerp.onUpdateState((update) => {
    if (update.status === 'up-to-date') {
      document.querySelector('#update-banner')?.remove();
      return;
    }
    if (update.status === 'error') return;
    renderUpdateBanner(update);
  });
}

let backupPromptListenerRegistered = false;

function registerBackupPromptListener() {
  if (backupPromptListenerRegistered || !window.pflegerp?.onBackupPrompt) return;
  backupPromptListenerRegistered = true;
  window.pflegerp.onBackupPrompt(showBackupPrompt);
}

function showBackupPrompt() {
  const modal = document.querySelector('#modal');
  modal.innerHTML = `
    <div class="modal-box">
      <h2>Backup vor dem Beenden</h2>
      <p>Bitte sichere vor dem Beenden oder der Deinstallation ein Backup deiner Daten.</p>
      <div class="form-actions">
        <button type="button" class="primary" id="backup-now">Backup sichern</button>
        <button type="button" class="secondary" id="backup-skip">Ohne Backup beenden</button>
        <button type="button" class="secondary" id="backup-cancel">Abbrechen</button>
      </div>
    </div>`;
  modal.classList.add('visible');
  modal.querySelector('#backup-cancel').onclick = () => {
    closeModal();
    window.pflegerp.backupPromptResult('cancel');
  };
  modal.querySelector('#backup-skip').onclick = () => {
    closeModal();
    window.pflegerp.backupPromptResult('continue');
  };
  modal.querySelector('#backup-now').onclick = async () => {
    try {
      const backup = await api('/api/backup');
      const filename = `pflegerp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const result = await window.pflegerp.saveFile(filename, JSON.stringify(backup, null, 2));
      if (!result?.saved) {
        toast('Backup wurde nicht gespeichert.');
        return;
      }
      closeModal();
      toast('Backup gespeichert.');
      await window.pflegerp.backupPromptResult('continue');
    } catch (error) {
      toast(error.message);
    }
  };
}

function renderUpdateBanner(update) {
  const sidebar = document.querySelector('#sidebar');
  const userBox = document.querySelector('#user-box');
  if (!sidebar || !userBox) return;
  let banner = document.querySelector('#update-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'update-banner';
    banner.className = 'update-banner';
    sidebar.insertBefore(banner, userBox);
  }
  const version = esc(update.version || '');
  if (update.status === 'downloading') {
    banner.innerHTML = `<strong>Update wird im Hintergrund heruntergeladen …</strong>
      <div class="update-version">(Version ${version})</div>
      <div class="update-progress">${esc(String(update.percent ?? 0))}%</div>`;
    return;
  }
  if (update.status === 'downloaded') {
    banner.innerHTML = `<strong>Update ist fertig heruntergeladen.</strong>
      <div class="update-version">(Version ${version})</div>
      <div>Bitte starte das Programm neu, um das Update zu installieren.</div>
      <div class="update-actions">
        <button class="primary small" id="update-restart">Neu starten &amp; installieren</button>
        <button class="secondary small" id="update-later">Später</button>
      </div>`;
    banner.querySelector('#update-restart').onclick = () => window.pflegerp?.installUpdate();
    banner.querySelector('#update-later').onclick = () => banner.remove();
    return;
  }
  if (update.variant === 'folder') {
    banner.innerHTML = `<strong>Neue Version verfügbar</strong>
      <div class="update-version">(Version ${version})</div>
      <div>Bitte lade die ZIP von der GitHub-Seite neu herunter, entpacke sie und starte das Programm neu.</div>
      <div class="update-actions">
        <button class="primary small" id="update-release">Zum neuesten Release</button>
        <button class="secondary small" id="update-later">Später</button>
      </div>`;
    banner.querySelector('#update-release').onclick = () =>
      openUpdateUrl(update.downloadUrl || 'https://github.com/diePrinznrolle/PflegERP');
    banner.querySelector('#update-later').onclick = () => banner.remove();
    return;
  }
  banner.innerHTML = `<strong>Update verfügbar</strong>
    <div class="update-version">(Version ${version})</div>
    <div class="update-actions">
      <button class="primary small" id="update-download">Update herunterladen</button>
      <button class="secondary small" id="update-later">Später</button>
    </div>`;
  banner.querySelector('#update-download').onclick = () => openUpdateUrl(update.downloadUrl);
  banner.querySelector('#update-later').onclick = () => banner.remove();
}

function openUpdateUrl(url) {
  if (window.pflegerp?.openExternal) {
    window.pflegerp.openExternal(url);
  } else {
    window.open(url, '_blank');
  }
}

/* ---------- Login / Shell ---------- */

function showLogin() {
  closeModal();
  document.querySelector('#app-view').classList.add('hidden');
  const loginView = document.querySelector('#login-view');
  loginView.classList.remove('hidden');
  loginView.querySelector('[name="serverUrl"]').value = state.serverUrl;
  const rememberInput = loginView.querySelector('[name="remember"]');
  if (rememberInput) rememberInput.checked = localStorage.getItem('pflegerp.rememberMe') !== 'false';
}

function showPasswordChangeRequired() {
  document.querySelector('#nav').innerHTML = '';
  document.querySelector('#user-box').innerHTML = '';
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Passwort ändern</h2></div>
    <p>Bei deinem ersten Login musst du ein eigenes Passwort setzen, bevor du PflegERP verwenden kannst.</p>
    <form id="required-password-form" style="max-width:420px">
      <label>Aktuelles Passwort<input name="current_password" type="password" required /></label>
      <label>Neues Passwort<input name="new_password" type="password" required minlength="8" /></label>
      <label>Neues Passwort wiederholen<input name="confirm_password" type="password" required /></label>
      <p class="error" id="required-password-error"></p>
      <button type="submit" class="primary">Passwort ändern</button>
    </form>`;
  const form = document.querySelector('#required-password-form');
  form.onsubmit = async (event) => {
    event.preventDefault();
    const errorEl = document.querySelector('#required-password-error');
    errorEl.textContent = '';
    const currentPassword = form.current_password.value;
    const newPassword = form.new_password.value;
    if (newPassword.length < 8) {
      errorEl.textContent = 'Neues Passwort muss mindestens 8 Zeichen haben.';
      return;
    }
    if (newPassword !== form.confirm_password.value) {
      errorEl.textContent = 'Die neuen Passwörter stimmen nicht überein.';
      return;
    }
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: { current_password: currentPassword, new_password: newPassword },
      });
      state.user = { ...state.user, must_change_password: false };
      if (localStorage.getItem('pflegerp.rememberMe') === 'false') {
        sessionStorage.setItem('pflegerp.user', JSON.stringify(state.user));
      } else {
        localStorage.setItem('pflegerp.user', JSON.stringify(state.user));
      }
      toast('Passwort geändert. Du kannst jetzt PflegERP verwenden.');
      showApp();
    } catch (error) {
      errorEl.textContent = error.message;
    }
  };
}

function passwordStrength(password) {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return ['sehr schwach', 'schwach', 'mittel', 'gut', 'stark'][Math.min(score, 4)];
}

document.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.name !== 'new_password') return;
  const form = input.closest('form');
  let strength = form.querySelector('.password-strength');
  if (!strength) {
    strength = document.createElement('div');
    strength.className = 'password-strength subtitle';
    input.after(strength);
  }
  strength.textContent = input.value ? `Passwort-Stärke: ${passwordStrength(input.value)}` : '';
});

const APP_CHANGELOG = [
  'PDF-Vorschau für Rechnung, Mahnung, Bewohnerakte, Notfallkarte, Dienstplan und Wochenbericht',
  'Unternehmensdaten zentral in den Einstellungen; nur die Geschäftsführung kann sie ändern',
  'Kontakt- und Bankdaten automatisch in Rechnung und Mahnung',
  'Steuernummer oder USt-IdNr. als alternative Pflichtangabe',
];

function showWhatsNewIfNeeded() {
  if (localStorage.getItem('pflegerp.seenVersion') === APP_VERSION) return;
  const modal = document.querySelector('#modal');
  if (modal.classList.contains('visible')) return;
  localStorage.setItem('pflegerp.seenVersion', APP_VERSION);
  modal.innerHTML = `
    <div class="modal-box">
      <h2>Was ist neu in PflegERP ${esc(APP_VERSION)}?</h2>
      <ul>${APP_CHANGELOG.map((entry) => `<li>${esc(entry)}</li>`).join('')}</ul>
      <div class="form-actions"><button type="button" class="primary" id="modal-cancel">Verstanden</button></div>
    </div>`;
  modal.classList.add('visible');
  modal.querySelector('#modal-cancel').onclick = () => closeModal();
}

async function maybeConfigureBackupDir() {
  if (!window.pflegerp?.getVariant || !hasPermission('settings')) return;
  if (localStorage.getItem('pflegerp.backupDirConfigured') === 'true') return;
  const { variant } = await window.pflegerp.getVariant();
  if (variant !== 'folder') return;
  const modal = document.querySelector('#modal');
  modal.innerHTML = `
    <div class="modal-box">
      <h2>Backup-Speicherort</h2>
      <p>Bitte wähle einen Ordner <strong>außerhalb des Programmordners</strong> für deine Backups.</p>
      <label>Ordnerpfad<input id="backup-dir-input" type="text" readonly /></label>
      <div class="form-actions">
        <button type="button" class="secondary" id="backup-dir-select">Ordner auswählen</button>
        <button type="button" class="primary" id="backup-dir-save">Speichern</button>
        <button type="button" class="secondary" id="backup-dir-later">Später</button>
      </div>
    </div>`;
  modal.classList.add('visible');
  const input = modal.querySelector('#backup-dir-input');
  modal.querySelector('#backup-dir-select').onclick = async () => {
    const result = await window.pflegerp.selectDirectory();
    if (result.error) {
      toast(result.error);
      return;
    }
    if (!result.canceled) input.value = result.filePath;
  };
  modal.querySelector('#backup-dir-later').onclick = () => {
    localStorage.setItem('pflegerp.backupDirConfigured', 'true');
    closeModal();
  };
  modal.querySelector('#backup-dir-save').onclick = async () => {
    const dir = input.value.trim();
    if (!dir) {
      toast('Bitte wähle einen Ordner aus.');
      return;
    }
    try {
      await api('/api/settings/backup-dir', { method: 'PUT', body: { backup_dir: dir } });
      localStorage.setItem('pflegerp.backupDirConfigured', 'true');
      closeModal();
      toast('Backup-Speicherort gespeichert.');
    } catch (error) {
      toast(error.message);
    }
  };
}

async function showApp() {
  document.querySelector('#login-view').classList.add('hidden');
  document.querySelector('#app-view').classList.remove('hidden');
  if (state.token && state.user && !Array.isArray(state.user.permissions)) {
    try {
      const me = await api('/api/auth/me');
      state.user = me.user;
      localStorage.setItem('pflegerp.user', JSON.stringify(state.user));
      sessionStorage.setItem('pflegerp.user', JSON.stringify(state.user));
    } catch {
      logout();
      return;
    }
  }
  if (state.user?.must_change_password) {
    showPasswordChangeRequired();
    return;
  }
  renderNav();
  navigate('dashboard');
  checkForUpdates();
  await maybeConfigureBackupDir().catch(() => {});
  if (!document.querySelector('#modal').classList.contains('visible')) showWhatsNewIfNeeded();
}

function logout() {
  closeModal();
  if (state.token) {
    api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  }
  state.token = '';
  state.user = null;
  localStorage.removeItem('pflegerp.token');
  localStorage.removeItem('pflegerp.user');
  sessionStorage.removeItem('pflegerp.token');
  sessionStorage.removeItem('pflegerp.user');
  localStorage.setItem('pflegerp.rememberMe', 'false');
  showLogin();
}

const MODULES = [
  { id: 'dashboard', label: 'Dashboard', render: renderDashboard, permission: 'dashboard' },
  { id: 'messages', label: 'Nachrichten', render: renderMessages, permission: 'messages' },
  { id: 'notes', label: 'Notizblock', render: renderNotes, permission: 'notes' },
  { id: 'residents', label: 'Patientenakte', render: renderResidents, permission: 'residents' },
  { id: 'visitors', label: 'Besucherprotokoll', render: renderVisitors, permission: 'visitors' },
  { id: 'activities', label: 'Aktivitäten', render: renderActivities, permission: 'activities' },
  { id: 'staff', label: 'Personal', render: renderStaff, permission: 'staff' },
  { id: 'shifts', label: 'Dienstplan', render: renderShifts, permission: 'staff' },
  { id: 'documentation', label: 'Dokumentation', render: renderDocumentation, permission: 'documentation' },
  { id: 'templates', label: 'Vorlagen', render: renderTemplates, permission: 'documentation' },
  { id: 'tasks', label: 'Aufgaben', render: renderTasks, permission: 'tasks' },
  { id: 'attachments', label: 'Anhänge', render: renderAttachments, permission: 'residents' },
  { id: 'notifications', label: 'Benachrichtigungen', render: renderNotifications, permission: 'dashboard' },
  { id: 'invoices', label: 'Abrechnung', render: renderInvoices, permission: 'invoices' },
  { id: 'reports', label: 'Berichte', render: renderReports, permission: 'reports' },
  { id: 'assets', label: 'Schlüssel & Zubehör', render: renderAssets, permission: 'assets' },
  { id: 'qm', label: 'Qualitätsmanagement', render: renderQM, permission: 'qm' },
  { id: 'users', label: 'Benutzer & Rechte', render: renderUsers, permission: 'users' },
  { id: 'audit', label: 'Protokolle', render: renderAudit, permission: 'audit' },
  { id: 'settings', label: 'Einstellungen', render: renderSettings },
];

let currentView = 'dashboard';

const NAV_CATEGORIES = [
  { id: 'overview', label: 'Übersicht', modules: ['dashboard', 'tasks', 'notifications', 'messages', 'notes'] },
  { id: 'care', label: 'Patienten & Pflege', modules: ['residents', 'visitors', 'activities', 'documentation', 'templates', 'attachments'] },
  { id: 'staff', label: 'Personal & Planung', modules: ['staff', 'shifts'] },
  { id: 'management', label: 'Verwaltung & Finanzen', modules: ['invoices', 'reports', 'assets'] },
  { id: 'quality', label: 'Qualität & System', modules: ['qm', 'users', 'audit'] },
];

function hasPermission(permission) {
  return state.user?.role === 'GESCHAEFTSFUEHRUNG' || Boolean(state.user?.permissions?.includes(permission));
}

function isModuleVisible(mod) {
  if (mod.roles && !mod.roles.includes(state.user?.role)) return false;
  if (mod.permission && !hasPermission(mod.permission)) return false;
  return true;
}

let expandedCategoryId = null;
let expandedCategoryInitialized = false;

function getExpandedCategories() {
  if (!expandedCategoryInitialized) {
    const cat = NAV_CATEGORIES.find((category) => category.modules.includes(currentView));
    expandedCategoryId = cat ? cat.id : null;
    expandedCategoryInitialized = true;
  }
  return expandedCategoryId ? { [expandedCategoryId]: true } : {};
}

function toggleCategory(id) {
  const expanded = getExpandedCategories();
  expandedCategoryId = expanded[id] ? null : id;
  expandedCategoryInitialized = true;
  renderNav();
}

function renderNav() {
  const nav = document.querySelector('#nav');
  nav.innerHTML = '';
  const expanded = getExpandedCategories();
  for (const cat of NAV_CATEGORIES) {
    const mods = cat.modules
      .map((id) => MODULES.find((m) => m.id === id))
      .filter((m) => m && isModuleVisible(m));
    if (mods.length === 0) continue;
    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'nav-category';
    header.innerHTML = `<span class="nav-category-label">${esc(cat.label)}</span><span class="nav-arrow">${expanded[cat.id] ? '▼' : '▶'}</span>`;
    header.onclick = () => toggleCategory(cat.id);
    nav.appendChild(header);
    const list = document.createElement('div');
    list.className = 'nav-category-items';
    if (!expanded[cat.id]) list.classList.add('hidden');
    for (const mod of mods) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-subitem';
      btn.textContent = mod.label;
      btn.dataset.view = mod.id;
      if (currentView === mod.id) btn.classList.add('active');
      btn.onclick = () => navigate(mod.id);
      list.appendChild(btn);
    }
    nav.appendChild(list);
  }
  const settingsMod = MODULES.find((m) => m.id === 'settings');
  if (settingsMod && isModuleVisible(settingsMod)) {
    const separator = document.createElement('div');
    separator.className = 'nav-separator';
    nav.appendChild(separator);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-settings';
    btn.textContent = 'Einstellungen';
    btn.dataset.view = 'settings';
    if (currentView === 'settings') btn.classList.add('active');
    btn.onclick = () => navigate('settings');
    nav.appendChild(btn);
  }
  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'nav-settings';
  themeBtn.textContent = document.body.dataset.theme === 'dark' ? 'Hellmodus ⇄' : 'Dunkelmodus ⇄';
  themeBtn.onclick = () => {
    applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark');
    renderNav();
  };
  nav.appendChild(themeBtn);
  const roleLabel = ROLE_LABELS[state.user?.role] || state.user?.role;
  const showRole = roleLabel && roleLabel !== state.user?.name;
  document.querySelector('#user-box').innerHTML = `
    <div><strong>${esc(state.user?.name)}</strong></div>
    ${showRole ? `<div>${esc(roleLabel)}</div>` : ''}
    <div class="version-corner">Version ${esc(APP_VERSION)}</div>
    <button class="secondary small" id="logout-btn" style="margin-top:0.5rem">Abmelden</button>`;
  document.querySelector('#logout-btn').onclick = logout;
}

async function navigate(view) {
  closeModal();
  const requested = MODULES.find((m) => m.id === view);
  const mod = requested && isModuleVisible(requested) ? requested : MODULES.find((m) => isModuleVisible(m));
  if (!mod) {
    document.querySelector('#content').innerHTML = '<p class="error">Kein Modul für diese Rolle verfügbar.</p>';
    return;
  }
  currentView = mod.id;
  const cat = NAV_CATEGORIES.find((category) => category.modules.includes(mod.id));
  if (cat) {
    expandedCategoryId = cat.id;
    expandedCategoryInitialized = true;
  }
  renderNav();
  try {
    await mod.render();
  } catch (error) {
    document.querySelector('#content').innerHTML = `<p class="error">${esc(error.message)}</p>`;
  }
}

document.querySelector('#login-form').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.target;
  const serverUrl = form.serverUrl.value.trim().replace(/\/+$/, '');
  const errorEl = document.querySelector('#login-error');
  errorEl.textContent = '';
  try {
    const res = await fetch(serverUrl + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: form.email.value, password: form.password.value }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Anmeldung fehlgeschlagen');
    state.serverUrl = serverUrl;
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('pflegerp.serverUrl', serverUrl);
    const remember = form.remember.checked;
    localStorage.setItem('pflegerp.rememberMe', remember ? 'true' : 'false');
    if (remember) {
      localStorage.setItem('pflegerp.token', data.token);
      localStorage.setItem('pflegerp.user', JSON.stringify(data.user));
      sessionStorage.removeItem('pflegerp.token');
      sessionStorage.removeItem('pflegerp.user');
    } else {
      sessionStorage.setItem('pflegerp.token', data.token);
      sessionStorage.setItem('pflegerp.user', JSON.stringify(data.user));
      localStorage.removeItem('pflegerp.token');
      localStorage.removeItem('pflegerp.user');
    }
    form.password.value = '';
    showApp();
  } catch (error) {
    errorEl.textContent = error.message;
  }
};

/* ---------- Dashboard ---------- */

async function renderDashboard() {
  const [d, birthdays] = await Promise.all([api('/api/dashboard'), api('/api/dashboard/birthdays')]);
  const card = (labelText, value) =>
    `<div class="card"><div class="value">${esc(value)}</div><div class="label">${esc(labelText)}</div></div>`;
  const statusCard = (labelText, count) =>
    `<div class="card"><div class="value"><span class="badge ${count ? 'cancel' : 'done'}">${esc(count)}</span></div><div class="label">${esc(labelText)}</div></div>`;
  const isManagement = state.user?.role === 'GESCHAEFTSFUEHRUNG';
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Dashboard</h2></div>
    <div class="cards">
      ${card('Patienten aktiv', d.residents.count)}
      ${card('Mitarbeiter aktiv', d.staff.count)}
      ${card('Schichten heute', d.shiftsToday.count)}
      ${isManagement ? card('Offene Rechnungen', d.openInvoices.count) : ''}
      ${isManagement ? card('Offener Rechnungsbetrag', euro(d.openInvoices.amount_open)) : ''}
      ${card('Offene QM-Ziele', d.openGoals.count)}
      ${statusCard('Fällige Aufgaben', d.openTasks?.count ?? 0)}
      ${isManagement ? statusCard('Überfällige Rechnungen', d.overdueInvoices?.count ?? 0) : ''}
    </div>
    <h3>Geburtstage &amp; Jubiläen (nächste 30 Tage)</h3>
    ${tableHTML(
      [
        { label: 'Art', render: (row) => esc(row.type) },
        { label: 'Name', render: (row) => esc(row.name) },
        { label: 'In', render: (row) => esc(row.days === 0 ? 'heute' : `in ${row.days} Tagen`) },
      ],
      birthdays,
      'Keine anstehenden Geburtstage oder Jubiläen.',
    )}
    <h3>Letzte Dokumentation</h3>
    ${tableHTML(
      [
        { label: 'Datum', render: (r) => formatDate(r.entry_date) },
        { label: 'Bewohner/in', render: (r) => esc(`${r.last_name}, ${r.first_name}`) },
        { label: 'Kategorie', render: (r) => esc(label(CATEGORY_LABELS, r.category)) },
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Autor', render: (r) => esc(r.author_name || '–') },
      ],
      d.recentDocumentation,
      'Noch keine Dokumentationseinträge.',
    )}`;
}

/* ---------- Bewohnerakte ---------- */

const residentFields = [
  { name: 'first_name', label: 'Vorname', required: true },
  { name: 'last_name', label: 'Nachname', required: true },
  { name: 'birth_date', label: 'Geburtsdatum', type: 'date' },
  { name: 'phone', label: 'Telefon' },
  { name: 'address', label: 'Adresse' },
  { name: 'diagnosis', label: 'Diagnose' },
  { name: 'emergency_contact_name', label: 'Notfallkontakt (Name)' },
  { name: 'emergency_contact_phone', label: 'Notfallkontakt (Telefon)' },
  { name: 'emergency_notes', label: 'Notfallhinweise', type: 'textarea' },
  { name: 'allergies', label: 'Allergien (oder „keine“)' },
  { name: 'admission_date', label: 'Aufnahmedatum', type: 'date' },
  { name: 'active', label: 'Aktiv', type: 'checkbox' },
  { name: 'notes', label: 'Notizen', type: 'textarea' },
];

const HISTORY_LABELS = {
  CREATED: 'Bewohner/in angelegt',
  UPDATED: 'Stammdaten bearbeitet',
  ARCHIVED: 'Archiviert',
  UNARCHIVED: 'Wiederhergestellt',
  DELETED: 'Endgültig gelöscht',
  TRASHED: 'In den Papierkorb verschoben',
  RESTORED: 'Aus dem Papierkorb wiederhergestellt',
  VITAL_CREATED: 'Vitalwerte erfasst',
  VITAL_UPDATED: 'Vitalwerte bearbeitet',
  VITAL_DELETED: 'Vitalwerte gelöscht',
  DOCUMENTATION_CREATED: 'Dokumentation erstellt',
  DOCUMENTATION_UPDATED: 'Dokumentation bearbeitet',
  DOCUMENTATION_DELETED: 'Dokumentation gelöscht',
};

let residentsShowArchived = false;
let residentsShowTrash = false;

async function renderResidents() {
  const rows = await api(
    residentsShowTrash
      ? '/api/residents?trashed=true'
      : residentsShowArchived
        ? '/api/residents?archived=true'
        : '/api/residents',
  );
  const isGF = state.user?.role === 'GESCHAEFTSFUEHRUNG';
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Patientenakte</h2><div>${!residentsShowTrash ? '<button class="secondary" id="btn-export">CSV-Export</button> <button class="secondary" id="btn-import">CSV-Import</button> ' : ''} ${isGF && !residentsShowTrash ? '<button class="secondary" id="btn-bulk-archive">Ausgewählte archivieren</button> ' : ''} ${!residentsShowTrash ? `<button class="secondary" id="btn-archived">${residentsShowArchived ? 'Aktive anzeigen' : 'Archivierte anzeigen'}</button> ` : ''}<button class="secondary" id="btn-trash">${residentsShowTrash ? 'Aktive anzeigen' : 'Papierkorb'}</button> ${!residentsShowTrash ? '<button class="primary" id="btn-add">+ Neuer Patient</button>' : ''}</div></div>
    ${tableHTML(
      [
        {
          label: '',
          render: (r) => (isGF && !residentsShowTrash ? `<input type="checkbox" class="resident-select" data-id="${r.id}" aria-label="Auswählen" />` : ''),
        },
        { label: 'Name', render: (r) => esc(`${r.last_name}, ${r.first_name}`) },
        { label: 'Geburtsdatum', render: (r) => formatDate(r.birth_date) },
        { label: 'Diagnose', render: (r) => esc(r.diagnosis || '–') },
        { label: 'Telefon', render: (r) => esc(r.phone || '–') },
        { label: 'Notfallkontakt', render: (r) => esc(r.emergency_contact_name ? `${r.emergency_contact_name} (${r.emergency_contact_phone || 'o. Tel.'})` : '–') },
        { label: 'Status', render: (r) => (r.archived_at ? '<span class="badge cancel">Archiviert</span>' : r.active ? '<span class="badge done">Aktiv</span>' : '<span class="badge cancel">Inaktiv</span>') },
        {
          label: '',
          className: 'actions',
          render: (r) => {
            if (residentsShowTrash) {
              return isGF
                ? `<button class="secondary small extra" data-id="${r.id}" data-action="restore">Wiederherstellen</button>`
                : '';
            }
            const archiveAction = isGF
              ? `<button class="secondary small extra" data-id="${r.id}" data-action="${r.archived_at ? 'unarchive' : 'archive'}">${r.archived_at ? 'Wiederherstellen' : 'Archivieren'}</button>`
              : '';
            const detailAction = `<button class="secondary small extra" data-id="${r.id}">Akte</button>`;
            return actionsHTML(r.id, { remove: isGF, extra: detailAction + archiveAction });
          },
        },
      ],
      rows,
    )}`;
  const exportBtn = document.querySelector('#btn-export');
  if (exportBtn) {
    exportBtn.onclick = async () => {
      try {
        const csv = await fetchText('/api/export/residents.csv');
        await saveTextFile('bewohner.csv', csv);
      } catch (error) {
        toast(error.message);
      }
    };
  }
  const archivedBtn = document.querySelector('#btn-archived');
  if (archivedBtn) {
    archivedBtn.onclick = () => {
      residentsShowTrash = false;
      residentsShowArchived = !residentsShowArchived;
      navigate('residents');
    };
  }
  const trashBtn = document.querySelector('#btn-trash');
  if (trashBtn) {
    trashBtn.onclick = () => {
      residentsShowArchived = false;
      residentsShowTrash = !residentsShowTrash;
      navigate('residents');
    };
  }
  const bulkArchiveBtn = document.querySelector('#btn-bulk-archive');
  if (bulkArchiveBtn) {
    bulkArchiveBtn.onclick = async () => {
      const ids = [...document.querySelectorAll('.resident-select:checked')].map((input) => Number(input.dataset.id));
      if (!ids.length) {
        toast('Bitte zuerst Bewohner auswählen.');
        return;
      }
      try {
        await Promise.all(ids.map((id) => api(`/api/residents/${id}/archive`, { method: 'POST' })));
        toast(`${ids.length} Bewohner archiviert.`);
        navigate('residents');
      } catch (error) {
        toast(error.message);
      }
    };
  }
  const importBtn = document.querySelector('#btn-import');
  if (importBtn) importBtn.onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const csv = await file.text();
      try {
        const preview = await api('/api/import/residents/preview', { method: 'POST', body: { csv } });
        showImportPreview(csv, preview);
      } catch (error) {
        toast(error.message);
      }
    };
    input.click();
  };
  const addBtn = document.querySelector('#btn-add');
  if (addBtn) {
    addBtn.onclick = () =>
      formModal('Neuer Bewohner', residentFields, { active: true }, async (data) => {
        const result = await api('/api/residents', { method: 'POST', body: data });
        toast(result.warning || 'Bewohner/in angelegt.');
        navigate('residents');
      });
  }
  bindActions(rows, {
    onEdit: (row) =>
      formModal('Bewohner/in bearbeiten', residentFields, row, async (data) => {
        await api(`/api/residents/${row.id}`, { method: 'PUT', body: data });
        toast('Änderungen gespeichert.');
        navigate('residents');
      }),
    onDelete: (row) => api(`/api/residents/${row.id}`, { method: 'DELETE' }),
    onExtra: async (row, btn) => {
      if (btn.dataset.action === 'restore') {
        await api(`/api/residents/${row.id}/restore`, { method: 'POST' });
        toast('Bewohner/in aus dem Papierkorb wiederhergestellt.');
        navigate('residents');
        return;
      }
      if (btn.dataset.action === 'archive') {
        await api(`/api/residents/${row.id}/archive`, { method: 'POST' });
        toast('Bewohner/in archiviert.');
        navigate('residents');
        return;
      }
      if (btn.dataset.action === 'unarchive') {
        await api(`/api/residents/${row.id}/unarchive`, { method: 'POST' });
        toast('Bewohner/in wiederhergestellt.');
        navigate('residents');
        return;
      }
      showResidentDetail(row.id);
    },
    deleteConfirm: 'Bewohner/in wirklich endgültig löschen? Alle zugehörigen Daten werden dabei gelöscht. Archivieren ist die bessere Option, wenn die Daten erhalten bleiben sollen.',
  });
}

function showImportPreview(csv, preview, kind = 'residents') {
  const modal = document.querySelector('#modal');
  modal.innerHTML = `
    <div class="modal-box">
      <h2>${kind === 'staff' ? 'Personal importieren' : 'Bewohner importieren'}</h2>
      <p><strong>${preview.rows.length}</strong> gültige Zeilen werden importiert.</p>
      ${preview.errors.length ? `<div class="error"><strong>Hinweise:</strong><ul>${preview.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      <div class="form-actions">
        <button class="primary" id="import-confirm" ${preview.rows.length === 0 ? 'disabled' : ''}>Importieren</button>
        <button class="secondary" id="modal-cancel">Abbrechen</button>
      </div>
    </div>`;
  modal.classList.add('visible');
  modal.querySelector('#modal-cancel').onclick = () => closeModal();
  const confirmBtn = modal.querySelector('#import-confirm');
  if (confirmBtn) {
    confirmBtn.onclick = async () => {
      try {
        const result = await api(`/api/import/${kind}/confirm`, { method: 'POST', body: { csv } });
        closeModal();
        toast(`${result.imported} Einträge importiert.${result.errors.length ? ` ${result.errors.length} Hinweis(se).` : ''}`);
        navigate(kind === 'staff' ? 'staff' : 'residents');
      } catch (error) {
        toast(error.message);
      }
    };
  }
}

async function showResidentDetail(id) {
  const residents = await api('/api/residents?resident_id=' + id);
  const resident = residents[0];
  if (!resident) {
    toast('Bewohner/in nicht gefunden.');
    return;
  }
  const [vitals, entries, history, completeness, admission, customFields, discharge, stats] = await Promise.all([
    api('/api/vital-signs?resident_id=' + id),
    api('/api/documentation?resident_id=' + id),
    api(`/api/residents/${id}/history`),
    api(`/api/residents/${id}/completeness`),
    api(`/api/admission/${id}`),
    api(`/api/custom-fields?resident_id=${id}`),
    api(`/api/discharge/${id}`),
    api('/api/vital-signs/stats?resident_id=' + id),
  ]);
  document.querySelector('#content').innerHTML = `
    <div class="page-header">
      <h2>${esc(resident.last_name)}, ${esc(resident.first_name)}</h2>
      <div>
        <button class="secondary" id="btn-back">← Zurück</button>
        <button class="secondary" id="btn-print-resident">Vorschau / PDF</button>
        <button class="secondary" id="btn-emergency-card">Notfallkarte Vorschau</button>
        <button class="secondary" id="btn-export-resident">Gesamtexport</button>
        <button class="secondary" id="btn-vitals-export">Vitalwerte CSV</button>
        <button class="secondary" id="btn-documentation-export">Dokumentation CSV</button>
        <button class="secondary" id="btn-history-export">Historie CSV</button>
      </div>
    </div>
    <p class="subtitle">Geburtsdatum: ${esc(formatDate(resident.birth_date))}${resident.diagnosis ? ' · Diagnose: ' + esc(resident.diagnosis) : ''}</p>
    <div class="emergency-box">
      <h3>Notfalldaten</h3>
      <p><strong>Notfallkontakt:</strong> ${esc(resident.emergency_contact_name || '–')}</p>
      <p><strong>Notfalltelefon:</strong> ${esc(resident.emergency_contact_phone || '–')}</p>
      <p><strong>Allergien:</strong> ${esc(resident.allergies || '–')}</p>
      <p><strong>Notfallhinweise:</strong> ${esc(resident.emergency_notes || '–')}</p>
    </div>
    <div class="completeness ${completeness.complete ? 'ok' : 'missing'}">
      <strong>Aktenprüfung:</strong>
      ${completeness.complete ? 'Alle wichtigen Angaben sind vorhanden.' : 'Fehlt: ' + esc(completeness.missing.join(', '))}
    </div>
    <h3>Aufnahme-Checkliste</h3>
    <div id="admission-checklist">
      ${admission.map((item) => `<label class="checkbox-label"><input type="checkbox" class="admission-item" data-item="${esc(item.item)}" ${item.done ? 'checked' : ''} /> ${esc(item.item)}</label>`).join('')}
    </div>
    <h3>Zusatzfelder</h3>
    <div id="custom-fields">
      ${customFields
        .map(
          (field) => `<div class="item-row custom-field-row">
            <input class="custom-label" type="text" value="${esc(field.label)}" placeholder="Bezeichnung" />
            <input class="custom-value" type="text" value="${esc(field.value ?? '')}" placeholder="Wert" />
            <button type="button" class="danger small remove-custom-field">×</button>
          </div>`,
        )
        .join('')}
    </div>
    <button type="button" class="secondary small" id="btn-add-custom-field">+ Feld</button>
    <button type="button" class="secondary small" id="btn-save-custom-fields">Zusatzfelder speichern</button>
    <h3>Austritts-Checkliste</h3>
    <div id="discharge-checklist">
      ${discharge.map((item) => `<label class="checkbox-label"><input type="checkbox" class="discharge-item" data-item="${esc(item.item)}" ${item.done ? 'checked' : ''} /> ${esc(item.item)}</label>`).join('')}
    </div>
    <h3>Vitalwerte-Statistik</h3>
    ${vitalStatsTable(stats)}
    <h3>Vitalwerte</h3>
    <button class="primary small" id="btn-vital-add">+ Messung erfassen</button>
    <div id="vital-charts" style="margin-top:0.8rem"></div>
    ${tableHTML(
      [
        { label: 'Datum', render: (v) => formatDate(v.measured_at) },
        { label: 'Blutdruck', render: (v) => (v.blood_pressure_systolic && v.blood_pressure_diastolic ? `${v.blood_pressure_systolic}/${v.blood_pressure_diastolic}` : '–') },
        { label: 'Puls', render: (v) => v.pulse ?? '–' },
        { label: 'Temperatur', render: (v) => (v.temperature !== null ? `${v.temperature} °C` : '–') },
        { label: 'Gewicht', render: (v) => (v.weight !== null ? `${v.weight} kg` : '–') },
        { label: 'Hinweis', render: (v) => (v.flags?.length ? `<span class="badge cancel">${esc(v.flags.join('; '))}</span>` : '–') },
        { label: '', className: 'actions', render: (v) => actionsHTML(v.id, { edit: false, remove: true }) },
      ],
      vitals,
      'Noch keine Messwerte.',
    )}
    <h3 style="margin-top:1.5rem">Verlauf</h3>
    <div class="timeline">
      ${entries.length ? entries.map((e) => `
        <div class="timeline-item">
          <div class="timeline-date">${esc(formatDate(e.entry_date))} · ${esc(label(CATEGORY_LABELS, e.category))}</div>
          <strong>${esc(e.title)}</strong>
          <div>${esc(e.content)}</div>
        </div>`).join('') : '<p class="subtitle">Noch keine Dokumentationseinträge.</p>'}
    </div>
    <h3 style="margin-top:1.5rem">Änderungshistorie</h3>
    ${tableHTML(
      [
        { label: 'Zeitpunkt', render: (h) => esc(new Date(h.created_at).toLocaleString('de-DE')) },
        { label: 'Benutzer', render: (h) => esc(h.user_name || '–') },
        { label: 'Aktion', render: (h) => esc(label(HISTORY_LABELS, h.action)) },
        { label: 'Details', render: (h) => esc(h.details || '–') },
      ],
      history,
      'Noch keine Änderungen protokolliert.',
    )}`;
  document.querySelector('#btn-back').onclick = () => navigate('residents');
  document.querySelector('#btn-print-resident').onclick = async () => {
    try {
      const html = await fetchText(`/api/residents/${id}/print`);
      const filename = `Bewohnerakte_${resident.last_name}_${resident.first_name}.pdf`;
      showDocumentPreview(`Bewohnerakte ${resident.last_name}, ${resident.first_name}`, filename, html);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-export-resident').onclick = async () => {
    try {
      const json = await fetchText(`/api/residents/${id}/export`);
      await saveTextFile(`Bewohner_${resident.last_name}_${resident.first_name}_Export.json`, json);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-emergency-card').onclick = async () => {
    try {
      const html = await fetchText(`/api/residents/${id}/emergency-card`);
      const filename = `Notfallkarte_${resident.last_name}_${resident.first_name}.pdf`;
      showDocumentPreview(`Notfallkarte ${resident.last_name}, ${resident.first_name}`, filename, html);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-vitals-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/vital-signs.csv?resident_id=' + id);
      await saveTextFile(`Vitalwerte_${resident.last_name}_${resident.first_name}.csv`, csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-documentation-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/documentation.csv?resident_id=' + id);
      await saveTextFile(`Dokumentation_${resident.last_name}_${resident.first_name}.csv`, csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-history-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/history.csv?resident_id=' + id);
      await saveTextFile(`Aenderungshistorie_${resident.last_name}_${resident.first_name}.csv`, csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelectorAll('.admission-item').forEach((input) => {
    input.onchange = async () => {
      const items = [...document.querySelectorAll('.admission-item')].map((checkbox) => ({
        item: checkbox.dataset.item,
        done: checkbox.checked,
      }));
      try {
        await api(`/api/admission/${id}`, { method: 'PUT', body: { items } });
        toast('Aufnahme-Checkliste gespeichert.');
      } catch (error) {
        toast(error.message);
      }
    };
  });
  const customFieldsContainer = document.querySelector('#custom-fields');
  if (customFieldsContainer) {
    const bindCustomRemove = () => {
      customFieldsContainer.querySelectorAll('.remove-custom-field').forEach((btn) => {
        btn.onclick = () => btn.closest('.custom-field-row').remove();
      });
    };
    bindCustomRemove();
    document.querySelector('#btn-add-custom-field').onclick = () => {
      customFieldsContainer.insertAdjacentHTML(
        'beforeend',
        `<div class="item-row custom-field-row">
          <input class="custom-label" type="text" placeholder="Bezeichnung" />
          <input class="custom-value" type="text" placeholder="Wert" />
          <button type="button" class="danger small remove-custom-field">×</button>
        </div>`,
      );
      bindCustomRemove();
    };
    document.querySelector('#btn-save-custom-fields').onclick = async () => {
      const fields = [...customFieldsContainer.querySelectorAll('.custom-field-row')]
        .map((row) => ({
          label: row.querySelector('.custom-label').value.trim(),
          value: row.querySelector('.custom-value').value,
        }))
        .filter((field) => field.label);
      try {
        await api(`/api/custom-fields/${id}`, { method: 'PUT', body: { fields } });
        toast('Zusatzfelder gespeichert.');
        showResidentDetail(id);
      } catch (error) {
        toast(error.message);
      }
    };
  }
  document.querySelectorAll('.discharge-item').forEach((input) => {
    input.onchange = async () => {
      const items = [...document.querySelectorAll('.discharge-item')].map((checkbox) => ({
        item: checkbox.dataset.item,
        done: checkbox.checked,
      }));
      try {
        await api(`/api/discharge/${id}`, { method: 'PUT', body: { items } });
        toast('Austritts-Checkliste gespeichert.');
      } catch (error) {
        toast(error.message);
      }
    };
  });
  document.querySelector('#btn-vital-add').onclick = () => vitalFieldsModal(resident.id);
  renderVitalCharts(vitals);
  document.querySelectorAll('#content button.delete').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('Messung wirklich löschen?')) return;
      await api('/api/vital-signs/' + btn.dataset.id, { method: 'DELETE' });
      showResidentDetail(id);
    };
  });
}

function vitalChart(title, series) {
  const activeSeries = series.filter((s) => s.points.length > 0);
  if (activeSeries.length === 0) {
    return `<div class="chart-box"><div class="chart-title">${esc(title)}</div><p class="subtitle">Keine Daten.</p></div>`;
  }
  const allDates = [...new Set(activeSeries.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const values = activeSeries.flatMap((s) => s.points.map((p) => Number(p.value)));
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const width = 560;
  const height = 170;
  const padL = 42;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const x = (date) => {
    const i = allDates.indexOf(date);
    return padL + (allDates.length === 1 ? (width - padL - padR) / 2 : (i * (width - padL - padR)) / (allDates.length - 1));
  };
  const y = (value) => padT + (1 - (Number(value) - min) / (max - min)) * (height - padT - padB);
  const seriesSvg = activeSeries
    .map((s) => {
      const coords = s.points.map((p) => `${x(p.date)},${y(p.value)}`).join(' ');
      const circles = s.points
        .map((p) => `<circle class="chart-point" cx="${x(p.date)}" cy="${y(p.value)}" r="3"><title>${esc(formatDate(p.date))}: ${p.value}</title></circle>`)
        .join('');
      return `<polyline class="chart-line ${s.className || ''}" points="${coords}" />${circles}`;
    })
    .join('');
  return `<div class="chart-box">
    <div class="chart-title">${esc(title)}</div>
    <svg viewBox="0 0 ${width} ${height}" role="img">
      <line class="chart-axis" x1="${padL}" y1="${height - padB}" x2="${width - padR}" y2="${height - padB}" />
      <line class="chart-axis" x1="${padL}" y1="${padT}" x2="${padL}" y2="${height - padB}" />
      ${seriesSvg}
      <text class="chart-label" x="${padL}" y="${height - 6}">${esc(formatDate(allDates[0]))}</text>
      <text class="chart-label" x="${width - padR}" y="${height - 6}" text-anchor="end">${esc(formatDate(allDates[allDates.length - 1]))}</text>
      <text class="chart-label" x="4" y="${padT + 4}">${max}</text>
      <text class="chart-label" x="4" y="${height - padB}">${min}</text>
    </svg>
    ${activeSeries.length > 1 ? `<div class="subtitle">${activeSeries.map((s) => esc(s.label)).join(' · ')}</div>` : ''}
  </div>`;
}

function vitalStatsTable(stats) {
  const row = (labelText, stat) => [
    labelText,
    stat ? stat.count : '–',
    stat ? Number(stat.avg).toFixed(1) : '–',
    stat ? Number(stat.min).toFixed(1) : '–',
    stat ? Number(stat.max).toFixed(1) : '–',
  ];
  return tableHTML(
    ['Messgröße', 'Anzahl', 'Durchschnitt', 'Minimum', 'Maximum'],
    [
      row('Blutdruck systolisch', stats.systolic),
      row('Blutdruck diastolisch', stats.diastolic),
      row('Puls', stats.pulse),
      row('Temperatur', stats.temperature),
      row('Gewicht', stats.weight),
    ],
  );
}

function renderVitalCharts(vitals) {
  const byDate = (key) =>
    vitals
      .filter((v) => v[key] !== null && v[key] !== undefined)
      .map((v) => ({ date: String(v.measured_at).slice(0, 10), value: Number(v[key]) }))
      .sort((a, b) => a.date.localeCompare(b.date));
  const container = document.querySelector('#vital-charts');
  if (!container) return;
  container.innerHTML = [
    vitalChart('Blutdruck', [
      { label: 'Systolisch', className: '', points: byDate('blood_pressure_systolic') },
      { label: 'Diastolisch', className: 'second', points: byDate('blood_pressure_diastolic') },
    ]),
    vitalChart('Puls', [{ label: 'Puls', className: '', points: byDate('pulse') }]),
    vitalChart('Temperatur', [{ label: 'Temperatur', className: '', points: byDate('temperature') }]),
    vitalChart('Gewicht', [{ label: 'Gewicht', className: '', points: byDate('weight') }]),
  ].join('');
}

function vitalFieldsModal(residentId) {
  formModal(
    'Vitalwerte erfassen',
    [
      { name: 'measured_at', label: 'Datum', type: 'date', required: true },
      { name: 'blood_pressure_systolic', label: 'Blutdruck systolisch', type: 'number' },
      { name: 'blood_pressure_diastolic', label: 'Blutdruck diastolisch', type: 'number' },
      { name: 'pulse', label: 'Puls', type: 'number' },
      { name: 'temperature', label: 'Temperatur (°C)', type: 'number' },
      { name: 'weight', label: 'Gewicht (kg)', type: 'number' },
      { name: 'note', label: 'Notiz', type: 'textarea' },
    ],
    { measured_at: today() },
    async (data) => {
      await api('/api/vital-signs', { method: 'POST', body: { ...data, resident_id: residentId } });
      toast('Messung gespeichert.');
      showResidentDetail(residentId);
    },
  );
}

const ABSENCE_LABELS = { URLAUB: 'Urlaub', KRANK: 'Krankheit', FORTBILDUNG: 'Fortbildung', SONSTIGES: 'Sonstiges' };

/* ---------- Zusätzliche Module ---------- */

async function renderCrudModule(config) {
  const rows = await api(config.endpoint);
  const fields = typeof config.fields === 'function' ? await config.fields() : config.fields;
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>${esc(config.title)}</h2><button class="primary" id="btn-add">+ Neu</button></div>
    ${tableHTML(
      [
        ...config.columns,
        {
          label: '',
          className: 'actions',
          render: (row) => actionsHTML(row.id, { edit: config.edit !== false, remove: config.remove ? config.remove(row) : true }),
        },
      ],
      rows,
      config.emptyText || 'Keine Einträge vorhanden.',
    )}`;
  document.querySelector('#btn-add').onclick = () =>
    formModal(config.title, fields, config.initial || {}, async (data) => {
      await api(config.endpoint, { method: 'POST', body: data });
      toast('Eintrag angelegt.');
      navigate(config.view);
    });
  bindActions(rows, {
    onEdit:
      config.edit === false
        ? undefined
        : (row) =>
            formModal(config.title, fields, row, async (data) => {
              await api(`${config.endpoint}/${row.id}`, { method: 'PUT', body: data });
              toast('Änderungen gespeichert.');
              navigate(config.view);
            }),
    onDelete: (row) => api(`${config.endpoint}/${row.id}`, { method: 'DELETE' }),
  });
}

async function renderAssets() {
  return renderCrudModule({
    title: 'Schlüssel & Zubehör',
    view: 'assets',
    endpoint: '/api/assets',
    remove: () => state.user?.role === 'GESCHAEFTSFUEHRUNG',
    fields: async () => {
      const staff = await api('/api/staff');
      return [
        { name: 'name', label: 'Name', required: true },
        { name: 'type', label: 'Art' },
        {
          name: 'assigned_to_staff_id',
          label: 'Zugewiesen an',
          type: 'select',
          options: [
            { value: '', label: '– niemandem –' },
            ...staff.map((person) => ({ value: person.id, label: `${person.last_name}, ${person.first_name}` })),
          ],
        },
        { name: 'note', label: 'Notiz', type: 'textarea' },
      ];
    },
    columns: [
      { label: 'Name', render: (row) => esc(row.name) },
      { label: 'Art', render: (row) => esc(row.type || '–') },
      {
        label: 'Zugewiesen an',
        render: (row) => esc(row.staff_last_name ? `${row.staff_last_name}, ${row.staff_first_name}` : '–'),
      },
      { label: 'Notiz', render: (row) => esc(row.note || '–') },
    ],
  });
}

async function renderVisitors() {
  return renderCrudModule({
    title: 'Besucherprotokoll',
    view: 'visitors',
    endpoint: '/api/visitors',
    fields: async () => {
      const residents = await api('/api/residents');
      return [
        {
          name: 'resident_id',
          label: 'Bewohner/in',
          type: 'select',
          required: true,
          options: residents.map((resident) => ({ value: resident.id, label: `${resident.last_name}, ${resident.first_name}` })),
        },
        { name: 'visitor_name', label: 'Besucher/in', required: true },
        { name: 'visit_date', label: 'Datum', type: 'date', required: true },
        { name: 'purpose', label: 'Anlass' },
        { name: 'note', label: 'Notiz', type: 'textarea' },
      ];
    },
    columns: [
      { label: 'Datum', render: (row) => formatDate(row.visit_date) },
      { label: 'Bewohner/in', render: (row) => esc(`${row.resident_last_name}, ${row.resident_first_name}`) },
      { label: 'Besucher/in', render: (row) => esc(row.visitor_name) },
      { label: 'Anlass', render: (row) => esc(row.purpose || '–') },
      { label: 'Notiz', render: (row) => esc(row.note || '–') },
    ],
  });
}

async function renderActivities() {
  return renderCrudModule({
    title: 'Aktivitäten & Beschäftigung',
    view: 'activities',
    endpoint: '/api/activities',
    fields: [
      { name: 'title', label: 'Titel', required: true },
      { name: 'activity_date', label: 'Datum', type: 'date', required: true },
      { name: 'start_time', label: 'Von', type: 'time' },
      { name: 'end_time', label: 'Bis', type: 'time' },
      { name: 'location', label: 'Ort' },
      { name: 'note', label: 'Notiz', type: 'textarea' },
    ],
    initial: { activity_date: today() },
    columns: [
      { label: 'Datum', render: (row) => formatDate(row.activity_date) },
      { label: 'Titel', render: (row) => esc(row.title) },
      { label: 'Von', render: (row) => esc(row.start_time ? String(row.start_time).slice(0, 5) : '–') },
      { label: 'Bis', render: (row) => esc(row.end_time ? String(row.end_time).slice(0, 5) : '–') },
      { label: 'Ort', render: (row) => esc(row.location || '–') },
      { label: 'Notiz', render: (row) => esc(row.note || '–') },
    ],
  });
}

async function renderMessages() {
  return renderCrudModule({
    title: 'Interne Nachrichten',
    view: 'messages',
    endpoint: '/api/messages',
    edit: false,
    remove: (row) => row.sender_id === state.user?.id || state.user?.role === 'GESCHAEFTSFUEHRUNG',
    fields: async () => {
      const users = await api('/api/users');
      return [
        {
          name: 'recipient_id',
          label: 'Empfänger',
          type: 'select',
          required: true,
          options: users.map((user) => ({ value: user.id, label: user.name })),
        },
        { name: 'subject', label: 'Betreff', required: true },
        { name: 'body', label: 'Nachricht', type: 'textarea', required: true },
      ];
    },
    columns: [
      { label: 'Zeitpunkt', render: (row) => esc(new Date(row.created_at).toLocaleString('de-DE')) },
      { label: 'Absender', render: (row) => esc(row.sender_name || '–') },
      { label: 'Empfänger', render: (row) => esc(row.recipient_name || '–') },
      { label: 'Betreff', render: (row) => esc(row.subject) },
      { label: 'Nachricht', render: (row) => esc(row.body) },
    ],
  });
}

async function renderNotes() {
  return renderCrudModule({
    title: 'Persönlicher Notizblock',
    view: 'notes',
    endpoint: '/api/notes',
    fields: [
      { name: 'title', label: 'Titel', required: true },
      { name: 'content', label: 'Notiz', type: 'textarea', required: true },
    ],
    columns: [
      { label: 'Titel', render: (row) => esc(row.title) },
      { label: 'Notiz', render: (row) => esc(row.content) },
      { label: 'Geändert', render: (row) => esc(new Date(row.updated_at).toLocaleString('de-DE')) },
    ],
  });
}

/* ---------- Personal ---------- */

const staffFields = [
  { name: 'first_name', label: 'Vorname', required: true },
  { name: 'last_name', label: 'Nachname', required: true },
  { name: 'position', label: 'Position / Funktion' },
  { name: 'phone', label: 'Telefon' },
  { name: 'email', label: 'E-Mail' },
  { name: 'hire_date', label: 'Eintrittsdatum', type: 'date' },
  { name: 'vacation_days', label: 'Urlaubstage pro Jahr', type: 'number' },
  { name: 'active', label: 'Aktiv', type: 'checkbox' },
];

async function renderStaff() {
  const rows = await api('/api/staff');
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Personal</h2><div><button class="secondary" id="btn-staff-export">CSV-Export</button> <button class="secondary" id="btn-staff-import">CSV-Import</button> <button class="primary" id="btn-add">+ Neuer Mitarbeiter</button></div></div>
    ${tableHTML(
      [
        { label: 'Name', render: (r) => esc(`${r.last_name}, ${r.first_name}`) },
        { label: 'Position', render: (r) => esc(r.position || '–') },
        { label: 'Telefon', render: (r) => esc(r.phone || '–') },
        { label: 'E-Mail', render: (r) => esc(r.email || '–') },
        { label: 'Urlaubssaldo', render: (r) => esc(r.vacation_balance === undefined ? '–' : `${r.vacation_balance} Tage`) },
        { label: 'Status', render: (r) => (r.active ? '<span class="badge done">Aktiv</span>' : '<span class="badge cancel">Inaktiv</span>') },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id) },
      ],
      rows,
    )}`;
  document.querySelector('#btn-staff-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/staff.csv');
      await saveTextFile('personal.csv', csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-staff-import').onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const csv = await file.text();
      try {
        const preview = await api('/api/import/staff/preview', { method: 'POST', body: { csv } });
        showImportPreview(csv, preview, 'staff');
      } catch (error) {
        toast(error.message);
      }
    };
    input.click();
  };
  document.querySelector('#btn-add').onclick = () =>
    formModal('Neuer Mitarbeiter', staffFields, { active: true }, async (data) => {
      await api('/api/staff', { method: 'POST', body: data });
      toast('Mitarbeiter/in angelegt.');
      navigate('staff');
    });
  bindActions(rows, {
    onEdit: (row) =>
      formModal('Mitarbeiter/in bearbeiten', staffFields, row, async (data) => {
        await api(`/api/staff/${row.id}`, { method: 'PUT', body: data });
        toast('Änderungen gespeichert.');
        navigate('staff');
      }),
  });
  document.querySelector('#content').insertAdjacentHTML('beforeend', `
    <h3 style="margin-top:1.5rem">Abwesenheiten</h3>
    <button class="primary small" id="btn-absence-add">+ Abwesenheit erfassen</button>
    <div id="absences-list" style="margin-top:0.6rem"></div>`);
  const absences = await api('/api/absences');
  document.querySelector('#absences-list').innerHTML = tableHTML(
    [
      { label: 'Mitarbeiter/in', render: (a) => esc(`${a.staff_last_name}, ${a.staff_first_name}`) },
      { label: 'Art', render: (a) => esc(label(ABSENCE_LABELS, a.type)) },
      { label: 'Von', render: (a) => formatDate(a.start_date) },
      { label: 'Bis', render: (a) => formatDate(a.end_date) },
      { label: 'Notiz', render: (a) => esc(a.note || '–') },
      { label: '', className: 'actions', render: (a) => actionsHTML(a.id, { edit: false, remove: true }) },
    ],
    absences,
    'Noch keine Abwesenheiten.',
  );
  document.querySelector('#btn-absence-add').onclick = absenceFieldsModal;
  document.querySelectorAll('#absences-list button.delete').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('Abwesenheit wirklich löschen?')) return;
      await api('/api/absences/' + btn.dataset.id, { method: 'DELETE' });
      navigate('staff');
    };
  });
}

async function absenceFieldsModal() {
  const staff = await api('/api/staff');
  formModal(
    'Abwesenheit erfassen',
    [
      { name: 'staff_id', label: 'Mitarbeiter/in', type: 'select', required: true, options: staff.map((s) => ({ value: s.id, label: `${s.last_name}, ${s.first_name}` })) },
      { name: 'type', label: 'Art', type: 'select', required: true, options: Object.entries(ABSENCE_LABELS).map(([value, text]) => ({ value, label: text })) },
      { name: 'start_date', label: 'Von', type: 'date', required: true },
      { name: 'end_date', label: 'Bis', type: 'date', required: true },
      { name: 'note', label: 'Notiz', type: 'textarea' },
    ],
    { type: 'URLAUB' },
    async (data) => {
      await api('/api/absences', { method: 'POST', body: data });
      toast('Abwesenheit gespeichert.');
      navigate('staff');
    },
  );
}

/* ---------- Dienstplan ---------- */

async function shiftFields() {
  const staff = await api('/api/staff');
  return [
    {
      name: 'staff_id',
      label: 'Mitarbeiter/in',
      type: 'select',
      required: true,
      options: staff.map((s) => ({ value: s.id, label: `${s.last_name}, ${s.first_name}` })),
    },
    { name: 'shift_date', label: 'Von (Datum)', type: 'date', required: true },
    { name: 'end_date', label: 'Bis (Datum)', type: 'date', required: true },
    { name: 'start_time', label: 'Von (Uhrzeit)', type: 'time', required: true },
    { name: 'end_time', label: 'Bis (Uhrzeit)', type: 'time', required: true },
    {
      name: 'shift_type',
      label: 'Schichtart',
      type: 'select',
      options: Object.entries(SHIFT_LABELS).map(([value, text]) => ({ value, label: text })),
    },
    { name: 'note', label: 'Notiz' },
  ];
}

let shiftsMonth = new Date().toISOString().slice(0, 7);

function shiftPad(n) {
  return String(n).padStart(2, '0');
}

function shiftCoversDate(shift, date) {
  const start = String(shift.shift_date).slice(0, 10);
  const end = String(shift.end_date || shift.shift_date).slice(0, 10);
  return start <= date && end >= date;
}

async function renderShifts() {
  const [year, month] = shiftsMonth.split('-').map(Number);
  const firstDay = new Date(year, month - 1, 1);
  const lastDay = new Date(year, month, 0);
  const from = `${year}-${shiftPad(month)}-01`;
  const to = `${lastDay.getFullYear()}-${shiftPad(lastDay.getMonth() + 1)}-${shiftPad(lastDay.getDate())}`;
  const [rows, absences] = await Promise.all([
    api('/api/shifts?from=' + from + '&to=' + to),
    api('/api/absences?from=' + from + '&to=' + to),
  ]);
  const absenceByStaff = {};
  for (const a of absences) {
    (absenceByStaff[a.staff_id] = absenceByStaff[a.staff_id] || []).push({
      start: String(a.start_date).slice(0, 10),
      end: String(a.end_date).slice(0, 10),
    });
  }
  const isAbsent = (shift) => {
    const start = String(shift.shift_date).slice(0, 10);
    const end = String(shift.end_date || shift.shift_date).slice(0, 10);
    return (absenceByStaff[shift.staff_id] || []).some((a) => a.start <= end && a.end >= start);
  };
  const startWeekday = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();
  let calendarCells = '';
  for (let i = 0; i < startWeekday; i += 1) calendarCells += '<div></div>';
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateStr = `${year}-${shiftPad(month)}-${shiftPad(day)}`;
    const dayShifts = rows.filter((s) => shiftCoversDate(s, dateStr));
    calendarCells += `<div class="cal-day"><div class="cal-num">${day}</div>${dayShifts
      .map((s) => `<div class="cal-shift">${esc(s.staff_last_name)} ${esc(String(s.start_time).slice(0, 5))}${isAbsent(s) ? ' <span class="absence-conflict">!</span>' : ''}</div>`)
      .join('')}</div>`;
  }
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Dienstplan</h2><div><button class="secondary" id="btn-week">Wochenansicht</button> <button class="secondary" id="btn-copy-week">Vorlage Folgewoche</button> <button class="secondary" id="btn-print">Vorschau / PDF</button> <button class="secondary" id="btn-ics">Kalender exportieren (.ics)</button> <button class="secondary" id="btn-shifts-export">CSV-Export</button> <button class="primary" id="btn-add">+ Neue Schicht</button></div></div>
    <div class="page-header">
      <button class="secondary" id="cal-prev">«</button>
      <strong>${esc(firstDay.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }))}</strong>
      <button class="secondary" id="cal-next">»</button>
    </div>
    <div class="cal-grid">
      ${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => `<div class="cal-head">${d}</div>`).join('')}
      ${calendarCells}
    </div>
    ${tableHTML(
      [
        { label: 'Von Datum', render: (r) => formatDate(r.shift_date) },
        { label: 'Bis Datum', render: (r) => formatDate(r.end_date || r.shift_date) },
        { label: 'Mitarbeiter/in', render: (r) => esc(`${r.staff_last_name}, ${r.staff_first_name}`) + (isAbsent(r) ? ' <span class="badge cancel">Abwesend</span>' : '') },
        { label: 'Von Uhrzeit', render: (r) => esc(String(r.start_time).slice(0, 5)) },
        { label: 'Bis Uhrzeit', render: (r) => esc(String(r.end_time).slice(0, 5)) },
        { label: 'Schicht', render: (r) => esc(label(SHIFT_LABELS, r.shift_type)) },
        { label: 'Notiz', render: (r) => esc(r.note || '–') },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id, { remove: true }) },
      ],
      rows,
    )}
    <h3 style="margin-top:1.5rem">Abwesenheiten im Zeitraum</h3>
    ${tableHTML(
      [
        { label: 'Mitarbeiter/in', render: (a) => esc(`${a.staff_last_name}, ${a.staff_first_name}`) },
        { label: 'Art', render: (a) => esc(label(ABSENCE_LABELS, a.type)) },
        { label: 'Von', render: (a) => formatDate(a.start_date) },
        { label: 'Bis', render: (a) => formatDate(a.end_date) },
        { label: 'Notiz', render: (a) => esc(a.note || '–') },
        {
          label: '',
          className: 'actions',
          render: (a) => `<button class="secondary small absence-suggestion" data-id="${a.id}">Vertretung vorschlagen</button>`,
        },
      ],
      absences,
      'Keine Abwesenheiten im Zeitraum.',
    )}`;
  document.querySelectorAll('.absence-suggestion').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const suggestions = await api(`/api/absences/${btn.dataset.id}/substitutions`);
        const modal = document.querySelector('#modal');
        modal.innerHTML = `
          <div class="modal-box">
            <h2>Mögliche Vertretungen</h2>
            ${suggestions.length
              ? `<ul>${suggestions.map((person) => `<li>${esc(person.last_name)}, ${esc(person.first_name)}${person.position ? ` (${esc(person.position)})` : ''}</li>`).join('')}</ul>`
              : '<p>Keine passende Vertretung gefunden.</p>'}
            <div class="form-actions"><button type="button" class="secondary" id="modal-cancel">Schließen</button></div>
          </div>`;
        modal.classList.add('visible');
        modal.querySelector('#modal-cancel').onclick = () => closeModal();
      } catch (error) {
        toast(error.message);
      }
    };
  });
  document.querySelector('#btn-shifts-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/shifts.csv?from=' + from + '&to=' + to);
      await saveTextFile('dienstplan.csv', csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-week').onclick = renderShiftsWeek;
  document.querySelector('#btn-copy-week').onclick = () => {
    const date = new Date();
    const weekday = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() + (7 - weekday));
    formModal(
      'Dienstplan aus der Vorwoche übernehmen',
      [{ name: 'week_start', label: 'Start der Zielwoche (Montag)', type: 'date', required: true }],
      { week_start: date.toISOString().slice(0, 10) },
      async (data) => {
        const result = await api('/api/shifts/copy-week', { method: 'POST', body: data });
        toast(`${result.copied} Schichten aus der Vorwoche übernommen.`);
        navigate('shifts');
      },
    );
  };
  document.querySelector('#btn-print').onclick = async () => {
    try {
      const html = await fetchText(`/api/shifts/print?from=${from}&to=${to}`);
      showDocumentPreview(`Dienstplan ${from} bis ${to}`, `Dienstplan_${from}_${to}.pdf`, html);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-ics').onclick = async () => {
    try {
      const ics = await fetchText('/api/shifts/calendar.ics?from=' + from + '&to=' + to);
      await saveTextFile('dienstplan.ics', ics);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-add').onclick = () =>
    formModal('Neue Schicht', shiftFields, { shift_date: today(), end_date: today(), shift_type: 'FRUEH' }, async (data) => {
      await api('/api/shifts', { method: 'POST', body: data });
      toast('Schicht angelegt.');
      navigate('shifts');
    });
  bindActions(rows, {
    onEdit: (row) =>
      formModal('Schicht bearbeiten', shiftFields, { ...row, end_date: row.end_date || row.shift_date }, async (data) => {
        await api(`/api/shifts/${row.id}`, { method: 'PUT', body: data });
        toast('Änderungen gespeichert.');
        navigate('shifts');
      }),
    onDelete: (row) => api(`/api/shifts/${row.id}`, { method: 'DELETE' }),
  });
  document.querySelector('#cal-prev').onclick = () => {
    const d = new Date(year, month - 2, 1);
    shiftsMonth = `${d.getFullYear()}-${shiftPad(d.getMonth() + 1)}`;
    renderShifts();
  };
  document.querySelector('#cal-next').onclick = () => {
    const d = new Date(year, month, 1);
    shiftsMonth = `${d.getFullYear()}-${shiftPad(d.getMonth() + 1)}`;
    renderShifts();
  };
}

async function renderShiftsWeek() {
  const start = new Date();
  const weekday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - weekday);
  const pad = (value) => String(value).padStart(2, '0');
  const from = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const to = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
  const rows = await api('/api/shifts?from=' + from + '&to=' + to);
  const days = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(start);
    date.setDate(date.getDate() + index);
    days.push({
      date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
      label: date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }),
    });
  }
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Dienstplan – Wochenansicht</h2><button class="secondary" id="btn-month">Monatsansicht</button></div>
    <div class="cal-grid">
      ${days.map((day) => `<div class="cal-head">${esc(day.label)}</div>`).join('')}
      ${days
        .map((day) => {
          const dayShifts = rows.filter((shift) => shiftCoversDate(shift, day.date));
          return `<div class="cal-day"><div class="cal-num">${esc(day.label)}</div>${dayShifts
            .map((shift) => `<div class="cal-shift">${esc(shift.staff_last_name)} ${esc(String(shift.start_time).slice(0, 5))}–${esc(String(shift.end_time).slice(0, 5))}</div>`)
            .join('')}</div>`;
        })
        .join('')}
    </div>`;
  document.querySelector('#btn-month').onclick = () => renderShifts();
}

/* ---------- Dokumentation ---------- */

async function documentationFields(templates = []) {
  const residents = await api('/api/residents');
  return [
    {
      name: 'template',
      label: 'Vorlage (optional)',
      type: 'select',
      options: [
        { value: '', label: '– keine Vorlage –' },
        ...templates.map((t) => ({ value: t.id, label: t.title })),
      ],
    },
    {
      name: 'resident_id',
      label: 'Bewohner/in',
      type: 'select',
      required: true,
      options: residents.map((r) => ({ value: r.id, label: `${r.last_name}, ${r.first_name}` })),
    },
    { name: 'entry_date', label: 'Datum', type: 'date', required: true },
    {
      name: 'category',
      label: 'Kategorie',
      type: 'select',
      required: true,
      options: Object.entries(CATEGORY_LABELS).map(([value, text]) => ({ value, label: text })),
    },
    { name: 'title', label: 'Titel', required: true },
    { name: 'content', label: 'Eintrag', type: 'textarea', required: true },
  ];
}

function mountTemplateAutofill(form, templates) {
  const select = form.querySelector('[name="template"]');
  if (!select) return;
  select.onchange = () => {
    const tpl = templates.find((t) => String(t.id) === select.value);
    if (!tpl) return;
    form.querySelector('[name="category"]').value = tpl.category;
    form.querySelector('[name="title"]').value = tpl.title;
    form.querySelector('[name="content"]').value = tpl.content;
  };
}

async function renderDocumentation() {
  const [rows, templates] = await Promise.all([
    api('/api/documentation'),
    api('/api/documentation/templates').catch(() => []),
  ]);
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Pflegedokumentation</h2><button class="primary" id="btn-add">+ Neuer Eintrag</button></div>
    ${tableHTML(
      [
        { label: 'Datum', render: (r) => formatDate(r.entry_date) },
        { label: 'Bewohner/in', render: (r) => esc(`${r.resident_last_name}, ${r.resident_first_name}`) },
        { label: 'Kategorie', render: (r) => esc(label(CATEGORY_LABELS, r.category)) },
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Autor', render: (r) => esc(r.author_name || '–') },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id, { remove: true }) },
      ],
      rows,
    )}`;
  const addBtn = document.querySelector('#btn-add');
  if (addBtn) {
    addBtn.onclick = () =>
      formModal(
        'Neuer Dokumentationseintrag',
        () => documentationFields(templates),
        { entry_date: today(), category: 'PFLEGEVERLAUF' },
        async (data) => {
          delete data.template;
          await api('/api/documentation', { method: 'POST', body: data });
          toast('Eintrag gespeichert.');
          navigate('documentation');
        },
        { onMount: (form) => mountTemplateAutofill(form, templates) },
      );
  }
  bindActions(rows, {
    onEdit: (row) =>
      formModal('Eintrag bearbeiten', () => documentationFields(templates), row, async (data) => {
        delete data.template;
        await api(`/api/documentation/${row.id}`, { method: 'PUT', body: data });
        toast('Änderungen gespeichert.');
        navigate('documentation');
      }),
    onDelete: (row) => api(`/api/documentation/${row.id}`, { method: 'DELETE' }),
  });
}

/* ---------- Vorlagen verwalten ---------- */

async function renderTemplates() {
  const templates = await api('/api/documentation/templates');
  const fields = [
    {
      name: 'category',
      label: 'Kategorie',
      type: 'select',
      required: true,
      options: Object.entries(CATEGORY_LABELS).map(([value, text]) => ({ value, label: text })),
    },
    { name: 'title', label: 'Titel', required: true },
    { name: 'content', label: 'Inhalt', type: 'textarea', required: true },
  ];
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Dokumentationsvorlagen</h2><button class="primary" id="btn-add">+ Neue Vorlage</button></div>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Kategorie', render: (r) => esc(label(CATEGORY_LABELS, r.category)) },
        { label: 'Typ', render: (r) => (r.is_custom ? '<span class="badge open">Eigene</span>' : '<span class="badge">Standard</span>') },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id, { remove: r.is_custom }) },
      ],
      templates,
      'Keine Vorlagen vorhanden.',
    )}`;
  document.querySelector('#btn-add').onclick = () =>
    formModal('Neue Vorlage', fields, { category: 'PFLEGEVERLAUF' }, async (data) => {
      await api('/api/documentation/templates', { method: 'POST', body: data });
      toast('Vorlage angelegt.');
      navigate('templates');
    });
  bindActions(templates, {
    onEdit: (row) =>
      formModal('Vorlage bearbeiten', fields, row, async (data) => {
        await api(`/api/documentation/templates/${row.id}`, { method: 'PUT', body: data });
        toast('Vorlage gespeichert.');
        navigate('templates');
      }),
    onDelete: (row) => api(`/api/documentation/templates/${row.id}`, { method: 'DELETE' }),
  });
}

/* ---------- Erinnerungen & Aufgaben ---------- */

let taskSortField = 'due_date';
let taskSortDirection = 'asc';

function taskPriorityRank(priority) {
  return { NIEDRIG: 1, NORMAL: 2, HOCH: 3, DRINGEND: 4 }[priority] || 0;
}

function taskRepeatRank(repeat) {
  return { DAILY: 1, WEEKLY: 2, MONTHLY: 3, YEARLY: 4 }[repeat] || 0;
}

async function renderTasks() {
  const [rows, residents, users] = await Promise.all([api('/api/tasks'), api('/api/residents'), api('/api/users')]);
  const fields = [
    { name: 'title', label: 'Titel', required: true },
    {
      name: 'resident_id',
      label: 'Bewohner/in (optional)',
      type: 'select',
      options: [
        { value: '', label: '– keine Zuordnung –' },
        ...residents.map((r) => ({ value: r.id, label: `${r.last_name}, ${r.first_name}` })),
      ],
    },
    { name: 'due_date', label: 'Fällig am', type: 'date' },
    {
      name: 'priority',
      label: 'Priorität',
      type: 'select',
      required: true,
      options: Object.entries(PRIORITY_LABELS).map(([value, text]) => ({
        value,
        label: `${text} – ${PRIORITY_DESCRIPTIONS[value]}`,
      })),
    },
    {
      name: 'repeat_interval',
      label: 'Wiederholung',
      type: 'select',
      options: [
        { value: '', label: 'Keine' },
        ...Object.entries(REPEAT_LABELS).map(([value, text]) => ({ value, label: text })),
      ],
    },
    {
      name: 'assigned_to',
      label: 'Zugewiesen an',
      type: 'select',
      options: [
        { value: '', label: '– niemandem –' },
        ...users.map((user) => ({ value: user.id, label: user.name })),
      ],
    },
    { name: 'description', label: 'Beschreibung', type: 'textarea' },
    {
      name: 'status',
      label: 'Status',
      type: 'select',
      options: ['OFFEN', 'ERLEDIGT'].map((v) => ({ value: v, label: label(STATUS_LABELS, v) })),
    },
  ];
  const sortedRows = [...rows].sort((a, b) => {
    let result = 0;
    if (taskSortField === 'title') result = String(a.title).localeCompare(String(b.title), 'de', { sensitivity: 'base' });
    if (taskSortField === 'priority') result = taskPriorityRank(a.priority) - taskPriorityRank(b.priority);
    if (taskSortField === 'status') result = String(a.status).localeCompare(String(b.status));
    if (taskSortField === 'repeat_interval') result = taskRepeatRank(a.repeat_interval) - taskRepeatRank(b.repeat_interval);
    if (taskSortField === 'due_date') result = String(a.due_date || '').localeCompare(String(b.due_date || ''));
    if (result === 0) result = String(a.title).localeCompare(String(b.title), 'de');
    return taskSortDirection === 'asc' ? result : -result;
  });
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Erinnerungen &amp; Aufgaben</h2><button class="primary" id="btn-add">+ Neue Aufgabe</button></div>
    <div class="task-sort-controls">
      <label>Sortieren nach
        <select id="task-sort-field">
          <option value="title" ${taskSortField === 'title' ? 'selected' : ''}>Titel</option>
          <option value="priority" ${taskSortField === 'priority' ? 'selected' : ''}>Priorität</option>
          <option value="status" ${taskSortField === 'status' ? 'selected' : ''}>Status</option>
          <option value="repeat_interval" ${taskSortField === 'repeat_interval' ? 'selected' : ''}>Wiederholung</option>
          <option value="due_date" ${taskSortField === 'due_date' ? 'selected' : ''}>Fälligkeitsdatum</option>
        </select>
      </label>
      <label>Richtung
        <select id="task-sort-direction">
          <option value="asc" ${taskSortDirection === 'asc' ? 'selected' : ''}>Aufsteigend</option>
          <option value="desc" ${taskSortDirection === 'desc' ? 'selected' : ''}>Absteigend</option>
        </select>
      </label>
    </div>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Bewohner/in', render: (r) => esc(r.resident_last_name ? `${r.resident_last_name}, ${r.resident_first_name}` : '–') },
        { label: 'Zugewiesen an', render: (r) => esc(r.assignee_name || '–') },
        { label: 'Fällig am', render: (r) => formatDate(r.due_date) },
        {
          label: 'Priorität',
          render: (r) => `<select class="task-priority-select" data-id="${r.id}" aria-label="Priorität für ${esc(r.title)}">${Object.entries(PRIORITY_LABELS)
            .map(([value, text]) => `<option value="${value}" ${r.priority === value ? 'selected' : ''}>${esc(text)}</option>`)
            .join('')}</select>`,
        },
        { label: 'Wiederholung', render: (r) => esc(label(REPEAT_LABELS, r.repeat_interval)) },
        { label: 'Status', render: (r) => `<span class="badge ${r.status === 'ERLEDIGT' ? 'done' : 'open'}">${esc(label(STATUS_LABELS, r.status))}</span>` },
        {
          label: '',
          className: 'actions',
          render: (r) =>
            actionsHTML(r.id, {
              remove: true,
              extra: `<button class="secondary small extra" data-id="${r.id}">${r.status === 'ERLEDIGT' ? 'Wieder öffnen' : 'Erledigt'}</button>`,
            }),
        },
      ],
      sortedRows,
      'Keine Aufgaben vorhanden.',
    )}`;
  document.querySelector('#btn-add').onclick = () =>
    formModal('Neue Aufgabe', fields, { status: 'OFFEN', priority: 'NORMAL' }, async (data) => {
      await api('/api/tasks', { method: 'POST', body: data });
      toast('Aufgabe angelegt.');
      navigate('tasks');
    });
  document.querySelector('#task-sort-field').onchange = (event) => {
    taskSortField = event.target.value;
    renderTasks();
  };
  document.querySelector('#task-sort-direction').onchange = (event) => {
    taskSortDirection = event.target.value;
    renderTasks();
  };
  document.querySelectorAll('.task-priority-select').forEach((select) => {
    select.onchange = async () => {
      try {
        await api(`/api/tasks/${select.dataset.id}`, { method: 'PUT', body: { priority: select.value } });
        toast('Priorität geändert.');
        navigate('tasks');
      } catch (error) {
        toast(error.message);
      }
    };
  });
  bindActions(sortedRows, {
    onEdit: (row) =>
      formModal('Aufgabe bearbeiten', fields, row, async (data) => {
        await api(`/api/tasks/${row.id}`, { method: 'PUT', body: data });
        toast('Änderungen gespeichert.');
        navigate('tasks');
      }),
    onDelete: (row) => api(`/api/tasks/${row.id}`, { method: 'DELETE' }),
    onExtra: async (row) => {
      const result = await api(`/api/tasks/${row.id}`, {
        method: 'PUT',
        body: { status: row.status === 'ERLEDIGT' ? 'OFFEN' : 'ERLEDIGT' },
      });
      if (result.next_task_created) toast('Aufgabe erledigt. Die nächste Wiederholung wurde angelegt.');
      navigate('tasks');
    },
  });
}

/* ---------- Benachrichtigungen ---------- */

async function renderNotifications() {
  const d = await api('/api/notifications');
  const isGF = state.user?.role === 'GESCHAEFTSFUEHRUNG';
  const overdueInvoices = d.overdueInvoices || [];
  const card = (labelText, value) =>
    `<div class="card"><div class="value">${esc(value)}</div><div class="label">${esc(labelText)}</div></div>`;
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Benachrichtigungen</h2></div>
    <div class="cards">
      ${card('Fällige Aufgaben', d.dueTasks.length)}
      ${isGF ? card('Überfällige Rechnungen', overdueInvoices.length) : ''}
    </div>
    <h3>Fällige Aufgaben</h3>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Bewohner/in', render: (r) => esc(r.resident_last_name ? `${r.resident_last_name}, ${r.resident_first_name}` : '–') },
        { label: 'Fällig am', render: (r) => esc(r.due_date) },
      ],
      d.dueTasks,
      'Keine fälligen Aufgaben.',
    )}
    ${isGF ? `<h3 style="margin-top:1.5rem">Überfällige Rechnungen</h3>
    ${tableHTML(
      [
        { label: 'Rechnung', render: (r) => esc(r.invoice_number) },
        { label: 'Fällig am', render: (r) => esc(r.due_date) },
        { label: 'Brutto', render: (r) => euro(r.amount_gross) },
      ],
      overdueInvoices,
      'Keine überfälligen Rechnungen.',
    )}` : ''}`;
}

/* ---------- Dokumenten-Anhänge ---------- */

let attachmentsFilter = '';

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function saveBinaryFile(filename, base64) {
  if (window.pflegerp?.saveBinary) {
    const result = await window.pflegerp.saveBinary(filename, base64);
    if (result?.saved) toast('Datei gespeichert: ' + result.filePath);
    return;
  }
  const byteChars = atob(base64);
  const bytes = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);
  const blob = new Blob([bytes]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Datei heruntergeladen: ' + filename);
}

async function renderAttachments() {
  const [files, residents] = await Promise.all([
    api('/api/attachments' + (attachmentsFilter ? '?resident_id=' + attachmentsFilter : '')),
    api('/api/residents'),
  ]);
  const residentOptions = [
    { value: '', label: '– alle –' },
    ...residents.map((r) => ({ value: r.id, label: `${r.last_name}, ${r.first_name}` })),
  ];
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Dokumenten-Anhänge</h2><div>
      <select id="filter-resident" style="width:auto;margin-right:0.5rem">
        ${residentOptions
          .map((o) => `<option value="${o.value}" ${String(o.value) === String(attachmentsFilter) ? 'selected' : ''}>${esc(o.label)}</option>`)
          .join('')}
      </select>
      <button class="primary" id="btn-add">+ Datei hochladen</button></div></div>
    ${tableHTML(
      [
        { label: 'Dateiname', render: (r) => esc(r.file_name) },
        { label: 'Bewohner/in', render: (r) => esc(r.resident_last_name ? `${r.resident_last_name}, ${r.resident_first_name}` : '–') },
        { label: 'Typ', render: (r) => esc(r.file_type || '–') },
        { label: 'Größe', render: (r) => esc(`${Number(r.size || 0)} Bytes`) },
        { label: 'Hochgeladen', render: (r) => esc(new Date(r.created_at).toLocaleString('de-DE')) },
        {
          label: '',
          className: 'actions',
          render: (r) =>
            actionsHTML(r.id, {
              remove: true,
              extra: `<button class="secondary small extra" data-id="${r.id}" data-action="preview">Vorschau</button> <button class="secondary small extra" data-id="${r.id}" data-action="download">Download</button>`,
            }),
        },
      ],
      files,
      'Keine Anhänge vorhanden.',
    )}`;
  document.querySelector('#filter-resident').onchange = (event) => {
    attachmentsFilter = event.target.value;
    renderAttachments();
  };
  document.querySelector('#btn-add').onclick = () =>
    formModal(
      'Datei hochladen',
      [
        {
          name: 'resident_id',
          label: 'Bewohner/in',
          type: 'select',
          required: true,
          options: residents.map((r) => ({ value: r.id, label: `${r.last_name}, ${r.first_name}` })),
        },
      ],
      {},
      async (data, form) => {
        const fileInput = form.querySelector('#upload-file');
        const file = fileInput.files?.[0];
        if (!file) throw new Error('Bitte eine Datei auswählen.');
        const base64 = arrayBufferToBase64(await file.arrayBuffer());
        await api('/api/attachments', {
          method: 'POST',
          body: {
            resident_id: data.resident_id,
            file_name: file.name,
            file_type: file.type || 'application/octet-stream',
            content_base64: base64,
          },
        });
        toast('Datei hochgeladen.');
        navigate('attachments');
      },
      { extraHtml: '<label>Datei<input type="file" id="upload-file" required /></label>' },
    );
  bindActions(files, {
    onEdit: (row) =>
      formModal(
        'Datei umbenennen',
        [{ name: 'file_name', label: 'Dateiname', required: true }],
        row,
        async (data) => {
          await api(`/api/attachments/${row.id}`, { method: 'PUT', body: { file_name: data.file_name } });
          toast('Datei umbenannt.');
          navigate('attachments');
        },
      ),
    onDelete: (row) => api(`/api/attachments/${row.id}`, { method: 'DELETE' }),
    onExtra: async (row, btn) => {
      const action = btn.dataset.action === 'preview' ? 'preview' : 'download';
      const res = await fetch(state.serverUrl + `/api/attachments/${row.id}/${action}`, {
        headers: { Authorization: 'Bearer ' + state.token },
      });
      if (!res.ok) {
        toast('Download fehlgeschlagen.');
        return;
      }
      if (btn.dataset.action === 'preview') {
        const blob = await res.blob();
        const fileName = row.file_name.toLowerCase();
        const isImage = row.file_type?.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/.test(fileName);
        const isPdf = row.file_type === 'application/pdf' || fileName.endsWith('.pdf');
        const isText = row.file_type?.startsWith('text/') || /\.(txt|csv|md|json)$/.test(fileName);
        const textPreview = isText ? await blob.text() : '';
        const previewType = isPdf
          ? 'application/pdf'
          : isImage
            ? `image/${fileName.endsWith('.jpg') || fileName.endsWith('.jpeg') ? 'jpeg' : fileName.split('.').pop()}`
            : blob.type;
        const url = URL.createObjectURL(blob.type === previewType ? blob : new Blob([blob], { type: previewType }));
        const modal = document.querySelector('#modal');
        modal.innerHTML = `
          <div class="modal-box">
            <h2>${esc(row.file_name)}</h2>
            ${isImage ? `<img src="${url}" alt="${esc(row.file_name)}" style="max-width:100%" />` : isPdf ? `<iframe src="${url}" style="width:100%;height:60vh"></iframe>` : isText ? `<pre class="attachment-text-preview">${esc(textPreview)}</pre>` : '<p>Vorschau für diesen Dateityp nicht möglich.</p>'}
            <div class="form-actions"><button type="button" class="secondary" id="modal-cancel">Schließen</button></div>
          </div>`;
        modal.classList.add('visible');
        modal.querySelector('#modal-cancel').onclick = () => {
          closeModal();
          URL.revokeObjectURL(url);
        };
        return;
      }
      const base64 = arrayBufferToBase64(await res.arrayBuffer());
      await saveBinaryFile(row.file_name, base64);
    },
  });
}

/* ---------- Abrechnung ---------- */

const INVOICE_STATUSES = ['ENTWURF', 'OFFEN', 'BEZAHLT', 'STORNIERT'];

async function invoiceFields() {
  const residents = await api('/api/residents');
  return [
    {
      name: 'resident_id',
      label: 'Bewohner/in (optional)',
      type: 'select',
      options: [{ value: '', label: '– keine Zuordnung –' }, ...residents.map((r) => ({ value: r.id, label: `${r.last_name}, ${r.first_name}` }))],
    },
    { name: 'supplier_name', label: 'Leistender Unternehmer (automatisch)', required: true, readonly: true },
    { name: 'supplier_address', label: 'Anschrift des leistenden Unternehmers (automatisch)', type: 'textarea', required: true, readonly: true },
    { name: 'supplier_tax_id', label: 'Steuernummer (automatisch)', readonly: true },
    { name: 'supplier_vat_id', label: 'USt-IdNr. (automatisch)', readonly: true },
    { name: 'recipient_name', label: 'Leistungsempfänger (Name)' },
    { name: 'recipient_address', label: 'Anschrift des Leistungsempfängers', type: 'textarea' },
    { name: 'invoice_number', label: 'Rechnungsnummer (automatisch)', readonly: true },
    { name: 'issue_date', label: 'Ausstellungsdatum', type: 'date', required: true },
    { name: 'delivery_date', label: 'Tag der Lieferung oder Leistung', type: 'date', required: true },
    { name: 'due_date', label: 'Fälligkeitsdatum', type: 'date', required: true },
    {
      name: 'tax_rate',
      label: 'Steuersatz (%)',
      type: 'tax_rate',
      rates: ['0', '7', '19'],
    },
    {
      name: 'status',
      label: 'Status',
      type: 'select',
      options: INVOICE_STATUSES.map((value) => ({ value, label: label(STATUS_LABELS, value) })),
    },
    { name: 'notes', label: 'Notizen', type: 'textarea' },
  ];
}

function invoiceBadge(status) {
  const cls = status === 'BEZAHLT' ? 'done' : status === 'STORNIERT' ? 'cancel' : 'open';
  return `<span class="badge ${cls}">${esc(label(STATUS_LABELS, status))}</span>`;
}

async function renderInvoices() {
  const rows = await api('/api/invoices');
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Abrechnung &amp; Finanzen</h2><div><button class="secondary" id="btn-export">CSV-Export</button> <button class="secondary" id="btn-accounting-export">Buchhaltung CSV</button> <button class="primary" id="btn-add">+ Neue Rechnung</button></div></div>
    ${tableHTML(
      [
        { label: 'Rechnung', render: (r) => esc(r.invoice_number) },
        { label: 'Bewohner/in', render: (r) => esc(r.resident_last_name ? `${r.resident_last_name}, ${r.resident_first_name}` : '–') },
        { label: 'Ausgestellt', render: (r) => formatDate(r.issue_date) },
        { label: 'Fällig', render: (r) => formatDate(r.due_date) },
        { label: 'Status', render: (r) => invoiceBadge(r.status) },
        { label: 'Netto', render: (r) => euro(r.amount_net) },
        { label: 'Brutto', render: (r) => euro(r.amount_gross) },
        {
          label: '',
          className: 'actions',
          render: (r) =>
            actionsHTML(r.id, {
              extra: `
                <button class="secondary small extra" data-id="${r.id}" data-action="invoice-preview">Rechnung Vorschau</button>
                ${['OFFEN', 'BEZAHLT'].includes(r.status)
                  ? `<button class="secondary small extra" data-id="${r.id}" data-action="toggle-status">${r.status === 'BEZAHLT' ? 'Unbezahlt' : 'Bezahlt'}</button>`
                  : ''}
                ${r.status === 'OFFEN' ? `<button class="secondary small extra" data-id="${r.id}" data-action="dunning-preview">Mahnung Vorschau</button>` : ''}`,
            }),
        },
      ],
      rows,
    )}`;
  document.querySelector('#btn-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/invoices.csv');
      await saveTextFile('rechnungen.csv', csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-accounting-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/accounting.csv');
      await saveTextFile('buchhaltung.csv', csv);
    } catch (error) {
      toast(error.message);
    }
  };
  document.querySelector('#btn-add').onclick = async () => {
    try {
      const [next, defaults] = await Promise.all([
        api('/api/invoices/next-number'),
        api('/api/invoices/defaults').catch(() => ({})),
      ]);
      await formModal(
        'Neue Rechnung',
        invoiceFields,
        {
          invoice_number: next.invoice_number,
          issue_date: today(),
          delivery_date: today(),
          due_date: today(),
          tax_rate: 19,
          status: 'OFFEN',
          supplier_name: defaults.supplier_name || '',
          supplier_address: defaults.supplier_address || '',
          supplier_tax_id: defaults.supplier_tax_id || '',
          supplier_vat_id: defaults.supplier_vat_id || '',
        },
        async (data, form) => {
          if (data.tax_rate === null) data.tax_rate = 19;
          await api('/api/invoices', { method: 'POST', body: { ...data, legal_required: true, items: collectInvoiceItems(form) } });
          toast('Rechnung angelegt.');
          navigate('invoices');
        },
        {
          extraHtml: invoiceItemsHtml([]),
          onMount: (form) => mountItemsEditor(form, 'invoice', emptyInvoiceRow),
        },
      );
    } catch (error) {
      toast(error.message);
    }
  };
  bindActions(rows, {
    onEdit: async (row) => {
      const [detail, defaults] = await Promise.all([
        api(`/api/invoices/${row.id}`),
        api('/api/invoices/defaults').catch(() => ({})),
      ]);
      formModal(
        `Rechnung ${row.invoice_number}`,
        invoiceFields,
        {
          ...detail,
          delivery_date: detail.delivery_date || detail.issue_date || '',
          supplier_name: detail.supplier_name || defaults.supplier_name || '',
          supplier_address: detail.supplier_address || defaults.supplier_address || '',
          supplier_tax_id: detail.supplier_tax_id || defaults.supplier_tax_id || '',
          supplier_vat_id: detail.supplier_vat_id || defaults.supplier_vat_id || '',
        },
        async (data, form) => {
          if (data.tax_rate === null) data.tax_rate = 19;
          await api(`/api/invoices/${row.id}`, { method: 'PUT', body: { ...data, legal_required: true, items: collectInvoiceItems(form) } });
          toast('Änderungen gespeichert.');
          navigate('invoices');
        },
        {
          extraHtml: invoiceItemsHtml(detail.items),
          onMount: (form) => mountItemsEditor(form, 'invoice', emptyInvoiceRow),
        },
      );
    },
    onExtra: async (row, btn) => {
      if (['invoice-preview', 'dunning-preview'].includes(btn.dataset.action)) {
        const dunning = btn.dataset.action === 'dunning-preview';
        try {
          const html = await fetchText(`/api/invoices/${row.id}/${dunning ? 'dunning' : 'pdf'}`);
          const title = `${dunning ? 'Mahnung' : 'Rechnung'} ${row.invoice_number}`;
          showDocumentPreview(title, `${title.replace(' ', '_')}.pdf`, html);
        } catch (error) {
          toast(error.message);
        }
        return;
      }
      const status = row.status === 'BEZAHLT' ? 'OFFEN' : 'BEZAHLT';
      await api(`/api/invoices/${row.id}`, { method: 'PUT', body: { status } });
      toast(status === 'BEZAHLT' ? 'Rechnung als bezahlt markiert.' : 'Rechnung als unbezahlt markiert.');
      navigate('invoices');
    },
  });
}

function barChart(title, rows, getLabel, getValue) {
  if (!rows.length) return `<div class="chart-box"><div class="chart-title">${esc(title)}</div><p class="subtitle">Keine Daten.</p></div>`;
  const max = Math.max(1, ...rows.map((row) => Number(getValue(row)) || 0));
  const rowHeight = 32;
  const height = rows.length * rowHeight + 10;
  const bars = rows
    .map((row, index) => {
      const value = Number(getValue(row)) || 0;
      const width = Math.max(2, (value / max) * 240);
      const y = index * rowHeight + 18;
      return `<text class="chart-label" x="0" y="${y + 12}">${esc(getLabel(row))}</text><rect class="chart-bar" x="200" y="${y}" width="${width}" height="16" fill="#16324f"></rect><text class="chart-value" x="470" y="${y + 12}">${esc(value)}</text>`;
    })
    .join('');
  return `<div class="chart-box"><div class="chart-title">${esc(title)}</div><svg viewBox="0 0 560 ${height}" role="img">${bars}</svg></div>`;
}

/* ---------- Berichte & Statistiken ---------- */

async function renderReports() {
  const d = await api('/api/reports/overview');
  const isGF = state.user?.role === 'GESCHAEFTSFUEHRUNG';
  const openInvoices = d.openInvoices || [];
  const invoicesByStatus = d.invoicesByStatus || [];
  const card = (labelText, value) =>
    `<div class="card"><div class="value">${esc(value)}</div><div class="label">${esc(labelText)}</div></div>`;
  const openTotal = openInvoices.reduce((sum, r) => sum + Number(r.amount_gross || 0), 0);
  const shiftsTotal = d.shiftsThisMonth.reduce((sum, r) => sum + Number(r.count || 0), 0);
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Berichte &amp; Statistiken</h2><button class="secondary" id="btn-weekly-report">Wochenbericht Vorschau</button></div>
    <div class="cards">
      ${isGF ? card('Offene Rechnungen', openInvoices.length) : ''}
      ${isGF ? card('Offener Betrag', euro(openTotal)) : ''}
      ${card('Dokumentation dieses Monat', d.documentationThisMonth.count)}
      ${card('Schichten dieses Monat', shiftsTotal)}
    </div>
    ${barChart('Dokumentation nach Kategorie', d.documentationByCategory, (row) => label(CATEGORY_LABELS, row.category), (row) => row.count)}
    ${barChart('Schichten diesen Monat', d.shiftsThisMonth, (row) => `${row.last_name}, ${row.first_name}`, (row) => row.count)}
    ${isGF ? barChart('Rechnungen nach Status', invoicesByStatus, (row) => label(STATUS_LABELS, row.status), (row) => row.count) : ''}
    ${isGF ? `<h3>Offene Rechnungen</h3>
    ${tableHTML(
      [
        { label: 'Rechnung', render: (r) => esc(r.invoice_number) },
        { label: 'Bewohner/in', render: (r) => esc(r.resident_last_name ? `${r.resident_last_name}, ${r.resident_first_name}` : '–') },
        { label: 'Fällig', render: (r) => formatDate(r.due_date) },
        { label: 'Brutto', render: (r) => euro(r.amount_gross) },
      ],
      openInvoices,
      'Keine offenen Rechnungen.',
    )}` : ''}
    <h3 style="margin-top:1.5rem">Dokumentation nach Kategorie</h3>
    ${tableHTML(
      [
        { label: 'Kategorie', render: (r) => esc(label(CATEGORY_LABELS, r.category)) },
        { label: 'Anzahl', render: (r) => esc(r.count) },
      ],
      d.documentationByCategory,
      'Keine Dokumentation vorhanden.',
    )}
    <h3 style="margin-top:1.5rem">Schichten diesen Monat</h3>
    ${tableHTML(
      [
        { label: 'Mitarbeiter/in', render: (r) => esc(`${r.last_name}, ${r.first_name}`) },
        { label: 'Anzahl', render: (r) => esc(r.count) },
      ],
      d.shiftsThisMonth,
      'Keine Schichten diesen Monat.',
    )}
    ${isGF ? `<h3 style="margin-top:1.5rem">Rechnungen nach Status</h3>
    ${tableHTML(
      [
        { label: 'Status', render: (r) => esc(label(STATUS_LABELS, r.status)) },
        { label: 'Anzahl', render: (r) => esc(r.count) },
      ],
      invoicesByStatus,
      'Keine Rechnungen vorhanden.',
    )}` : ''}`;
  document.querySelector('#btn-weekly-report').onclick = async () => {
    try {
      const html = await fetchText('/api/reports/weekly');
      showDocumentPreview('Wochenbericht', 'Wochenbericht.pdf', html);
    } catch (error) {
      toast(error.message);
    }
  };
}

/* ---------- Qualitätsmanagement ---------- */

async function renderQM(tab = 'goals') {
  const content = document.querySelector('#content');
  content.innerHTML = `
    <div class="page-header"><h2>Qualitätsmanagement</h2></div>
    <div class="tabs">
      <button data-tab="goals" class="${tab === 'goals' ? 'active' : ''}">Qualitätsziele</button>
      <button data-tab="measures" class="${tab === 'measures' ? 'active' : ''}">Maßnahmen</button>
      <button data-tab="audits" class="${tab === 'audits' ? 'active' : ''}">Checklisten &amp; Audits</button>
      <button data-tab="reports" class="${tab === 'reports' ? 'active' : ''}">Berichte</button>
    </div>
    <div id="qm-tab"></div>`;
  content.querySelectorAll('.tabs button').forEach((btn) => {
    btn.onclick = () => renderQM(btn.dataset.tab);
  });
  const tabContent = content.querySelector('#qm-tab');
  if (tab === 'goals') await renderQmGoals(tabContent);
  if (tab === 'measures') await renderQmMeasures(tabContent);
  if (tab === 'audits') await renderQmAudits(tabContent);
  if (tab === 'reports') await renderQmReports(tabContent);
}

async function renderQmGoals(container) {
  const rows = await api('/api/qm/goals');
  const fields = async () => {
    const users = await api('/api/users').catch(() => []);
    return [
      { name: 'title', label: 'Titel', required: true },
      { name: 'description', label: 'Beschreibung', type: 'textarea' },
      {
        name: 'responsible_user_id',
        label: 'Verantwortlich',
        type: 'select',
        options: [{ value: '', label: '– niemandem zugewiesen –' }, ...users.map((u) => ({ value: u.id, label: u.name }))],
      },
      { name: 'target_date', label: 'Zieltermin', type: 'date' },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        options: ['OFFEN', 'IN_ARBEIT', 'ERREICHT'].map((v) => ({ value: v, label: label(STATUS_LABELS, v) })),
      },
    ];
  };
  container.innerHTML = `
    <div class="page-header"><h3>Qualitätsziele &amp; Maßnahmen</h3><button class="primary" id="btn-add">+ Neues Ziel</button></div>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Verantwortlich', render: (r) => esc(r.responsible_name || '–') },
        { label: 'Zieltermin', render: (r) => formatDate(r.target_date) },
        { label: 'Status', render: (r) => `<span class="badge ${r.status === 'ERREICHT' ? 'done' : 'open'}">${esc(label(STATUS_LABELS, r.status))}</span>` },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id) },
      ],
      rows,
      'Noch keine Qualitätsziele.',
    )}`;
  container.querySelector('#btn-add').onclick = () =>
    formModal('Neues Qualitätsziel', fields, { status: 'OFFEN' }, async (data) => {
      await api('/api/qm/goals', { method: 'POST', body: data });
      renderQM('goals');
    });
  container.querySelectorAll('button.edit').forEach((btn) => {
    btn.onclick = () => {
      const row = rows.find((r) => r.id === Number(btn.dataset.id));
      formModal('Qualitätsziel bearbeiten', fields, row, async (data) => {
        await api(`/api/qm/goals/${row.id}`, { method: 'PUT', body: data });
        renderQM('goals');
      });
    };
  });
}

async function renderQmMeasures(container) {
  const [rows, goals] = await Promise.all([api('/api/qm/measures'), api('/api/qm/goals')]);
  const fields = [
    {
      name: 'goal_id',
      label: 'Qualitätsziel (optional)',
      type: 'select',
      options: [{ value: '', label: '– kein Ziel –' }, ...goals.map((g) => ({ value: g.id, label: g.title }))],
    },
    { name: 'title', label: 'Titel', required: true },
    { name: 'description', label: 'Beschreibung', type: 'textarea' },
    { name: 'due_date', label: 'Fällig bis', type: 'date' },
    {
      name: 'status',
      label: 'Status',
      type: 'select',
      options: ['OFFEN', 'IN_ARBEIT', 'ERLEDIGT'].map((v) => ({ value: v, label: label(STATUS_LABELS, v) })),
    },
  ];
  container.innerHTML = `
    <div class="page-header"><h3>Maßnahmen</h3><button class="primary" id="btn-add">+ Neue Maßnahme</button></div>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Qualitätsziel', render: (r) => esc(r.goal_title || '–') },
        { label: 'Fällig bis', render: (r) => formatDate(r.due_date) },
        { label: 'Status', render: (r) => `<span class="badge ${r.status === 'ERLEDIGT' ? 'done' : 'open'}">${esc(label(STATUS_LABELS, r.status))}</span>` },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id) },
      ],
      rows,
      'Noch keine Maßnahmen.',
    )}`;
  container.querySelector('#btn-add').onclick = () =>
    formModal('Neue Maßnahme', fields, { status: 'OFFEN' }, async (data) => {
      await api('/api/qm/measures', { method: 'POST', body: data });
      renderQM('measures');
    });
  container.querySelectorAll('button.edit').forEach((btn) => {
    btn.onclick = () => {
      const row = rows.find((r) => r.id === Number(btn.dataset.id));
      formModal('Maßnahme bearbeiten', fields, row, async (data) => {
        await api(`/api/qm/measures/${row.id}`, { method: 'PUT', body: data });
        renderQM('measures');
      });
    };
  });
}

async function renderQmAudits(container) {
  const rows = await api('/api/qm/audits');
  const fields = [
    { name: 'title', label: 'Titel', required: true },
    { name: 'audit_date', label: 'Datum', type: 'date', required: true },
    {
      name: 'result',
      label: 'Ergebnis',
      type: 'select',
      options: ['NICHT_BEWERTET', 'BESTANDEN', 'NICHT_BESTANDEN'].map((v) => ({ value: v, label: label(STATUS_LABELS, v) })),
    },
    { name: 'notes', label: 'Notizen', type: 'textarea' },
  ];
  container.innerHTML = `
    <div class="page-header"><h3>Checklisten &amp; Audits</h3><button class="primary" id="btn-add">+ Neues Audit</button></div>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Datum', render: (r) => formatDate(r.audit_date) },
        { label: 'Prüfer', render: (r) => esc(r.auditor_name || '–') },
        { label: 'Fortschritt', render: (r) => `${r.checked_count}/${r.item_count} erfüllt` },
        { label: 'Ergebnis', render: (r) => esc(label(STATUS_LABELS, r.result)) },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id) },
      ],
      rows,
      'Noch keine Audits.',
    )}`;
  container.querySelector('#btn-add').onclick = () =>
    formModal(
      'Neues Audit',
      fields,
      { audit_date: today(), result: 'NICHT_BEWERTET' },
      async (data, form) => {
        await api('/api/qm/audits', { method: 'POST', body: { ...data, items: collectAuditItems(form) } });
        renderQM('audits');
      },
      {
        extraHtml: auditItemsHtml([]),
        onMount: (form) => mountItemsEditor(form, 'audit', emptyAuditRow),
      },
    );
  container.querySelectorAll('button.edit').forEach((btn) => {
    btn.onclick = async () => {
      const row = rows.find((r) => r.id === Number(btn.dataset.id));
      const detail = await api(`/api/qm/audits/${row.id}`);
      formModal(
        `Audit: ${row.title}`,
        fields,
        detail,
        async (data, form) => {
          await api(`/api/qm/audits/${row.id}`, { method: 'PUT', body: { ...data, items: collectAuditItems(form) } });
          renderQM('audits');
        },
        {
          extraHtml: auditItemsHtml(detail.items),
          onMount: (form) => mountItemsEditor(form, 'audit', emptyAuditRow),
        },
      );
    };
  });
}

async function renderQmReports(container) {
  const report = await api('/api/qm/reports/overview');
  const countBy = (rows, status) => Number(rows.find((r) => r.status === status)?.count || 0);
  const countResult = (rows, result) => Number(rows.find((r) => r.result === result)?.count || 0);
  const card = (labelText, value) =>
    `<div class="card"><div class="value">${esc(value)}</div><div class="label">${esc(labelText)}</div></div>`;
  container.innerHTML = `
    <h3>Qualitätsbericht</h3>
    <div class="cards">
      ${card('Ziele erreicht', countBy(report.goals, 'ERREICHT'))}
      ${card('Ziele offen / in Arbeit', countBy(report.goals, 'OFFEN') + countBy(report.goals, 'IN_ARBEIT'))}
      ${card('Maßnahmen erledigt', countBy(report.measures, 'ERLEDIGT'))}
      ${card('Maßnahmen offen / in Arbeit', countBy(report.measures, 'OFFEN') + countBy(report.measures, 'IN_ARBEIT'))}
      ${card('Audits bestanden', countResult(report.audits, 'BESTANDEN'))}
      ${card('Audits nicht bestanden', countResult(report.audits, 'NICHT_BESTANDEN'))}
    </div>
    <h3>Letzte Audits</h3>
    ${tableHTML(
      [
        { label: 'Titel', render: (r) => esc(r.title) },
        { label: 'Datum', render: (r) => formatDate(r.audit_date) },
        { label: 'Prüfer', render: (r) => esc(r.auditor_name || '–') },
        { label: 'Ergebnis', render: (r) => esc(label(STATUS_LABELS, r.result)) },
      ],
      report.recentAudits,
      'Noch keine Audits vorhanden.',
    )}`;
}

/* ---------- Benutzer ---------- */

async function renderUsers() {
  const [rows, roleData] = await Promise.all([api('/api/users'), api('/api/roles/permissions')]);
  const fields = (isNew) => [
    { name: 'name', label: 'Name', required: true },
    { name: 'email', label: 'E-Mail', required: isNew },
    { name: 'password', label: isNew ? 'Passwort' : 'Neues Passwort (leer = unverändert)', type: 'password', required: isNew },
    {
      name: 'role',
      label: 'Rolle',
      type: 'select',
      options: Object.entries(ROLE_LABELS).map(([value, text]) => ({ value, label: text })),
    },
    { name: 'active', label: 'Aktiv', type: 'checkbox' },
  ];
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Benutzer &amp; Rollen</h2><button class="primary" id="btn-add">+ Neuer Benutzer</button></div>
    ${tableHTML(
      [
        { label: 'Name', render: (r) => esc(r.name) },
        { label: 'E-Mail', render: (r) => esc(r.email) },
        { label: 'Rolle', render: (r) => esc(ROLE_LABELS[r.role] || r.role) },
        { label: 'Status', render: (r) => (r.active ? '<span class="badge done">Aktiv</span>' : '<span class="badge cancel">Inaktiv</span>') },
        { label: '', className: 'actions', render: (r) => actionsHTML(r.id) },
      ],
      rows,
    )}
    <h3 style="margin-top:1.5rem">Rechteverwaltung</h3>
    <p class="subtitle">Legen Sie fest, welche Bereiche jede Rolle öffnen und bearbeiten kann. Die Geschäftsführung behält alle Rechte.</p>
    <div class="permission-matrix">
      ${Object.entries(ROLE_LABELS).map(([role, roleLabel]) => `
        <fieldset class="permission-role">
          <legend>${esc(roleLabel)}</legend>
          ${(roleData.permissions || []).map((permission) => `
            <label class="checkbox-label">
              <input type="checkbox" data-role="${esc(role)}" data-permission="${esc(permission.key)}"
                ${role === 'GESCHAEFTSFUEHRUNG' || (roleData.matrix[role] || []).includes(permission.key) ? 'checked' : ''}
                ${role === 'GESCHAEFTSFUEHRUNG' ? 'disabled' : ''} />
              ${esc(permission.label)}
            </label>`).join('')}
          ${role === 'GESCHAEFTSFUEHRUNG' ? '' : `<button type="button" class="primary small" data-save-role="${esc(role)}">Rechte speichern</button>`}
        </fieldset>`).join('')}
    </div>`;
  document.querySelector('#btn-add').onclick = () =>
    formModal('Neuer Benutzer', () => fields(true), { active: true, role: 'PFLEGE' }, async (data) => {
      await api('/api/users', { method: 'POST', body: data });
      toast('Benutzer angelegt.');
      navigate('users');
    });
  document.querySelectorAll('[data-save-role]').forEach((btn) => {
    btn.onclick = async () => {
      const role = btn.dataset.saveRole;
      const permissions = [...document.querySelectorAll(`input[data-role="${role}"]:checked`)]
        .map((input) => input.dataset.permission);
      try {
        await api(`/api/roles/permissions/${role}`, { method: 'PUT', body: { permissions } });
        if (state.user?.role === role) {
          const me = await api('/api/auth/me');
          state.user = me.user;
          localStorage.setItem('pflegerp.user', JSON.stringify(state.user));
          sessionStorage.setItem('pflegerp.user', JSON.stringify(state.user));
        }
        toast('Rechte gespeichert.');
        navigate('users');
      } catch (error) {
        toast(error.message);
      }
    };
  });
  bindActions(rows, {
    onEdit: (row) =>
      formModal('Benutzer bearbeiten', () => fields(false), row, async (data) => {
        if (!data.password) delete data.password;
        if (!data.email) delete data.email;
        await api(`/api/users/${row.id}`, { method: 'PATCH', body: data });
        toast('Benutzer gespeichert.');
        navigate('users');
      }),
  });
}

/* ---------- Änderungsprotokoll ---------- */

async function renderAudit() {
  const rows = await api('/api/audit');
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Änderungsprotokoll (DSGVO)</h2><button class="secondary" id="btn-audit-export">CSV-Export</button></div>
    ${tableHTML(
      [
        { label: 'Zeitpunkt', render: (r) => esc(new Date(r.created_at).toLocaleString('de-DE')) },
        { label: 'Benutzer', render: (r) => esc(r.user_name) },
        { label: 'Aktion', render: (r) => esc(r.method) },
        { label: 'Bereich', render: (r) => esc(r.path) },
      ],
      rows,
      'Noch keine Einträge.',
    )}`;
  document.querySelector('#btn-audit-export').onclick = async () => {
    try {
      const csv = await fetchText('/api/export/audit.csv');
      await saveTextFile('protokolle.csv', csv);
    } catch (error) {
      toast(error.message);
    }
  };
}

/* ---------- Einstellungen ---------- */

const BACKUP_RESTORE_GROUPS = [
  { key: 'residents', label: 'Patienten und zugehörige Daten', tables: ['residents', 'resident_history', 'admission_checklist', 'discharge_checklist', 'resident_custom_fields', 'visitors', 'attachments'] },
  { key: 'vital', label: 'Vitalwerte', tables: ['vital_signs'] },
  { key: 'documentation', label: 'Dokumentation', tables: ['documentation_entries', 'documentation_templates'] },
  { key: 'tasks', label: 'Aufgaben', tables: ['tasks'] },
  { key: 'staff', label: 'Personal und Dienstplan', tables: ['staff', 'shifts', 'absences', 'assets'] },
  { key: 'invoices', label: 'Rechnungen', tables: ['invoices', 'invoice_items'] },
  { key: 'qm', label: 'Qualitätsmanagement', tables: ['qm_goals', 'qm_measures', 'qm_audits', 'qm_audit_items'] },
  { key: 'system', label: 'Benutzer und Sonstiges', tables: ['users', 'notes', 'messages', 'activities', 'audit_log'] },
];

function showSelectiveRestoreModal(backupData) {
  const modal = document.querySelector('#modal');
  modal.innerHTML = `
    <div class="modal-box">
      <h2>Ausgewählte Bereiche wiederherstellen</h2>
      <p>Vorhandene Datensätze werden aktualisiert. Andere Daten bleiben erhalten.</p>
      ${BACKUP_RESTORE_GROUPS.map(
        (group) => `<label class="checkbox-label"><input type="checkbox" class="restore-group" value="${group.key}" /> ${esc(group.label)}</label>`,
      ).join('')}
      <div class="form-actions">
        <button type="button" class="primary" id="restore-selected-confirm">Wiederherstellen</button>
        <button type="button" class="secondary" id="modal-cancel">Abbrechen</button>
      </div>
    </div>`;
  modal.classList.add('visible');
  modal.querySelector('#modal-cancel').onclick = () => closeModal();
  modal.querySelector('#restore-selected-confirm').onclick = async () => {
    const tables = BACKUP_RESTORE_GROUPS.filter((group) =>
      modal.querySelector(`.restore-group[value="${group.key}"]`).checked,
    ).flatMap((group) => group.tables);
    if (tables.length === 0) {
      toast('Bitte mindestens einen Datenbereich auswählen.');
      return;
    }
    try {
      await api('/api/backup/restore-selected', { method: 'POST', body: { data: backupData, tables } });
      closeModal();
      toast('Ausgewählte Bereiche wiederhergestellt.');
      logout();
    } catch (error) {
      toast(error.message);
    }
  };
}

async function renderSettings() {
  const canManageSettings = hasPermission('settings');
  const canManageCompany = state.user?.role === 'GESCHAEFTSFUEHRUNG';
  const backups = canManageSettings ? await api('/api/backup/list').catch(() => []) : [];
  const backupDir = canManageSettings ? await api('/api/settings/backup-dir').catch(() => ({ backup_dir: '' })) : { backup_dir: '' };
  const invoiceDefaults = canManageCompany ? await api('/api/invoices/defaults').catch(() => ({})) : {};
  const backupStatus = canManageSettings
    ? await api('/api/backup/status').catch(() => ({ auto_enabled: true, reminder: false, last_backup_at: null }))
    : { auto_enabled: true, reminder: false, last_backup_at: null };
  const roleLabel = ROLE_LABELS[state.user?.role] || '';
  const showRole = roleLabel && roleLabel !== state.user?.name;
  document.querySelector('#content').innerHTML = `
    <div class="page-header"><h2>Einstellungen</h2></div>
    <h3>Konto</h3>
    <p>Angemeldet als <strong>${esc(state.user?.name)}</strong>${showRole ? ` (${esc(roleLabel)})` : ''}.</p>
    <h3>Eigenes Passwort ändern</h3>
    <form id="password-form" style="max-width:420px">
      <label>Aktuelles Passwort<input name="current_password" type="password" required /></label>
      <label>Neues Passwort<input name="new_password" type="password" required minlength="8" /></label>
      <label>Neues Passwort wiederholen<input name="confirm_password" type="password" required /></label>
      <button type="submit" class="primary">Passwort ändern</button>
    </form>
    <h3 style="margin-top:1.5rem">Aktualisierungen</h3>
    <p class="subtitle">Version ${esc(APP_VERSION)}</p>
    <button type="button" class="secondary" id="btn-check-updates">Updates prüfen</button>
    ${canManageSettings ? `
    <hr />
    ${canManageCompany ? `
    <h3>Unternehmensdaten</h3>
    <p class="subtitle">Nur die Geschäftsführung kann diese Daten ändern. Neue Rechnungen und Mahnungen verwenden sie automatisch für Vorschau und PDF.</p>
    <form id="invoice-defaults-form" style="max-width:640px">
      <label>Firma / Name des leistenden Unternehmers<input name="supplier_name" type="text" value="${esc(invoiceDefaults.supplier_name)}" required /></label>
      <label>Anschrift<textarea name="supplier_address" required>${esc(invoiceDefaults.supplier_address)}</textarea></label>
      <label>Steuernummer<input name="supplier_tax_id" type="text" value="${esc(invoiceDefaults.supplier_tax_id)}" /></label>
      <label>USt-IdNr.<input name="supplier_vat_id" type="text" value="${esc(invoiceDefaults.supplier_vat_id)}" /></label>
      <p class="subtitle">Steuernummer oder USt-IdNr. ist für die Rechnung erforderlich.</p>
      <label>Telefon<input name="supplier_phone" type="text" value="${esc(invoiceDefaults.supplier_phone)}" /></label>
      <label>E-Mail<input name="supplier_email" type="email" value="${esc(invoiceDefaults.supplier_email)}" /></label>
      <label>Bank / Kreditinstitut<input name="supplier_bank_name" type="text" value="${esc(invoiceDefaults.supplier_bank_name)}" /></label>
      <label>IBAN<input name="supplier_iban" type="text" value="${esc(invoiceDefaults.supplier_iban)}" /></label>
      <label>BIC<input name="supplier_bic" type="text" value="${esc(invoiceDefaults.supplier_bic)}" /></label>
      <button type="submit" class="primary">Unternehmensdaten speichern</button>
    </form>
    ` : ''}
    <h3>Datensicherung</h3>
    <label class="checkbox-label"><input type="checkbox" id="auto-backup-toggle" ${backupStatus.auto_enabled ? 'checked' : ''} /> Automatisches Backup</label>
    <p class="subtitle">Letztes Backup: ${backupStatus.last_backup_at ? esc(new Date(backupStatus.last_backup_at).toLocaleString('de-DE')) : 'noch keins'}</p>
    ${backupStatus.reminder ? '<p class="error">Es wurde seit mehr als 2 Tagen kein Backup erstellt. Bitte erstelle jetzt ein Backup.</p>' : ''}
    <h3>Backup-Ordner</h3>
    <form id="backup-dir-form" style="max-width:520px">
      <label>Ordnerpfad<input name="backup_dir" type="text" value="${esc(backupDir.backup_dir)}" required /></label>
      <button type="button" class="secondary" id="btn-backup-dir-select">Ordner auswählen</button>
      <button type="submit" class="primary">Speichern</button>
    </form>
    <h3>Backup &amp; Wiederherstellung</h3>
    <button class="secondary" id="btn-backup">Backup erstellen (JSON)</button>
    <div style="margin-top:0.8rem"><input type="file" id="backup-file" accept=".json" /></div>
    <button class="secondary" id="btn-restore" style="margin-top:0.5rem">Backup wiederherstellen</button>
    <button class="secondary" id="btn-restore-selected" style="margin-top:0.5rem">Ausgewählte Bereiche wiederherstellen</button>
    <h3 style="margin-top:1rem">Automatisches Backup</h3>
    <p class="subtitle">Täglich automatisch erstellt. Es werden die letzten 5 Stände behalten.</p>
    ${tableHTML(
      [
        { label: 'Datei', render: (b) => esc(b.name) },
        { label: 'Erstellt', render: (b) => esc(new Date(b.created_at).toLocaleString('de-DE')) },
        { label: 'Größe', render: (b) => esc(`${(b.size / 1024).toFixed(1)} KB`) },
        { label: '', className: 'actions', render: (b) => `<button class="secondary small dl" data-id="${esc(b.name)}">Herunterladen</button>` },
      ],
      backups,
      'Noch keine automatischen Backups.',
    )}` : ''}`;
  document.querySelector('#password-form').onsubmit = async (event) => {
    event.preventDefault();
    const form = event.target;
    const newPassword = form.new_password.value;
    if (newPassword.length < 8) {
      toast('Neues Passwort muss mindestens 8 Zeichen haben.');
      return;
    }
    if (newPassword !== form.confirm_password.value) {
      toast('Die neuen Passwörter stimmen nicht überein.');
      return;
    }
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: { current_password: form.current_password.value, new_password: newPassword },
      });
      form.reset();
      toast('Passwort geändert.');
    } catch (error) {
      toast(error.message);
    }
  };

  const invoiceDefaultsForm = document.querySelector('#invoice-defaults-form');
  if (invoiceDefaultsForm) {
    invoiceDefaultsForm.onsubmit = async (event) => {
      event.preventDefault();
      try {
        await api('/api/invoices/defaults', {
          method: 'PUT',
          body: {
            supplier_name: invoiceDefaultsForm.supplier_name.value.trim(),
            supplier_address: invoiceDefaultsForm.supplier_address.value.trim(),
            supplier_tax_id: invoiceDefaultsForm.supplier_tax_id.value.trim(),
            supplier_vat_id: invoiceDefaultsForm.supplier_vat_id.value.trim(),
            supplier_phone: invoiceDefaultsForm.supplier_phone.value.trim(),
            supplier_email: invoiceDefaultsForm.supplier_email.value.trim(),
            supplier_bank_name: invoiceDefaultsForm.supplier_bank_name.value.trim(),
            supplier_iban: invoiceDefaultsForm.supplier_iban.value.trim(),
            supplier_bic: invoiceDefaultsForm.supplier_bic.value.trim(),
          },
        });
        toast('Unternehmensdaten gespeichert.');
      } catch (error) {
        toast(error.message);
      }
    };
  }

  const backupDirForm = document.querySelector('#backup-dir-form');
  if (backupDirForm) {
    backupDirForm.onsubmit = async (event) => {
      event.preventDefault();
      try {
        await api('/api/settings/backup-dir', { method: 'PUT', body: { backup_dir: backupDirForm.backup_dir.value } });
        toast('Backup-Ordner gespeichert.');
      } catch (error) {
        toast(error.message);
      }
    };
  }
  const backupDirSelect = document.querySelector('#btn-backup-dir-select');
  if (backupDirSelect) {
    backupDirSelect.onclick = async () => {
      if (!window.pflegerp?.selectDirectory) {
        toast('Bitte den Ordnerpfad direkt eintragen.');
        return;
      }
      const result = await window.pflegerp.selectDirectory();
      if (!result.canceled) backupDirForm.backup_dir.value = result.filePath;
    };
  }

  const autoBackupToggle = document.querySelector('#auto-backup-toggle');
  if (autoBackupToggle) {
    autoBackupToggle.onchange = async () => {
      try {
        await api('/api/settings/auto-backup', { method: 'PUT', body: { enabled: autoBackupToggle.checked } });
        toast(autoBackupToggle.checked ? 'Automatisches Backup aktiviert.' : 'Automatisches Backup deaktiviert.');
        navigate('settings');
      } catch (error) {
        toast(error.message);
        navigate('settings');
      }
    };
  }

  const checkUpdatesBtn = document.querySelector('#btn-check-updates');
  if (checkUpdatesBtn) {
    checkUpdatesBtn.onclick = async () => {
          if (window.pflegerp?.checkUpdates) {
        registerUpdateListener();
        const res = await window.pflegerp.checkUpdates();
        if (res.error) toast(res.error);
        else if (!res.updateAvailable) toast('Du hast die aktuellste Version.');
        return;
      }
      try {
        const res = await api('/api/updates/check?current=' + encodeURIComponent(APP_VERSION));
        if (res.updateAvailable) {
          renderUpdateBanner({ status: 'available', version: res.serverVersion, downloadUrl: res.downloadUrl });
        } else {
          toast('Du hast die aktuellste Version.');
        }
      } catch (error) {
        toast(error.message);
      }
    };
  }

  const backupBtn = document.querySelector('#btn-backup');
  if (backupBtn) {
    backupBtn.onclick = async () => {
      try {
        const json = await fetchText('/api/backup');
        await saveTextFile('pflegerp-backup.json', json);
      } catch (error) {
        toast(error.message);
      }
    };
  }
  document.querySelectorAll('#content button.dl').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const json = await fetchText('/api/backup/file/' + encodeURIComponent(btn.dataset.id));
        await saveTextFile(btn.dataset.id, json);
      } catch (error) {
        toast(error.message);
      }
    };
  });
  const restoreBtn = document.querySelector('#btn-restore');
  if (restoreBtn) {
    restoreBtn.onclick = async () => {
      const fileInput = document.querySelector('#backup-file');
      const file = fileInput.files?.[0];
      if (!file) {
        toast('Bitte zuerst eine Backup-Datei auswählen.');
        return;
      }
      if (!confirm('Backup wiederherstellen? Die aktuellen Daten werden dabei ersetzt!')) return;
      try {
        const text = await file.text();
        const res = await fetch(state.serverUrl + '/api/backup/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.token },
          body: text,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || 'Wiederherstellung fehlgeschlagen');
        toast('Backup wiederhergestellt. Bitte erneut anmelden.');
        logout();
      } catch (error) {
        toast(error.message);
      }
    };
  }
  const restoreSelectedBtn = document.querySelector('#btn-restore-selected');
  if (restoreSelectedBtn) {
    restoreSelectedBtn.onclick = async () => {
      const fileInput = document.querySelector('#backup-file');
      const file = fileInput.files?.[0];
      if (!file) {
        toast('Bitte zuerst eine Backup-Datei auswählen.');
        return;
      }
      try {
        const backup = JSON.parse(await file.text());
        showSelectiveRestoreModal(backup.data || backup);
      } catch {
        toast('Die Backup-Datei ist ungültig.');
      }
    };
  }
}

/* ---------- Globale Suche ---------- */

let searchTimer = null;
const searchInput = document.querySelector('#global-search');
const searchResults = document.querySelector('#search-results');

function hideSearchResults() {
  searchResults.classList.add('hidden');
}

function renderSearchResults(results, query) {
  const button = (type, id, text, residentId = '') =>
    `<button type="button" data-type="${type}" data-id="${id}" data-resident="${residentId}">${esc(text)}</button>`;
  const groups = [
    results.residents.length
      ? `<strong>Bewohner</strong>${results.residents
          .map((row) => button('resident', row.id, `${row.last_name}, ${row.first_name}`))
          .join('')}`
      : '',
    results.staff.length
      ? `<strong>Personal</strong>${results.staff
          .map((row) => button('staff', row.id, `${row.last_name}, ${row.first_name}`))
          .join('')}`
      : '',
    results.tasks.length
      ? `<strong>Aufgaben</strong>${results.tasks.map((row) => button('tasks', row.id, row.title)).join('')}`
      : '',
    results.documentation.length
      ? `<strong>Dokumentation</strong>${results.documentation
          .map((row) => button('documentation', row.id, row.title, row.resident_id))
          .join('')}`
      : '',
    results.invoices?.length
      ? `<strong>Rechnungen</strong>${results.invoices
          .map((row) => button('invoice', row.id, `${row.invoice_number} (${label(STATUS_LABELS, row.status)})`))
          .join('')}`
      : '',
    results.attachments?.length
      ? `<strong>Anhänge</strong>${results.attachments
          .map((row) => button('attachment', row.id, row.file_name, row.resident_id))
          .join('')}`
      : '',
  ].filter(Boolean);
  searchResults.innerHTML = groups.length
    ? groups.join('')
    : `<p class="subtitle" style="padding:0.8rem">Keine Treffer für „${esc(query)}“.</p>`;
  searchResults.classList.remove('hidden');
}

searchInput.oninput = () => {
  clearTimeout(searchTimer);
  const query = searchInput.value.trim();
  if (query.length < 2) {
    hideSearchResults();
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      const results = await api('/api/search?q=' + encodeURIComponent(query));
      renderSearchResults(results, query);
    } catch (error) {
      toast(error.message);
    }
  }, 250);
};

searchInput.onkeydown = (event) => {
  if (event.key === 'Escape') hideSearchResults();
};

searchResults.onclick = (event) => {
  const button = event.target.closest('button[data-type]');
  if (!button) return;
  hideSearchResults();
  searchInput.value = '';
  if (button.dataset.type === 'resident') {
    showResidentDetail(Number(button.dataset.id));
  } else if (button.dataset.type === 'documentation') {
    showResidentDetail(Number(button.dataset.resident));
  } else if (button.dataset.type === 'invoice') {
    navigate('invoices');
  } else if (button.dataset.type === 'attachment') {
    navigate('attachments');
  } else {
    navigate(button.dataset.type);
  }
};

document.addEventListener('click', (event) => {
  if (!event.target.closest('#topbar')) hideSearchResults();
});

/* ---------- Start ---------- */

registerBackupPromptListener();

if (state.token && state.user) {
  showApp();
} else {
  showLogin();
}
