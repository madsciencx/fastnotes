/**
 * FastNotes ← Google Classroom bridge
 *
 * Web app เล็ก ๆ ที่รันในบัญชีโรงเรียนของคุณเอง ให้ FastNotes ดึง
 *   - รายการงานใน Classroom (เฉพาะงานที่มอบหมายให้คุณ)
 *   - ไฟล์แนบของงาน (PDF / ภาพ / Google Docs·Slides·Sheets แปลงเป็น PDF)
 * มาเปิดเขียนได้ทันทีบน iPad โดยไม่ต้องดาวน์โหลดเอง
 *
 * ทุกคำขอต้องมีรหัส (FASTNOTES_KEY) ที่สร้างด้วย setupKey และเปิดได้เฉพาะไฟล์ที่อยู่ในงาน Classroom ของคุณ
 * วิธีตั้งค่าดูใน README.md
 */

const MAX_FILE_BYTES = 25 * 1024 * 1024; // ไฟล์ใหญ่กว่านี้ให้ดาวน์โหลดเอง
const LOOKBACK_DAYS = 120;               // งานที่อัปเดตย้อนหลังไม่เกินกี่วัน
const CLASSROOM_API = 'https://classroom.googleapis.com/v1/';
const DONE_STATES = { TURNED_IN: true, RETURNED: true };

// ห้องเรียนที่จะดึงงาน — ชื่อต้องตรงกับใน Classroom (ช่องว่างซ้ำ / ตัวพิมพ์เล็กใหญ่ไม่มีผล)
// เว้นว่าง [] = ทุกห้อง · แก้แล้วรัน debugCourses เพื่อเช็ก
const COURSES = [
];

// ===================== ตั้งค่าครั้งแรก =====================

/** รันครั้งเดียว: สร้างรหัสลับ แล้วคัดลอกจาก Log ไปใส่ใน FastNotes (รันซ้ำ = เปลี่ยนรหัสใหม่) */
function setupKey() {
  const key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  PropertiesService.getScriptProperties().setProperty('FASTNOTES_KEY', key);
  console.log('รหัสสำหรับ FastNotes (เก็บเป็นความลับ):\n%s', key);
}

/** ดูว่าห้องไหนถูกนับ (✅) / ข้าม (⬜) และชื่อใน COURSES ที่สะกดไม่ตรง */
function debugCourses() {
  const all = listAllParallel_([coursesUrl_()], () => 'courses').items[0];
  all.forEach(c => console.log('%s %s', wanted_(c.name) ? '✅' : '⬜', c.name));
  const names = all.map(c => normalizeName_(c.name));
  COURSES.filter(n => names.indexOf(normalizeName_(n)) < 0).forEach(n => console.warn('ไม่พบห้อง: %s', n));
}

/** ทดสอบใน editor: ดูว่าดึงงานได้กี่ชิ้น */
function testList() {
  const work = listWork_();
  console.log('พบ %s งาน (ยังไม่ส่ง %s)', work.items.length, work.items.filter(i => !i.done).length);
  work.items.slice(0, 10).forEach(i => console.log('- [%s] %s · ไฟล์ %s', i.course, i.title, i.files.length));
  if (work.errors.length) console.warn('ดึงไม่ได้: %s', work.errors.join(', '));
}

// ===================== Web app =====================

function doGet() {
  return ContentService.createTextOutput('FastNotes Classroom bridge ทำงานอยู่ · เปิดจากในแอป FastNotes');
}

/** FastNotes ส่ง POST แบบ text/plain: {"key":"…","action":"list"} หรือ {"key":"…","action":"file","id":"…"} */
function doPost(e) {
  let request = {};
  try { request = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { /* ข้อมูลเสีย */ }
  try {
    checkKey_(request.key);
    if (request.action === 'ping') return json_({ ok: true });
    if (request.action === 'list') return json_({ ok: true, ...listWork_() });
    if (request.action === 'file') return json_({ ok: true, file: fileData_(String(request.id || '')) });
    throw new Error('ไม่รู้จักคำสั่ง');
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function checkKey_(key) {
  const saved = PropertiesService.getScriptProperties().getProperty('FASTNOTES_KEY');
  if (!saved) throw new Error('ยังไม่ได้รัน setupKey ใน Apps Script');
  if (typeof key !== 'string' || key.length !== saved.length) throw new Error('รหัสไม่ถูกต้อง');
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ saved.charCodeAt(i);
  if (diff) throw new Error('รหัสไม่ถูกต้อง');
}

// ===================== Classroom =====================

function listWork_() {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 864e5);
  const list = courses_();
  const errors = [];

  // งานของทุกห้อง + สถานะการส่งของเรา ดึงพร้อมกันในรอบเดียว
  // courseWork เรียงจากอัปเดตล่าสุด: หยุดเปิดหน้าถัดไปเมื่อเลยช่วง LOOKBACK_DAYS แล้ว
  const workFields = 'courseWork(id,title,alternateLink,dueDate,dueTime,updateTime,materials(driveFile(driveFile(id,title)))),nextPageToken';
  const subFields = 'studentSubmissions(courseWorkId,state,late,assignmentSubmission(attachments(driveFile(id,title)))),nextPageToken';
  const urls = list.map(c => CLASSROOM_API + 'courses/' + c.id +
    '/courseWork?pageSize=100&orderBy=updateTime%20desc&fields=' + encodeURIComponent(workFields))
    .concat(list.map(c => CLASSROOM_API + 'courses/' + c.id +
    '/courseWork/-/studentSubmissions?userId=me&pageSize=100&fields=' + encodeURIComponent(subFields)));
  const all = listAllParallel_(urls, i => i < list.length ? 'courseWork' : 'studentSubmissions', (i, page) => {
    if (i >= list.length || !page.length) return false;
    const last = page[page.length - 1];
    return !!last.updateTime && new Date(last.updateTime) < since;
  });
  const n = list.length;

  const items = [];
  list.forEach((course, i) => {
    if (all.errors[i] || all.errors[n + i]) { errors.push(course.name); return; }
    const mine = {};
    all.items[n + i].forEach(s => { mine[s.courseWorkId] = s; });
    all.items[i].forEach(w => {
      const sub = mine[w.id];
      if (!sub) return; // ไม่ได้มอบหมายให้เรา
      if (w.updateTime && new Date(w.updateTime) < since && DONE_STATES[sub.state]) return;
      const files = [];
      const seen = {};
      const add = (f, own) => {
        if (!f || !f.id || seen[f.id]) return;
        seen[f.id] = true;
        files.push({ id: f.id, title: f.title || 'ไฟล์', mine: own });
      };
      ((sub.assignmentSubmission || {}).attachments || []).forEach(a => add(a.driveFile, true));
      (w.materials || []).forEach(m => add(m.driveFile && m.driveFile.driveFile, false));
      const due = classroomDue_(w);
      items.push({
        id: w.id, courseId: course.id, course: course.name, title: w.title || '(ไม่มีชื่องาน)',
        link: w.alternateLink || '', due: due ? due.toISOString() : null,
        done: !!DONE_STATES[sub.state], late: !!sub.late, files,
      });
    });
  });

  // จำไฟล์ที่อยู่ในงานไว้ 6 ชม. — คำสั่ง file เปิดได้เฉพาะไฟล์เหล่านี้
  const ids = {};
  items.forEach(it => it.files.forEach(f => { ids[f.id] = true; }));
  CacheService.getUserCache().put('fastnotes_files', JSON.stringify(Object.keys(ids)), 6 * 3600);
  return { items, errors };
}

/** ห้องที่เรียนอยู่ (แคช 6 ชม. — รายชื่อห้องแทบไม่เปลี่ยน ประหยัดเวลาไปหนึ่งรอบ) */
function courses_() {
  const cache = CacheService.getUserCache();
  const tag = 'fastnotes_courses_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(COURSES))).slice(0, 10);
  const hit = cache.get(tag);
  if (hit) return JSON.parse(hit);
  const courses = listAllParallel_([coursesUrl_()], () => 'courses');
  if (courses.errors[0]) throw new Error('ดึงรายชื่อห้องไม่ได้: ' + courses.errors[0]);
  const list = courses.items[0].filter(c => wanted_(c.name)).map(c => ({ id: c.id, name: c.name }));
  cache.put(tag, JSON.stringify(list), 6 * 3600);
  return list;
}

function coursesUrl_() {
  return CLASSROOM_API + 'courses?studentId=me&courseStates=ACTIVE&pageSize=100&fields=' +
    encodeURIComponent('courses(id,name),nextPageToken');
}

function normalizeName_(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function wanted_(name) {
  if (!COURSES.length) return true;
  const n = normalizeName_(name);
  return COURSES.some(c => normalizeName_(c) === n);
}

function allowedFile_(id) {
  const cached = CacheService.getUserCache().get('fastnotes_files');
  if (cached && JSON.parse(cached).indexOf(id) >= 0) return true;
  listWork_(); // แคชหมดอายุ — ดึงรายการใหม่แล้วเช็กอีกครั้ง
  const fresh = CacheService.getUserCache().get('fastnotes_files');
  return !!fresh && JSON.parse(fresh).indexOf(id) >= 0;
}

function fileData_(id) {
  if (!/^[\w-]{10,}$/.test(id)) throw new Error('รหัสไฟล์ไม่ถูกต้อง');
  if (!allowedFile_(id)) throw new Error('ไฟล์นี้ไม่ได้อยู่ในงาน Classroom ของคุณ');
  const file = DriveApp.getFileById(id);
  const mime = file.getMimeType();
  let blob, name = file.getName();
  if (mime.indexOf('application/vnd.google-apps.') === 0) {
    blob = file.getAs(MimeType.PDF);
    name += '.pdf';
  } else if (mime === 'application/pdf' || mime.indexOf('image/') === 0) {
    if (file.getSize() > MAX_FILE_BYTES) throw new Error('ไฟล์ใหญ่เกิน 25 MB — ดาวน์โหลดจาก Classroom แล้วเปิดเอง');
    blob = file.getBlob();
  } else {
    throw new Error('เปิดได้เฉพาะ PDF, ภาพ และ Google Docs/Slides/Sheets (ไฟล์นี้เป็น ' + mime + ')');
  }
  const bytes = blob.getBytes();
  if (bytes.length > MAX_FILE_BYTES) throw new Error('ไฟล์ใหญ่เกิน 25 MB — ดาวน์โหลดจาก Classroom แล้วเปิดเอง');
  return { name, mimeType: blob.getContentType(), data: Utilities.base64Encode(bytes) };
}

/** dueDate/dueTime ของ Classroom เป็นเวลา UTC */
function classroomDue_(w) {
  if (!w.dueDate) return null;
  const d = w.dueDate, t = w.dueTime || {};
  return new Date(Date.UTC(d.year, d.month - 1, d.day, t.hours || 0, t.minutes || 0));
}

/**
 * เรียกหลาย URL พร้อมกัน แล้วตาม nextPageToken จนครบ → { items:[...ต่อ URL], errors:[...] }
 * field(i) = ชื่อช่องรายการของ URL ที่ i · stop(i, page) = true เพื่อไม่ต้องเปิดหน้าถัดไป
 */
function listAllParallel_(urls, field, stop) {
  const items = urls.map(() => []);
  const errors = urls.map(() => null);
  let pending = urls.map((url, i) => ({ i, url }));
  while (pending.length) {
    const results = fetchAllJson_(pending.map(p => p.url));
    const next = [];
    results.forEach((r, k) => {
      const p = pending[k];
      if (r.error) { errors[p.i] = r.error; return; }
      const page = r.data[field(p.i)] || [];
      page.forEach(x => items[p.i].push(x));
      if (r.data.nextPageToken && !(stop && stop(p.i, page))) next.push({ i: p.i, url: urls[p.i] + '&pageToken=' + encodeURIComponent(r.data.nextPageToken) });
    });
    pending = next;
  }
  return { items, errors };
}

/** fetchAll + ลองใหม่เมื่อเจอ error ชั่วคราว (429 / 5xx) */
function fetchAllJson_(urls) {
  const results = new Array(urls.length);
  const delays = [1000, 3000, 6000];
  const headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  let pending = urls.map((_, i) => i);
  for (let attempt = 0; pending.length; attempt++) {
    const responses = UrlFetchApp.fetchAll(pending.map(i => ({ url: urls[i], headers, muteHttpExceptions: true })));
    const retry = [];
    responses.forEach((res, k) => {
      const i = pending[k], code = res.getResponseCode();
      if (code === 200) { results[i] = { data: JSON.parse(res.getContentText() || '{}') }; return; }
      if ((code === 429 || code >= 500) && attempt < delays.length) { retry.push(i); return; }
      let msg = res.getContentText();
      try { msg = JSON.parse(msg).error.message; } catch (e) { /* ข้อความดิบ */ }
      results[i] = { error: code + ' ' + msg };
    });
    if (retry.length) Utilities.sleep(delays[attempt]);
    pending = retry;
  }
  return results;
}
