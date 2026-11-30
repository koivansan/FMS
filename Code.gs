const SHEET_NAME = 'FMS Customers';
const HEADERS = ['FMS Sr No','Phone Number','Customer Name','Interest','Store Visit Date','Specific Requirement','Stage 1 Planned','Stage 1 Actual','Stage 1 Committed Date','Stage 1 Status','Stage 2 Planned','Stage 2 Actual','Stage 2 Committed Date','Stage 2 Status','Stage 3 Planned','Stage 3 Actual','Stage 3 Committed Date','Stage 3 Status','Current Stage','Overall Status','Created By','Stage 1 Completed By','Stage 2 Completed By','Stage 3 Completed By','Created At','Updated At'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('Mumbai FMS');
}
function setupFms() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1,1,1,HEADERS.length).setFontWeight('bold');
  }
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  return 'Sheet ready: ' + ss.getUrl();
}
function sheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Run setupFms first.');
  return SpreadsheetApp.openById(id).getSheetByName(SHEET_NAME);
}
function email_() {
  const e = Session.getActiveUser().getEmail();
  if (!e) throw new Error('Google could not identify your account. Deploy as User accessing the web app and test with your Workspace settings.');
  return e;
}
function getCustomers() {
  email_();
  const v = sheet_().getDataRange().getValues();
  return v.slice(1).filter(r=>r[0]).map(r=>({
    id:r[0],phone:r[1],name:r[2],interest:r[3],visit:date_(r[4]),
    requirement:r[5],s1:r[9],s2:r[13],s3:r[17],stage:r[18],status:r[19]
  }));
}
function addCustomer(d) {
  const email=email_();
  if (!d.name) throw new Error('Customer name required.');
  const sh=sheet_(), id=sh.getLastRow(), now=new Date();
  sh.appendRow([id,d.phone||'',d.name,d.interest||'',d.visit||'',d.requirement||'',
    d.p1||'', '', d.c1||'', 'In Progress',
    d.p2||'', '', d.c2||'', 'Not Started',
    d.p3||'', '', d.c3||'', 'Not Started',
    'Stage 1','Active',email,'','','',now,now]);
  return id;
}
function finishStage(id) {
  const email=email_(), sh=sheet_(), vals=sh.getDataRange().getValues();
  const n=Number(id), i=vals.findIndex((r,k)=>k>0 && Number(r[0])===n);
  if(i<1) throw new Error('Customer not found.');
  const r=i+1, row=vals[i], stage=row[18];
  if(stage==='Stage 1') {
    sh.getRange(r,8).setValue(new Date()); sh.getRange(r,10).setValue('Done');
    sh.getRange(r,22).setValue(email); sh.getRange(r,14).setValue('In Progress'); sh.getRange(r,19).setValue('Stage 2');
  } else if(stage==='Stage 2') {
    sh.getRange(r,12).setValue(new Date()); sh.getRange(r,14).setValue('Done');
    sh.getRange(r,23).setValue(email); sh.getRange(r,18).setValue('In Progress'); sh.getRange(r,19).setValue('Stage 3');
  } else if(stage==='Stage 3') {
    sh.getRange(r,16).setValue(new Date()); sh.getRange(r,18).setValue('Done');
    sh.getRange(r,24).setValue(email); sh.getRange(r,19).setValue('End'); sh.getRange(r,20).setValue('Completed');
  } else throw new Error('Workflow already completed.');
  sh.getRange(r,26).setValue(new Date());
  return true;
}
function date_(v) {
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone()||'Asia/Kolkata','yyyy-MM-dd') : (v||'');
}