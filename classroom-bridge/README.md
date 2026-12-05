# FastNotes ← Google Classroom

ปุ่ม **Classroom** ใน FastNotes จะแสดงงานจาก Google Classroom ของคุณ แตะไฟล์แนบแล้วไฟล์จะเปิดบนกระดาษให้เขียนได้เลย ไม่ต้องดาวน์โหลดลง iPad ก่อน

การเชื่อมต่อใช้ **Google Apps Script ในบัญชีโรงเรียนของคุณเอง** แบบเดียวกับตัวแจ้งเตือน LINE ไฟล์ส่งตรงจาก Google มาที่แอป ไม่ผ่านเซิร์ฟเวอร์อื่น

- รองรับไฟล์ PDF, ภาพ และ Google Docs/Slides/Sheets (แปลงเป็น PDF ให้อัตโนมัติ)
- ถ้าครูตั้งให้ "ทำสำเนาให้นักเรียนแต่ละคน" ไฟล์ของคุณจะมีป้าย **ของฉัน**
- ระบบอ่านอย่างเดียว ไม่แก้ไขหรือส่งงานใน Classroom (ส่งงานเองผ่านลิงก์ "เปิดใน Classroom")

## ขั้นที่ 1 — สร้างโปรเจกต์ (ทำครั้งเดียว)

1. เปิด <https://script.google.com> ด้วย**บัญชีโรงเรียน** แล้วกด **New project** ตั้งชื่อเช่น `FastNotes Classroom`
2. ลบโค้ดเดิมใน `Code.gs` แล้ววางโค้ดจาก [Code.gs](Code.gs)
   แล้วกด **Services (+)** ทางซ้าย → เลือก **Google Classroom API** → **Add** (เป็นการเปิด Classroom API ให้โปรเจกต์ ถ้าข้ามขั้นนี้จะขึ้น `Google Classroom API has not been used in project …`)
3. ⚙️ **Project Settings** → ติ๊ก **Show "appsscript.json" manifest file in editor**
   จากนั้นเปิด `appsscript.json` แล้ววางเนื้อหาจาก [appsscript.json](appsscript.json) ทับทั้งหมด
4. เลือกฟังก์ชัน `setupKey` แล้วกด **Run** ครั้งแรกจะมีหน้าขอสิทธิ์ ให้กด **Allow**
   (ถ้ามีหน้า "Google hasn't verified this app" ให้กด **Advanced → Go to … (unsafe)** เพราะเป็นสคริปต์ของคุณเอง)
5. เปิด **Execution log** แล้วคัดลอก**รหัส** (ตัวอักษรยาว ๆ) เก็บไว้
6. (ไม่บังคับ) รัน `testList` เพื่อดูว่าดึงงานได้กี่ชิ้น

### เลือกเฉพาะบางห้อง (ไม่บังคับ)

ใส่ชื่อห้องใน `COURSES` บนสุดของ `Code.gs` (ชื่อต้องตรงกับใน Classroom) แล้วรัน `debugCourses` เพื่อดูว่าห้องไหนถูกนับ (✅) / ข้าม (⬜) ถ้าเว้นว่าง `[]` จะดึงทุกห้อง
แก้หลัง Deploy แล้ว ต้อง **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**

## ขั้นที่ 2 — Deploy เป็น Web app

1. **Deploy → New deployment** → ⚙️ เลือก **Web app**
   - *Execute as*: **Me**
   - *Who has access*: **Anyone**
2. กด **Deploy** แล้วคัดลอก **Web app URL** (ลงท้าย `/exec`)

> ถ้าไม่มีตัวเลือก **Anyone** แปลว่าโรงเรียนไม่อนุญาต ใช้วิธีนี้ไม่ได้

## ขั้นที่ 3 — เชื่อมใน FastNotes

1. เปิด FastNotes แล้วกดปุ่ม **Classroom** มุมขวาบน
2. วาง **Web app URL** และ**รหัส** แล้วกด **เชื่อมต่อ**
3. แอปจะจำการเชื่อมต่อไว้ในเครื่องนั้น (ทำครั้งเดียวต่อเครื่อง)

## ความปลอดภัย

- เว็บแอปจะตอบเฉพาะคำขอที่มีรหัสถูกต้อง และเปิดได้เฉพาะไฟล์ที่อยู่ในงาน Classroom ของคุณ
- อย่าแชร์ URL และรหัสให้คนอื่น ถ้าคิดว่ารหัสหลุด ให้รัน `setupKey` ใหม่ (รหัสเก่าจะใช้ไม่ได้ทันที) แล้วใส่รหัสใหม่ในแอป
- ถ้าจะเลิกใช้: **Deploy → Manage deployments → Archive**

## แก้ปัญหา

| อาการ | วิธีแก้ |
|---|---|
| `รหัสไม่ถูกต้อง` | คัดลอกรหัสจาก Log ใหม่ หรือรัน `setupKey` อีกครั้งแล้วใส่รหัสใหม่ |
| `ยังไม่ได้รัน setupKey` | รัน `setupKey` ใน Apps Script |
| `Google Classroom API has not been used in project …` | กด **Services (+)** → **Google Classroom API** → **Add** แล้วรอ 1–2 นาที |
| เชื่อมต่อไม่ได้ / Failed to fetch | เช็กว่า URL ลงท้าย `/exec` และ Deploy แบบ *Anyone* |
| แก้โค้ดแล้วไม่เปลี่ยน | **Deploy → Manage deployments → ✏️ → Version: New version → Deploy** |
| `The caller does not have permission` | ยังไม่ได้วาง `appsscript.json` แล้ว Run ใหม่เพื่อกด Allow |
| ไฟล์ Word / PowerPoint เปิดไม่ได้ | เปิดไฟล์นั้นใน Google Drive แล้ว **File → Save as Google Docs/Slides** ก่อน หรือดาวน์โหลดเป็น PDF |
