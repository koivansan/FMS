/**
 * Mumbai CMS 2.0 — Apps Script backend
 * Uses the existing seven-tab spreadsheet schema. No sheet is cleared or renamed.
 * Run setupDatabase() once, then create/reset users through the editor functions.
 */
const CONFIG = {
  SPREADSHEET_ID: '1nqwIzx_25odg2_WUKM3wWAbOSuiq8ecNjfWACV4EWyM',
  TIME_ZONE: 'Asia/Kolkata',
  SESSION_TTL_SECONDS: 21600,
  TASK_TIME: '09:00'
};
const SHEETS = {
  Staff: ['staff_id','staff_name','mobile','email','status','created_at'],
  Customers: ['customer_id','customer_name','mobile','interest','visit_mode','requirement','visit_date','current_stage','assigned_staff_id','created_by','created_at','updated_at'],
  FMS_Tasks: ['task_id','customer_id','stage','task_date','task_time','status','assigned_staff_id','created_at','completed_at','cancelled_at','cancelled_reason'],
  FMS_History: ['history_id','customer_id','task_id','event_type','stage','old_visit_date','new_visit_date','details','performed_by','created_at'],
  Users: ['user_id','username','password_hash','salt','role','staff_id','is_active','created_at'],
  Settings: ['setting_key','setting_value','updated_at'],
  Reports: ['report_id','report_type','generated_at','generated_by','parameters','result_json']
};

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Mumbai CMS 2.0')
    .addMetaTag('viewport','width=device-width, initial-scale=1');
}
function include(filename) { return HtmlService.createHtmlOutputFromFile(filename).getContent(); }

function setupDatabase() {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  Object.keys(SHEETS).forEach(function(name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const expected = SHEETS[name];
    if (sh.getLastRow() === 0) {
      sh.getRange(1,1,1,expected.length).setValues([expected]);
      sh.setFrozenRows(1);
      sh.getRange(1,1,1,expected.length).setFontWeight('bold');
    } else {
      const actual = sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(String);
      const missing = expected.filter(function(h){ return actual.indexOf(h) < 0; });
      if (missing.length) throw new Error('Header mismatch in '+name+'. Missing: '+missing.join(', ')+'. No data changed.');
    }
  });
  const settings = sheet_('Settings');
  if (settings.getLastRow() < 2) {
    settings.getRange(2,1,4,3).setValues([
      ['timezone',CONFIG.TIME_ZONE,new Date()],
      ['stage_1_offset_days','-2',new Date()],
      ['stage_2_offset_days','-1',new Date()],
      ['stage_task_time',CONFIG.TASK_TIME,new Date()]
    ]);
  }
  return 'Database checked. Existing data was preserved.';
}

/** Creates the first admin only when no active admin exists. Run from editor. */
function createFirstAdmin() {
  const ui = SpreadsheetApp.getUi();
  const users = rows_('Users');
  if (users.some(function(u){return String(u.role).toLowerCase()==='admin' && truth_(u.is_active);}))
    throw new Error('An active admin already exists.');
  const u = ui.prompt('Create admin','Enter username (3–40 letters/numbers/._-):',ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK) return;
  const username = u.getResponseText().trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('Invalid username.');
  const p = ui.prompt('Create admin','Enter password (minimum 12 characters):',ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  const password = p.getResponseText();
  if (password.length < 12) throw new Error('Password must be at least 12 characters.');
  const salt = Utilities.getUuid();
  append_('Users',[id_(),username,hash_(password,salt),salt,'admin','',true,new Date()]);
  ui.alert('Admin created successfully.');
}

/* ---------- Authentication ---------- */
function loginForUi(username,password) {
  try {
    const name = String(username||'').trim().toLowerCase();
    const user = rows_('Users').find(function(u){return String(u.username).toLowerCase()===name && truth_(u.is_active);});
    if (!user || hash_(String(password||''),String(user.salt)) !== String(user.password_hash))
      throw new Error('Invalid username or password.');
    const token = Utilities.getUuid()+Utilities.getUuid();
    const publicUser = {userId:user.user_id,username:user.username,role:String(user.role).toLowerCase(),staffId:user.staff_id||''};
    CacheService.getScriptCache().put('cms:'+token,JSON.stringify(publicUser),CONFIG.SESSION_TTL_SECONDS);
    return {ok:true,token:token,user:publicUser};
  } catch(e) { return {ok:false,error:String(e.message||e)}; }
}
function session_(token) {
  if (!token) throw new Error('Please log in.');
  const raw = CacheService.getScriptCache().get('cms:'+token);
  if (!raw) throw new Error('Session expired. Please log in again.');
  return JSON.parse(raw);
}
function logoutForUi(token) {
  if (token) CacheService.getScriptCache().remove('cms:'+token);
  return {ok:true};
}
function requireRole_(user,roles) {
  if (roles.indexOf(String(user.role).toLowerCase()) < 0) throw new Error('You are not authorized to perform this action.');
}

/* ---------- Dashboard and read APIs ---------- */
function getDashboardDataForUi(token) {
  try {
    const user = session_(token), data = dashboardData_(user);
    return {ok:true,user:{username:user.username,role:user.role},stats:{
      customers:data.customers.length,staff:data.staff.length,todayTasks:data.tasks.length
    }};
  } catch(e) { return {ok:false,error:String(e.message||e)}; }
}
function getDashboard(token) {
  const user = session_(token), d = dashboardData_(user);
  return {user:{name:user.username,email:user.username,role:capitalize_(user.role)},
    customers:d.customers,staff:d.staff,counts:d.counts};
}
function dashboardData_(user) {
  const allCustomers = rows_('Customers'), allStaff = rows_('Staff'), allTasks = rows_('FMS_Tasks');
  const role = String(user.role).toLowerCase();
  const visibleCustomers = role==='staff' ? allCustomers.filter(function(c){return String(c.assigned_staff_id)===String(user.staffId);}) : allCustomers;
  const visibleTasks = role==='staff' ? allTasks.filter(function(t){return String(t.assigned_staff_id)===String(user.staffId);}) : allTasks;
  const today = today_();
  const tasks = visibleTasks.filter(function(t){return String(t.status).toLowerCase()==='active' && String(t.task_date)===today;});
  const staffById = {}; allStaff.forEach(function(s){staffById[String(s.staff_id)]=s;});
  const customers = visibleCustomers.map(function(c){
    const ts = visibleTasks.filter(function(t){return String(t.customer_id)===String(c.customer_id);});
    const completed = ts.filter(function(t){return String(t.status).toLowerCase()==='completed';});
    const active = ts.find(function(t){return String(t.status).toLowerCase()==='active';});
    const assigned = staffById[String(c.assigned_staff_id)] || {};
    const result = {};
    [1,2,3].forEach(function(n){const t=ts.find(function(x){return Number(x.stage)===n;});result['s'+n]=t?capitalize_(t.status):'Pending';});
    return {id:c.customer_id,name:c.customer_name,phone:c.mobile,email:'',interest:c.interest,visit:c.visit_date,
      status:completed.length===3?'Completed':(String(c.status||'Active')==='Cancelled'?'Cancelled':'Active'),
      stage:active?'Stage '+active.stage:(completed.length===3?'Completed':'Stage '+(Number(c.current_stage)||1)),
      assignedTo:assigned.staff_name||c.assigned_staff_id,assignedStaffId:c.assigned_staff_id,
      createdBy:c.created_by,requirement:c.requirement,p1:taskDate_(ts,1),p2:taskDate_(ts,2),p3:taskDate_(ts,3),
      result1:result.s1,result2:result.s2,result3:result.s3};
  });
  const staff = allStaff.map(function(s){return {id:s.staff_id,name:s.staff_name,email:s.email,phone:s.mobile,status:s.status};});
  const completedCount = visibleTasks.filter(function(t){return String(t.status).toLowerCase()==='completed';}).length;
  const cancelledCount = visibleTasks.filter(function(t){return String(t.status).toLowerCase()==='cancelled';}).length;
  return {customers:customers,staff:staff,tasks:tasks,counts:{issued:visibleCustomers.length,
    pending:visibleTasks.filter(function(t){return ['active','queued'].indexOf(String(t.status).toLowerCase())>=0;}).length,
    completed:completedCount,cancelled:cancelledCount}};
}
function getModuleData(token,module) {
  const user=session_(token), role=String(user.role).toLowerCase();
  if (module==='customers') return dashboardData_(user).customers;
  if (module==='staff') {requireRole_(user,['admin','manager']);return dashboardData_(user).staff;}
  if (module==='tasks') return dashboardData_(user).tasks;
  if (module==='history') {
    const hist=rows_('FMS_History');
    return role==='staff'?hist.filter(function(h){return String(h.performed_by)===String(user.userId);}):hist;
  }
  if (module==='settings') {requireRole_(user,['admin']);return rows_('Settings');}
  throw new Error('Unknown module.');
}

/* ---------- Customer management ---------- */
function saveCustomer(token,d) {
  const user=session_(token), role=String(user.role).toLowerCase();
  requireRole_(user,['admin','manager','staff']);
  d=d||{};
  const name=String(d.name||'').trim(), mobile=String(d.phone||'').trim(), visit=parseDate_(d.visit||d.visitDate);
  if (!name || !mobile) throw new Error('Customer name and mobile are required.');
  let staffId=String(d.assignedStaffId||d.assignedTo||user.staffId||'');
  if (role==='staff') staffId=String(user.staffId||'');
  if (!staffId) throw new Error('Please assign a staff member.');
  const staff=rows_('Staff').find(function(s){return String(s.staff_id)===staffId && String(s.status).toLowerCase()!=='inactive';});
  if (!staff) throw new Error('Assigned staff member was not found or is inactive.');
  const lock=LockService.getScriptLock();lock.waitLock(15000);
  try {
    const now=new Date(), id=String(d.id||'');
    if (id) {
      const old=rows_('Customers').find(function(c){return String(c.customer_id)===id;});
      if (!old) throw new Error('Customer not found.');
      if (role==='staff' && String(old.assigned_staff_id)!==String(user.staffId)) throw new Error('Not authorized for this customer.');
      update_('Customers','customer_id',id,{customer_name:name,mobile:mobile,interest:String(d.interest||''),visit_mode:String(d.visitMode||old.visit_mode||'Store'),
        requirement:String(d.requirement||''),assigned_staff_id:staffId,updated_at:now});
      if (formatDate_(parseDate_(old.visit_date))!==formatDate_(visit)) rescheduleVisit_(user,id,visit,String(d.reason||'Customer visit date edited'));
      history_(id,'customer_updated','',String(old.visit_date),formatDate_(visit),'Customer details updated',user.userId);
      return {id:id,updated:true};
    }
    const customerId=id_();
    append_('Customers',[customerId,name,mobile,String(d.interest||''),String(d.visitMode||'Store'),String(d.requirement||''),formatDate_(visit),1,staffId,user.userId,now,now]);
    createSchedule_(customerId,1,visit,staffId);
    history_(customerId,'registered',1,'',formatDate_(visit),'Customer registered',user.userId);
    return {id:customerId,created:true};
  } finally {lock.releaseLock();}
}
function createSchedule_(customerId,startStage,visitDate,staffId) {
  for(let stage=startStage;stage<=3;stage++){
    const due=new Date(parseDate_(visitDate));due.setDate(due.getDate()-(stage===1?2:stage===2?1:0));
    append_('FMS_Tasks',[id_(),customerId,stage,formatDate_(due),CONFIG.TASK_TIME,stage===startStage?'active':'queued',staffId,new Date(),'','','']);
    history_(customerId,stage===startStage?'stage_activated':'stage_scheduled',stage,'',formatDate_(due),'Scheduled for '+CONFIG.TASK_TIME,userIdForSystem_());
  }
}
function completeStage(token,customerId) {
  const user=session_(token), lock=LockService.getScriptLock();lock.waitLock(15000);
  try {
    const ts=rows_('FMS_Tasks').filter(function(t){return String(t.customer_id)===String(customerId);});
    const active=ts.find(function(t){return String(t.status).toLowerCase()==='active';});
    if(!active) throw new Error('No active task found for this customer.');
    if(String(user.role).toLowerCase()==='staff' && String(active.assigned_staff_id)!==String(user.staffId)) throw new Error('Not authorized.');
    update_('FMS_Tasks','task_id',active.task_id,{status:'completed',completed_at:new Date()});
    history_(customerId,'task_completed',active.stage,'','','Stage '+active.stage+' completed',user.userId);
    const next=ts.filter(function(t){return Number(t.stage)>Number(active.stage)&&String(t.status).toLowerCase()==='queued';})
      .sort(function(a,b){return Number(a.stage)-Number(b.stage);})[0];
    if(next){update_('FMS_Tasks','task_id',next.task_id,{status:'active'});history_(customerId,'stage_activated',next.stage,'','','Previous stage completed',user.userId);}
    update_('Customers','customer_id',customerId,{current_stage:next?Number(next.stage):3,updated_at:new Date()});
    return {completed:true,nextStage:next?Number(next.stage):null};
  } finally {lock.releaseLock();}
}
function rescheduleVisit_(user,customerId,newDate,reason) {
  const customer=rows_('Customers').find(function(c){return String(c.customer_id)===String(customerId);});
  if(!customer) throw new Error('Customer not found.');
  if(String(user.role).toLowerCase()==='staff' && String(customer.assigned_staff_id)!==String(user.staffId)) throw new Error('Not authorized.');
  const date=parseDate_(newDate), tasks=rows_('FMS_Tasks').filter(function(t){return String(t.customer_id)===String(customerId);});
  const active=tasks.find(function(t){return String(t.status).toLowerCase()==='active';});
  const queued=tasks.filter(function(t){return String(t.status).toLowerCase()==='queued';});
  let start=active?Number(active.stage):(queued.length?Math.min.apply(null,queued.map(function(t){return Number(t.stage);})):4);
  if(start>3) throw new Error('All stages are complete.');
  tasks.filter(function(t){return ['active','queued'].indexOf(String(t.status).toLowerCase())>=0;}).forEach(function(t){
    update_('FMS_Tasks','task_id',t.task_id,{status:'cancelled',cancelled_at:new Date(),cancelled_reason:'Visit date changed'});
  });
  update_('Customers','customer_id',customerId,{visit_date:formatDate_(date),updated_at:new Date()});
  createSchedule_(customerId,start,date,customer.assigned_staff_id);
  history_(customerId,'visit_date_changed',start,customer.visit_date,formatDate_(date),reason||'Visit date changed',user.userId);
  return {updated:true};
}
function rescheduleCustomer(token,customerId,visitDate,reason) {
  const user=session_(token);return rescheduleVisit_(user,customerId,visitDate,reason);
}

/* ---------- Staff and user management ---------- */
function addStaff(token,name,email,role,password,mobile) {
  const user=session_(token);requireRole_(user,['admin','manager']);
  name=String(name||'').trim();email=String(email||'').trim().toLowerCase();role=String(role||'staff').toLowerCase();
  if(!name||!email||!password||password.length<12) throw new Error('Name, email and a password of at least 12 characters are required.');
  if(['staff','manager'].indexOf(role)<0) throw new Error('Invalid role.');
  if(rows_('Users').some(function(u){return String(u.username).toLowerCase()===email;})) throw new Error('A user with this email/username already exists.');
  const staffId=id_(),salt=Utilities.getUuid(),now=new Date();
  append_('Staff',[staffId,name,String(mobile||''),email,'Active',now]);
  append_('Users',[id_(),email,hash_(password,salt),salt,role,staffId,true,now]);
  return {staffId:staffId,created:true};
}

/* ---------- Reports and settings ---------- */
function getReports(token,fromDate,toDate) {
  const user=session_(token); requireRole_(user,['admin','manager']);
  const start=fromDate?parseDate_(fromDate):new Date(new Date().getFullYear(),new Date().getMonth(),1);
  const end=toDate?parseDate_(toDate):new Date();
  const staffById={};rows_('Staff').forEach(function(s){staffById[String(s.staff_id)]=s.staff_name;});
  const custById={};rows_('Customers').forEach(function(c){custById[String(c.customer_id)]=c.customer_name;});
  const allowed=rows_('FMS_History').filter(function(h){
    const dt=h.created_at instanceof Date?h.created_at:new Date(h.created_at);
    return String(h.event_type)==='task_completed' && dt>=start && dt<=new Date(end.getTime()+86400000-1);
  });
  const events=allowed.map(function(h){
    const staffUser=rows_('Users').find(function(u){return String(u.user_id)===String(h.performed_by);});
    return {date:formatDate_(new Date(h.created_at)),staff:staffUser?staffUser.username:(staffById[String(h.performed_by)]||'—'),
      customer:custById[String(h.customer_id)]||h.customer_id,stage:'Stage '+h.stage,result:'Completed'};
  });
  const totals={};events.forEach(function(e){totals[e.staff]=(totals[e.staff]||0)+1;});
  return {events:events,staff:Object.keys(totals).map(function(k){return {staff:k,total:totals[k]};})};
}
function saveSetting(token,key,value) {
  const user=session_(token);requireRole_(user,['admin']);
  const sh=sheet_('Settings'),data=sh.getDataRange().getValues(),h=data[0].map(String),ki=h.indexOf('setting_key');
  for(let i=1;i<data.length;i++) if(String(data[i][ki])===String(key)){update_('Settings','setting_key',key,{setting_value:String(value),updated_at:new Date()});return {updated:true};}
  append_('Settings',[String(key),String(value),new Date()]);return {created:true};
}

/* ---------- Shared spreadsheet helpers ---------- */
function history_(customerId,event,stage,oldDate,newDate,details,actor) {
  append_('FMS_History',[id_(),customerId,'',event,stage||'',oldDate||'',newDate||'',details||'',actor||'',new Date()]);
}
function sheet_(name){const s=SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(name);if(!s)throw new Error('Missing sheet '+name+'. Run setupDatabase().');return s;}
function rows_(name){
  const sh=sheet_(name);if(sh.getLastRow()<2)return [];
  const v=sh.getRange(1,1,sh.getLastRow(),sh.getLastColumn()).getValues(),h=v.shift().map(String);
  return v.filter(function(r){return r.some(function(x){return x!=='';});}).map(function(r){const o={};h.forEach(function(k,i){o[k]=r[i] instanceof Date?formatDate_(r[i]):r[i];});return o;});
}
function append_(name,row){sheet_(name).appendRow(row);}
function update_(name,key,value,changes){
  const sh=sheet_(name),v=sh.getDataRange().getValues(),h=v[0].map(String),ki=h.indexOf(key);
  if(ki<0)throw new Error('Missing column '+key+' in '+name);
  const n=v.findIndex(function(r,i){return i>0&&String(r[ki])===String(value);});
  if(n<1)throw new Error('Record not found in '+name);
  Object.keys(changes).forEach(function(k){const c=h.indexOf(k);if(c>=0)sh.getRange(n+1,c+1).setValue(changes[k]);});
}
function parseDate_(v){
  const s=v instanceof Date?Utilities.formatDate(v,CONFIG.TIME_ZONE,'yyyy-MM-dd'):String(v||'');
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(!m)throw new Error('Date must use YYYY-MM-DD.');
  const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]),12,0,0);
  if(formatDate_(d)!==s)throw new Error('Invalid date.');return d;
}
function formatDate_(d){return Utilities.formatDate(d instanceof Date?d:new Date(d),CONFIG.TIME_ZONE,'yyyy-MM-dd');}
function today_(){return Utilities.formatDate(new Date(),CONFIG.TIME_ZONE,'yyyy-MM-dd');}
function taskDate_(tasks,n){const t=tasks.find(function(x){return Number(x.stage)===n&&String(x.status).toLowerCase()!=='cancelled';});return t?String(t.task_date):'';}
function hash_(p,s){const b=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s+':'+p,Utilities.Charset.UTF_8);return b.map(function(x){return ('0'+((x+256)%256).toString(16)).slice(-2);}).join('');}
function truth_(v){return v===true||String(v).toLowerCase()==='true'||String(v)==='1'||String(v).toLowerCase()==='yes'||String(v).toLowerCase()==='active';}
function id_(){return Utilities.getUuid();}
function capitalize_(s){s=String(s||'');return s.charAt(0).toUpperCase()+s.slice(1).toLowerCase();}
function userIdForSystem_(){return 'system';}
