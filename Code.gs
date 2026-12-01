const SHEET_NAME = 'FMS Customers';
const USERS_SHEET = 'FMS Users';
const HEADERS = ['FMS Sr No','Phone Number','Customer Name','Interest','Store Visit Date','Specific Requirement','Stage 1 Planned','Stage 1 Actual','Stage 1 Committed Date','Stage 1 Status','Stage 2 Planned','Stage 2 Actual','Stage 2 Committed Date','Stage 2 Status','Stage 3 Planned','Stage 3 Actual','Stage 3 Committed Date','Stage 3 Status','Current Stage','Overall Status','Created By','Stage 1 Completed By','Stage 2 Completed By','Stage 3 Completed By','Created At','Updated At','Customer Email','Assigned To'];
const USER_HEADERS = ['Email','Name','Role','Active','Created At'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Mumbai Customer Management System')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function setupFms() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  const sh = ensureSheet_(ss, SHEET_NAME, HEADERS);
  const us = ensureSheet_(ss, USERS_SHEET, USER_HEADERS);
  ensureHeaders_(sh, HEADERS);
  ensureHeaders_(us, USER_HEADERS);
  sh.setFrozenRows(1);
  sh.getRange(1,1,1,HEADERS.length).setFontWeight('bold');
  us.setFrozenRows(1);
  us.getRange(1,1,1,USER_HEADERS.length).setFontWeight('bold');
  const email = Session.getActiveUser().getEmail().toLowerCase();
  if (!email) throw new Error('Google did not return your email. Deploy as a web app executing as the user accessing it and use a Google Workspace account.');
  if (us.getLastRow() < 2) us.appendRow([email, email.split('@')[0], 'Admin', true, new Date()]);
  return 'Setup complete. Admin account: ' + email + '. Add staff from the Users section.';
}

function ensureHeaders_(sh, headers) {
  const existing = sh.getRange(1,1,1,Math.max(1,sh.getLastColumn())).getValues()[0].map(String);
  headers.forEach(h => { if (existing.indexOf(h) === -1) { sh.getRange(1,sh.getLastColumn()+1).setValue(h); existing.push(h); } });
}
function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(headers);
  return sh;
}
function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setupFms() from the Apps Script editor first.');
  return SpreadsheetApp.openById(id);
}
function sheet_() { return ss_().getSheetByName(SHEET_NAME); }
function usersSheet_() { return ss_().getSheetByName(USERS_SHEET); }
function email_() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) throw new Error('Google could not identify your signed-in email. Check web app deployment access settings.');
  return email;
}
function currentUser_() {
  const email = email_(), rows = usersSheet_().getDataRange().getValues();
  const row = rows.slice(1).find(r => String(r[0]).toLowerCase() === email && r[3] === true);
  if (!row) throw new Error('Your Google account (' + email + ') is not enabled in FMS Users. Ask an Admin to add you.');
  return {email:email, name:row[1] || email, role:row[2] || 'Staff'};
}
function isManager_(u) { return u.role === 'Admin' || u.role === 'Manager'; }
function canEdit_(u, row) { return isManager_(u) || String(row[27] || row[20]).toLowerCase() === u.email; }

function getDashboard() {
  const user = currentUser_();
  const all = readCustomers_();
  const visible = all.filter(c => isManager_(user) || c.assignedTo.toLowerCase() === user.email);
  const counts = {issued:visible.length,pending:0,completed:0,cancelled:0,active:0};
  visible.forEach(c => {
    if (c.status === 'Completed') counts.completed++;
    else if (c.status === 'Cancelled') counts.cancelled++;
    else { counts.pending++; counts.active++; }
  });
  const staff = isManager_(user) ? readUsers_() : [];
  return {user:user,counts:counts,customers:visible.reverse(),staff:staff};
}
function getReports(fromDate, toDate) {
  const user = currentUser_();
  const all = readCustomers_().filter(c => isManager_(user) || c.assignedTo.toLowerCase() === user.email);
  const from = fromDate ? new Date(fromDate + 'T00:00:00') : new Date('2000-01-01');
  const to = toDate ? new Date(toDate + 'T23:59:59') : new Date('2999-12-31');
  const events = [];
  all.forEach(c => [1,2,3].forEach(n => {
    const actual = c['actual'+n];
    if (actual) {
      const dt = new Date(actual + 'T12:00:00');
      if (dt >= from && dt <= to) events.push({date:actual,staff:c['completedBy'+n] || c.createdBy,customer:c.name,stage:'Stage '+n,result:c['result'+n]});
    }
  }));
  const byStaff = {};
  events.forEach(e => { const k=e.staff || 'Unknown'; if(!byStaff[k]) byStaff[k]={staff:k,total:0,early:0,onTime:0,late:0}; byStaff[k].total++; if(e.result==='Early')byStaff[k].early++; else if(e.result==='On Time')byStaff[k].onTime++; else if(e.result==='Late')byStaff[k].late++; });
  return {events:events.sort((a,b)=>b.date.localeCompare(a.date)),staff:Object.keys(byStaff).map(k=>byStaff[k])};
}
function readCustomers_() {
  const values = sheet_().getDataRange().getValues();
  return values.slice(1).filter(r=>r[0]).map(r=>({
    id:String(r[0]),phone:r[1]||'',name:r[2]||'',interest:r[3]||'',visit:date_(r[4]),
    requirement:r[5]||'',p1:date_(r[6]),actual1:date_(r[7]),c1:date_(r[8]),s1:r[9]||'Not Started',
    p2:date_(r[10]),actual2:date_(r[11]),c2:date_(r[12]),s2:r[13]||'Not Started',
    p3:date_(r[14]),actual3:date_(r[15]),c3:date_(r[16]),s3:r[17]||'Not Started',
    stage:r[18]||'Stage 1',status:r[19]||'Active',createdBy:String(r[20]||''),
    completedBy1:r[21]||'',completedBy2:r[22]||'',completedBy3:r[23]||'',
    result1:classify_(r[7],r[8]),result2:classify_(r[11],r[12]),result3:classify_(r[15],r[16]),
    createdAt:date_(r[24]),updatedAt:date_(r[25]),email:r[26]||'',assignedTo:String(r[27]||r[20]||'')
  }));
}
function readUsers_() {
  return usersSheet_().getDataRange().getValues().slice(1).filter(r=>r[0] && r[3]===true)
    .map(r=>({email:r[0],name:r[1],role:r[2]}));
}
function saveCustomer(data) {
  const user=currentUser_(), d=data||{}, sh=sheet_(), values=sh.getDataRange().getValues();
  if (!String(d.name||'').trim()) throw new Error('Customer name is required.');
  const id=String(d.id||Utilities.getUuid());
  const idx=values.findIndex((r,i)=>i>0 && String(r[0])===id);
  let old=null;
  if(idx>0) { old=values[idx]; if(!canEdit_(user,old)) throw new Error('You cannot edit this customer.'); }
  const createdBy=old ? old[20] : user.email;
  const assignedTo=isManager_(user) ? String(d.assignedTo|| (old ? old[27] : createdBy)).toLowerCase() : user.email;
  if (!isManager_(user) && createdBy !== user.email) throw new Error('You can only create records for yourself.');
  const row=[
    id,String(d.phone||''),String(d.name).trim(),String(d.interest||''),dateInput_(d.visit),String(d.requirement||''),
    dateInput_(d.p1),old?old[7]:'',dateInput_(d.c1),old?old[9]:'In Progress',
    dateInput_(d.p2),old?old[11]:'',dateInput_(d.c2),old?old[13]:'Not Started',
    dateInput_(d.p3),old?old[15]:'',dateInput_(d.c3),old?old[17]:'Not Started',
    old?old[18]:'Stage 1',String(d.status|| (old?old[19]:'Active')),createdBy,
    old?old[21]:'',old?old[22]:'',old?old[23]:'',old?old[24]:new Date(),new Date(),old?old[26]||'':String(d.email||''),assignedTo
  ];
  if(old) sh.getRange(idx+1,1,1,row.length).setValues([row]); else sh.appendRow(row);
  return {ok:true,id:id};
}
function completeStage(id) {
  const user=currentUser_(), sh=sheet_(), values=sh.getDataRange().getValues();
  const idx=values.findIndex((r,i)=>i>0 && String(r[0])===String(id));
  if(idx<1) throw new Error('Customer not found.');
  const row=values[idx]; if(!canEdit_(user,row)) throw new Error('You cannot update this customer.');
  if(row[19]!=='Active') throw new Error('Only active customers can progress.');
  const stage=String(row[18]||'Stage 1'), now=new Date(), n=Number(stage.replace('Stage ',''));
  if(n<1 || n>3) throw new Error('No remaining stage.');
  const actualCol=[8,12,16][n-1], statusCol=[10,14,18][n-1], byCol=[22,23,24][n-1];
  if(row[actualCol-1]) throw new Error(stage+' is already completed.');
  sh.getRange(idx+1,actualCol).setValue(now);
  sh.getRange(idx+1,statusCol).setValue('Done');
  sh.getRange(idx+1,byCol).setValue(user.email);
  if(n===3) { sh.getRange(idx+1,19).setValue('End'); sh.getRange(idx+1,20).setValue('Completed'); }
  else { sh.getRange(idx+1,19).setValue('Stage '+(n+1)); sh.getRange(idx+1,[14,18][n-1]).setValue('In Progress'); }
  sh.getRange(idx+1,26).setValue(now);
  return {ok:true};
}
function updateStatus(id,status) {
  const user=currentUser_(), sh=sheet_(), values=sh.getDataRange().getValues();
  const idx=values.findIndex((r,i)=>i>0 && String(r[0])===String(id));
  if(idx<1) throw new Error('Customer not found.');
  if(!canEdit_(user,values[idx])) throw new Error('You cannot update this customer.');
  if(!['Active','Completed','Cancelled'].includes(status)) throw new Error('Invalid status.');
  sh.getRange(idx+1,20).setValue(status); sh.getRange(idx+1,26).setValue(new Date());
  return {ok:true};
}
function addStaff(name,email,role) {
  const user=currentUser_(); if(user.role!=='Admin') throw new Error('Only Admin can add users.');
  email=String(email||'').trim().toLowerCase(); name=String(name||'').trim();
  if(!email || !email.includes('@') || !name) throw new Error('Enter a valid email and name.');
  if(!['Staff','Manager'].includes(role)) throw new Error('Role must be Staff or Manager.');
  const sh=usersSheet_(), vals=sh.getDataRange().getValues();
  if(vals.slice(1).some(r=>String(r[0]).toLowerCase()===email)) throw new Error('That email is already listed.');
  sh.appendRow([email,name,role,true,new Date()]);
  return {ok:true};
}
function classify_(actual, committed) {
  if(!actual) return '';
  if(!committed) return 'On Time';
  const a=new Date(actual), c=new Date(committed);
  const ad=new Date(a.getFullYear(),a.getMonth(),a.getDate()).getTime();
  const cd=new Date(c.getFullYear(),c.getMonth(),c.getDate()).getTime();
  return ad<cd?'Early':ad===cd?'On Time':'Late';
}
function dateInput_(v) { return v ? new Date(String(v)+'T12:00:00') : ''; }
function date_(v) { return v instanceof Date ? Utilities.formatDate(v,Session.getScriptTimeZone()||'Asia/Kolkata','yyyy-MM-dd') : (v||''); }
