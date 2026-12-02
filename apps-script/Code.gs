/**
 * Mumbai CMS 2.0 — Google Apps Script backend foundation
 * Spreadsheet-backed; no Supabase dependency.
 *
 * IMPORTANT: Apps Script ContentService does not provide a dependable,
 * configurable CORS-header mechanism for arbitrary GitHub Pages origins.
 * This endpoint is a server implementation foundation, not proof that direct
 * browser fetch() from GitHub Pages will work. Test the deployed endpoint
 * from the real Pages origin before using it with customer data.
 */

const CONFIG = {
  SPREADSHEET_ID: '1nqwIzx_25odg2_WUKM3wWAbOSuiq8ecNjfWACV4EWyM',
  TIME_ZONE: 'Asia/Kolkata',
  SESSION_TTL_SECONDS: 21600,
  PASSWORD_ROUNDS: 12000,
  TASK_STATUSES: { ACTIVE: 'Active', QUEUED: 'Queued', COMPLETED: 'Completed', CANCELLED: 'Cancelled' }
};

const HEADERS = {
  Staff: ['staffId', 'name', 'phone', 'email', 'active', 'createdAt', 'updatedAt'],
  Customers: ['customerId', 'name', 'phone', 'email', 'interest', 'visitDate', 'assignedStaffId', 'status', 'notes', 'createdAt', 'updatedAt'],
  FMS_Tasks: ['taskId', 'customerId', 'customerName', 'customerPhone', 'stage', 'dueAt', 'assignedStaffId', 'status', 'createdAt', 'completedAt', 'outcome', 'notes'],
  FMS_History: ['historyId', 'taskId', 'customerId', 'customerName', 'stage', 'event', 'eventAt', 'actorUserId', 'details'],
  Users: ['userId', 'username', 'passwordSalt', 'passwordHash', 'role', 'staffId', 'active', 'createdAt', 'updatedAt'],
  Settings: ['key', 'value', 'updatedAt'],
  Reports: ['reportId', 'reportType', 'periodStart', 'periodEnd', 'generatedAt', 'generatedBy', 'dataJson']
};

/** Idempotent: creates missing tabs; never clears or replaces existing data. */
function setupDatabase() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  Object.keys(HEADERS).forEach(function(name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    const expected = HEADERS[name];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
      sheet.setFrozenRows(1);
      return;
    }
    const width = Math.max(sheet.getLastColumn(), expected.length);
    const existing = sheet.getRange(1, 1, 1, width).getValues()[0].map(String);
    const missing = expected.filter(function(h) { return existing.indexOf(h) < 0; });
    if (missing.length) {
      throw new Error('Sheet "' + name + '" already contains data but is missing required headers: ' +
        missing.join(', ') + '. No changes were made to that sheet. Back up and review it before migration.');
    }
  });
  return 'Database tabs checked. Existing data was not cleared.';
}

/** Run once from the Apps Script editor. Prompts for credentials; no default password. */
function createAdminUser() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sheet = ss.getSheetByName('Users');
  if (!sheet || sheet.getLastRow() < 1) throw new Error('Run setupDatabase() first.');
  const rows = readRows_('Users');
  if (rows.some(function(u) { return String(u.role).toLowerCase() === 'admin' && truthy_(u.active); })) {
    throw new Error('An active admin already exists. Use the user-management process instead.');
  }
  const userPrompt = ui.prompt('Create first administrator', 'Choose an admin username:', ui.ButtonSet.OK_CANCEL);
  if (userPrompt.getSelectedButton() !== ui.Button.OK) return;
  const username = userPrompt.getResponseText().trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('Username must be 3–40 characters: letters, numbers, dot, underscore or hyphen.');
  if (rows.some(function(u) { return String(u.username).toLowerCase() === username; })) throw new Error('That username already exists.');
  const passPrompt = ui.prompt('Create first administrator', 'Enter a strong password (minimum 12 characters):', ui.ButtonSet.OK_CANCEL);
  if (passPrompt.getSelectedButton() !== ui.Button.OK) return;
  const password = passPrompt.getResponseText();
  if (password.length < 12) throw new Error('Password must be at least 12 characters.');
  const salt = Utilities.getUuid().replace(/-/g, '');
  const now = new Date();
  appendObject_('Users', {
    userId: id_('usr'), username: username, passwordSalt: salt,
    passwordHash: passwordHash_(password, salt), role: 'admin', staffId: '',
    active: true, createdAt: now, updatedAt: now
  });
  ui.alert('Administrator created. Sign in using the username and password you entered.');
}

function doPost(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || '');
    const payload = JSON.parse(params.payload || '{}');
    const data = dispatch_(action, payload);
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: safeError_(err) });
  }
}

function doGet() {
  return json_({ ok: true, data: { service: 'Mumbai CMS FMS API', status: 'ready', timezone: CONFIG.TIME_ZONE } });
}

function dispatch_(action, p) {
  switch (action) {
    case 'login': return login_(p);
    case 'logout': return logout_(p);
    case 'getSession': return publicUser_(requireSession_(p.sessionToken));
    case 'registerCustomer': return registerCustomer_(p);
    case 'getTodayTasks': return getTodayTasks_(p);
    case 'completeTask': return completeTask_(p);
    case 'rescheduleVisit': return rescheduleVisit_(p);
    default: throw new Error('Unknown action.');
  }
}

function login_(p) {
  const username = String(p.username || '').trim().toLowerCase();
  const password = String(p.password || '');
  if (!username || !password) throw new Error('Invalid username or password.');
  const user = readRows_('Users').find(function(u) {
    return String(u.username).toLowerCase() === username && truthy_(u.active);
  });
  if (!user || !constantTimeEqual_(passwordHash_(password, String(user.passwordSalt)), String(user.passwordHash))) {
    throw new Error('Invalid username or password.');
  }
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('session:' + token, String(user.userId), CONFIG.SESSION_TTL_SECONDS);
  return { sessionToken: token, user: publicUser_(user), expiresIn: CONFIG.SESSION_TTL_SECONDS };
}

function logout_(p) {
  if (p.sessionToken) CacheService.getScriptCache().remove('session:' + String(p.sessionToken));
  return { loggedOut: true };
}

function requireSession_(token) {
  if (!token) throw new Error('Authentication required.');
  const userId = CacheService.getScriptCache().get('session:' + String(token));
  if (!userId) throw new Error('Session expired. Please sign in again.');
  const user = readRows_('Users').find(function(u) { return String(u.userId) === userId; });
  if (!user || !truthy_(user.active)) {
    CacheService.getScriptCache().remove('session:' + String(token));
    throw new Error('Account is inactive. Contact an administrator.');
  }
  return user;
}

function publicUser_(u) {
  return { userId: u.userId, username: u.username, role: String(u.role).toLowerCase(), staffId: u.staffId || '' };
}

function registerCustomer_(p) {
  const actor = requireSession_(p.sessionToken);
  if (!['admin', 'manager', 'staff'].includes(String(actor.role).toLowerCase())) throw new Error('Not authorized.');
  const c = p.customer || {};
  const name = String(c.name || '').trim();
  const phone = String(c.phone || '').trim();
  const visitDate = parseDate_(c.visitDate);
  if (!name || !phone) throw new Error('Customer name and phone are required.');
  let assignedStaffId = String(c.assignedStaffId || actor.staffId || '').trim();
  if (String(actor.role).toLowerCase() === 'staff') assignedStaffId = String(actor.staffId || '');
  if (!assignedStaffId) throw new Error('Assign this customer to a staff member before saving.');
  const staff = readRows_('Staff').find(function(s) { return String(s.staffId) === assignedStaffId && truthy_(s.active); });
  if (!staff) throw new Error('The assigned staff member is not active or does not exist.');
  const customerId = id_('cus');
  const now = new Date();
  const customer = {
    customerId: customerId, name: name, phone: phone, email: String(c.email || '').trim(),
    interest: String(c.interest || c.product || '').trim(), visitDate: visitDate,
    assignedStaffId: assignedStaffId, status: 'Open', notes: String(c.notes || '').trim(),
    createdAt: now, updatedAt: now
  };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    appendObject_('Customers', customer);
    createTasksFromStage_(customer, 1, actor.userId);
  } finally { lock.releaseLock(); }
  return { customerId: customerId, tasksCreated: 3 };
}

function getTodayTasks_(p) {
  const actor = requireSession_(p.sessionToken);
  const role = String(actor.role).toLowerCase();
  const day = p.date ? parseDate_(p.date) : new Date();
  const dateKey = Utilities.formatDate(day, CONFIG.TIME_ZONE, 'yyyy-MM-dd');
  const customers = readRows_('Customers');
  const names = {};
  customers.forEach(function(c) { names[String(c.customerId)] = c; });
  const tasks = readRows_('FMS_Tasks').filter(function(t) {
    if (String(t.status) !== CONFIG.TASK_STATUSES.ACTIVE) return false;
    const due = t.dueAt instanceof Date ? t.dueAt : new Date(t.dueAt);
    if (Utilities.formatDate(due, CONFIG.TIME_ZONE, 'yyyy-MM-dd') !== dateKey) return false;
    return role !== 'staff' || String(t.assignedStaffId) === String(actor.staffId);
  }).map(function(t) {
    const c = names[String(t.customerId)] || {};
    return { taskId: t.taskId, customerId: t.customerId, customerName: t.customerName || c.name || '',
      phone: t.customerPhone || c.phone || '', stage: Number(t.stage),
      dueAt: t.dueAt, assignedStaffId: t.assignedStaffId, status: t.status };
  });
  return { date: dateKey, tasks: tasks };
}

function completeTask_(p) {
  const actor = requireSession_(p.sessionToken);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const tasks = readRows_('FMS_Tasks');
    const task = tasks.find(function(t) { return String(t.taskId) === String(p.taskId); });
    if (!task || String(task.status) !== CONFIG.TASK_STATUSES.ACTIVE) throw new Error('Active task not found.');
    assertTaskAccess_(actor, task);
    const now = new Date();
    updateObject_('FMS_Tasks', 'taskId', task.taskId, {
      status: CONFIG.TASK_STATUSES.COMPLETED, completedAt: now,
      outcome: String(p.outcome || 'Completed'), notes: String(p.notes || '')
    });
    addHistory_(task, 'Completed', actor.userId, { outcome: String(p.outcome || 'Completed'), notes: String(p.notes || '') });
    const next = tasks.filter(function(t) {
      return String(t.customerId) === String(task.customerId) &&
        Number(t.stage) > Number(task.stage) && String(t.status) === CONFIG.TASK_STATUSES.QUEUED;
    }).sort(function(a,b) { return Number(a.stage) - Number(b.stage); })[0];
    if (next) {
      updateObject_('FMS_Tasks', 'taskId', next.taskId, { status: CONFIG.TASK_STATUSES.ACTIVE });
      addHistory_(next, 'Activated', actor.userId, { reason: 'Previous stage completed' });
    }
    return { completedTaskId: task.taskId, nextTaskId: next ? next.taskId : null };
  } finally { lock.releaseLock(); }
}

function rescheduleVisit_(p) {
  const actor = requireSession_(p.sessionToken);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const customer = readRows_('Customers').find(function(c) { return String(c.customerId) === String(p.customerId); });
    if (!customer) throw new Error('Customer not found.');
    if (String(actor.role).toLowerCase() === 'staff' && String(customer.assignedStaffId) !== String(actor.staffId)) throw new Error('Not authorized for this customer.');
    const newDate = parseDate_(p.visitDate);
    const tasks = readRows_('FMS_Tasks').filter(function(t) { return String(t.customerId) === String(customer.customerId); });
    const active = tasks.find(function(t) { return String(t.status) === CONFIG.TASK_STATUSES.ACTIVE; });
    const pending = tasks.filter(function(t) { return String(t.status) === CONFIG.TASK_STATUSES.QUEUED; });
    const firstPendingStage = pending.reduce(function(min, t) { return Math.min(min, Number(t.stage)); }, 99);
    const startStage = active ? Number(active.stage) : firstPendingStage;
    if (startStage > 3) throw new Error('All three stages are already complete; no future tasks remain to reschedule.');
    const now = new Date();
    updateObject_('Customers', 'customerId', customer.customerId, { visitDate: newDate, updatedAt: now });
    tasks.filter(function(t) { return String(t.status) === CONFIG.TASK_STATUSES.QUEUED; }).forEach(function(t) {
      updateObject_('FMS_Tasks', 'taskId', t.taskId, { status: CONFIG.TASK_STATUSES.CANCELLED });
      addHistory_(t, 'Cancelled', actor.userId, { reason: 'Visit date changed' });
    });
    // Preserve the current active stage, but move its due date to the new schedule.
    if (active) {
      updateObject_('FMS_Tasks', 'taskId', active.taskId, { dueAt: stageDueAt_(newDate, Number(active.stage)) });
      addHistory_(active, 'Rescheduled', actor.userId, { visitDate: formatDate_(newDate) });
    }
    const nextStage = active ? Number(active.stage) + 1 : startStage;
    if (nextStage <= 3) createTasksFromStage_(Object.assign({}, customer, { visitDate: newDate }), nextStage, actor.userId);
    return { customerId: customer.customerId, currentStage: active ? Number(active.stage) : null, tasksRecreatedFromStage: nextStage };
  } finally { lock.releaseLock(); }
}

function createTasksFromStage_(customer, startStage, actorUserId) {
  for (let stage = startStage; stage <= 3; stage++) {
    const task = { taskId: id_('tsk'), customerId: customer.customerId,
      customerName: customer.name, customerPhone: customer.phone, stage: stage,
      dueAt: stageDueAt_(customer.visitDate, stage), assignedStaffId: customer.assignedStaffId,
      status: stage === startStage ? CONFIG.TASK_STATUSES.ACTIVE : CONFIG.TASK_STATUSES.QUEUED,
      createdAt: new Date(), completedAt: '', outcome: '', notes: '' };
    appendObject_('FMS_Tasks', task);
    addHistory_(task, stage === startStage ? 'CreatedActive' : 'CreatedQueued', actorUserId, {});
  }
}

function stageDueAt_(visitDate, stage) {
  const d = parseDate_(visitDate);
  if (stage === 1) d.setDate(d.getDate() - 2);
  if (stage === 2) d.setDate(d.getDate() - 1);
  if (stage === 3) d.setHours(9, 0, 0, 0);
  else d.setHours(9, 0, 0, 0);
  return d;
}

function assertTaskAccess_(actor, task) {
  if (String(actor.role).toLowerCase() === 'staff' && String(task.assignedStaffId) !== String(actor.staffId)) {
    throw new Error('Not authorized for this task.');
  }
}

function addHistory_(task, event, actorUserId, details) {
  appendObject_('FMS_History', { historyId: id_('hst'), taskId: task.taskId,
    customerId: task.customerId, customerName: task.customerName, stage: task.stage,
    event: event, eventAt: new Date(), actorUserId: actorUserId, details: JSON.stringify(details || {}) });
}

function passwordHash_(password, salt) {
  let value = salt + ':' + password;
  for (let i = 0; i < CONFIG.PASSWORD_ROUNDS; i++) {
    const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
    value = Utilities.base64EncodeWebSafe(bytes);
  }
  return value;
}

function constantTimeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

function parseDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 9, 0, 0, 0);
  const s = String(value || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) throw new Error('Dates must use YYYY-MM-DD format.');
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 9, 0, 0, 0);
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) throw new Error('Invalid calendar date.');
  return d;
}
function formatDate_(d) { return Utilities.formatDate(d, CONFIG.TIME_ZONE, 'yyyy-MM-dd'); }
function truthy_(v) { return v === true || String(v).toLowerCase() === 'true' || String(v) === '1' || String(v).toLowerCase() === 'yes'; }
function id_(prefix) { return prefix + '_' + Utilities.getUuid().replace(/-/g, ''); }
function json_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function safeError_(err) { return err && err.message ? String(err.message).slice(0, 300) : 'Request failed.'; }

function readRows_(sheetName) {
  const sheet = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const headers = values.shift().map(String);
  return values.filter(function(row) { return row.some(function(v) { return v !== ''; }); }).map(function(row) {
    const obj = {}; headers.forEach(function(h, i) { obj[h] = row[i]; }); return obj;
  });
}

function appendObject_(sheetName, obj) {
  const sheet = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(sheetName);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  sheet.appendRow(headers.map(function(h) { return Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : ''; }));
}

function updateObject_(sheetName, key, keyValue, changes) {
  const sheet = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(sheetName);
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(String);
  const keyCol = headers.indexOf(key);
  if (keyCol < 0) throw new Error('Missing key column: ' + key);
  const rowIndex = data.findIndex(function(row, i) { return i > 0 && String(row[keyCol]) === String(keyValue); });
  if (rowIndex < 1) throw new Error('Record not found.');
  Object.keys(changes).forEach(function(k) {
    const col = headers.indexOf(k);
    if (col >= 0) sheet.getRange(rowIndex + 1, col + 1).setValue(changes[k]);
  });
}
