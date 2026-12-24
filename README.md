# skilllink tuatueng award 2026

ระบบโหวตงานปีใหม่วันที่ 24 ธันวาคม 2026 ใช้ React, Vite, Express, Prisma และ PostgreSQL 18 รองรับรายชื่อพนักงานสูงสุด 50 คน และหนึ่งโหวตต่อเบราว์เซอร์ในแต่ละรอบ

## เปิดด้วย Docker

คัดลอก `.env.example` เป็น `.env` หากยังไม่มี แล้วตั้ง `SESSION_SECRET` และ `ORGANIZER_PASSWORD` ตามด้านล่าง จากนั้นรัน

```powershell
docker compose up -d --build --wait
```

เปิด [localhost:3100](http://localhost:3100) service `app` ใช้ Express เสิร์ฟหน้า React และ API บนโดเมนเดียวกัน และใช้ Prisma อัปเดต schema ก่อนเริ่มรับคำขอ ฐานข้อมูลและรูปที่อัปโหลดเก็บใน Docker volumes ตั้ง `APP_PORT` ใน `.env` เพื่อเปลี่ยนพอร์ตบนเครื่อง

กิจกรรมเริ่มต้นคือ `skilllink tuatueng award 2026` มี 2 รอบ ได้แก่ ผู้ชนะการแต่งกาย และขวัญใจมหาชน ใช้บัญชีผู้จัดการระบบและรหัสผ่าน `ORGANIZER_PASSWORD` จาก `.env` เพื่อเข้าที่ `/admin`

ในหน้าผู้จัดงาน กด **สร้างโหวตกิจกรรม** แล้วกรอกชื่อและคำอธิบาย ระบบจะเพิ่มการ์ดในรายการเดียวกันและกำหนดหมายเลขรอบให้ การ์ดใหม่เริ่มในสถานะยังไม่เปิด กด **เปิดรอบ** ที่การ์ดเพื่อให้ทุกคนโหวตผ่าน QR เดิม เปิดได้ทีละรอบ จัดการรหัส ชื่อ บทบาท สถานะใช้งาน และรูปพนักงานได้ในหน้าเดียวกัน การปิดใช้งานบัญชีจะยุติสิทธิ์เข้าใช้และโหวต โดยเก็บคะแนนเดิมไว้

ใน **จัดการพนักงาน → นำเข้าจาก Excel** สามารถดาวน์โหลดเทมเพลต .xlsx และตรวจตัวอย่างก่อนยืนยัน แผ่นงานแรกใช้หัวคอลัมน์ `emp_code`, `first_name`, `last_name` หรือ `รหัสพนักงาน`, `ชื่อ`, `นามสกุล` และเพิ่ม `nickname` หรือ `ชื่อเล่น` ได้ ตั้งรหัสพนักงานเป็นชนิดข้อความเพื่อเก็บเลขศูนย์นำหน้า ระบบอัปเดตชื่อหรือนามสกุลของรหัสเดิม และอัปเดตชื่อเล่นเมื่อมีคอลัมน์นี้ โดยใช้จำนวนสูงสุด 50 บัญชีรวมกับรายชื่อที่มีอยู่

หากมีไฟล์รายชื่อจริงแล้ว ให้ส่ง JSON ผ่าน stdin ของ container โดยไม่ต้องคัดลอกไฟล์เข้าอิมเมจ

```powershell
$previousEncoding = $OutputEncoding
try {
  $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  Get-Content -Raw -Encoding UTF8 'C:/path/to/private-roster.json' |
    docker compose exec -T app npm run db:roster -- /dev/stdin
} finally {
  $OutputEncoding = $previousEncoding
}
```

## เปิดด้วย Node.js ในเครื่อง

ต้องมี Node.js 24, npm และ Docker Desktop

```powershell
Copy-Item .env.example .env
docker compose up -d --wait postgres
npm ci
npm run db:setup
```

ตั้ง `SESSION_SECRET` และ `ORGANIZER_PASSWORD` ใน `.env` คำสั่ง `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` สร้างค่าให้คัดลอกไปใช้ได้ รหัสผู้จัดงานเป็นรหัสร่วมสำหรับพนักงาน role `organizer` และต้องยาวอย่างน้อย 4 ตัวอักษร

เตรียมรายชื่อจริงเป็น JSON และเก็บไฟล์ไว้นอก Git ใช้รหัสพนักงานเป็นข้อความเพื่อเก็บเลขศูนย์ที่ขึ้นต้น

```json
[
  { "emp_code": "001", "first_name": "สมหญิง", "last_name": "ตัวอย่าง", "role": "organizer" },
  { "emp_code": "002", "first_name": "สมชาย", "last_name": "ตัวอย่าง", "role": "employee" }
]
```

```powershell
npm run db:roster -- <path-to-private-roster.json>
npm run dev
```

เปิด [localhost:3000](http://localhost:3000) คำสั่ง `npm run dev` ใช้ Vite ให้หน้า React โหลดการเปลี่ยนแปลงในระหว่างพัฒนา โดย Express ยังรับคำขอ API ที่พอร์ตเดียวกัน สำหรับรันงานที่ build แล้วใช้ `npm run build` แล้วตามด้วย `npm start` ผู้ควบคุมงานเข้าสู่ระบบที่ `/admin` รูปในเครื่องอยู่ที่ `.local/photos` ส่วน Vercel ใช้ Blob แบบ private

QR เดียวเปิดหน้า `/` ให้พนักงานเลือกและส่งโหวตได้โดยไม่ต้องเข้าสู่ระบบ ระบบจำสิทธิ์จากคุกกี้และรับหนึ่งโหวตต่อเบราว์เซอร์ในแต่ละรอบ การเปลี่ยนเครื่อง เปลี่ยนเบราว์เซอร์ หรือล้างคุกกี้จะได้สิทธิ์ใหม่ ระบบไม่ได้ระบุตัวผู้โหวตจึงตรวจการโหวตให้ตัวเองไม่ได้ หน้าโหวตของรอบที่เปิดแสดงชื่อ ชื่อเล่น และรูปของผู้เข้าร่วม ช่อง **ผู้ควบคุมงาน** ในเมนูเปิดหน้าเข้าสู่ระบบ `/admin`

หน้า `/scores` แสดงคะแนนสดของรอบที่เปิดให้ทุกคนดูได้ รวมถึงชื่อและรูปของคนที่ได้คะแนน ผลรอบที่ปิดแล้วและหน้าจัดการรายชื่อยังต้องเข้าสู่ระบบ

## ขึ้นระบบจริง

อ่าน [คู่มือติดตั้งบน Vercel](./DEPLOY-VERCEL.md) สำหรับขั้นตอนตั้งค่าโปรเจกต์ ฐานข้อมูล บัญชีผู้จัดการระบบ และ QR สำหรับใช้งานจริง

1. สร้าง Neon PostgreSQL 18 ในสิงคโปร์ สำรองไฟล์รายชื่อ แล้วตั้ง History window เป็น 0 ก่อนสร้างข้อมูลโหวต ตรวจค่าที่บันทึกแล้วและลอง Time Travel จากช่วงก่อนปิดรอบระหว่างการซ้อม ตรวจด้วยว่าไม่มี snapshot, branch สำเนา, CDC หรือ log drain ที่เก็บข้อมูลระหว่างรอบ [Neon History window](https://neon.com/docs/postgres/backup-restore/history-window)
2. สร้าง Vercel project แบบ Vite จากโฟลเดอร์หลัก ตั้ง Node.js 24 และยืนยันว่าแผนที่ใช้รองรับงานบริษัท React build อยู่ใน `dist` และ Express API ใช้ Vercel Function ใน `api/` บนโดเมนเดียวกัน `vercel.json` ตั้ง Function region เป็น Singapore (`sin1`) [Vite บน Vercel](https://vercel.com/docs/frameworks/frontend/vite) · [Vercel Function regions](https://vercel.com/docs/functions/configuring-functions/region)
3. เชื่อม Vercel Blob แบบ private ตั้ง `BLOB_READ_WRITE_TOKEN`, `SESSION_SECRET`, `ORGANIZER_PASSWORD` และ `DATABASE_URL` แบบ pooled สำหรับแอป ในเครื่องผู้ดูแลให้ใช้ `DIRECT_DATABASE_URL` ของฐานข้อมูลจริงสำหรับ migration และนำเข้ารายชื่อ แยกฐานข้อมูลและ secrets ของ preview ออกจาก production [Vercel Blob SDK](https://vercel.com/docs/vercel-blob/using-blob-sdk)
4. ใช้ `npm run db:setup` และ `npm run db:roster -- <path-to-private-roster.json>` กับฐานข้อมูลจริง ก่อนส่ง URL ให้ผู้จัดงานทดสอบและอัปโหลดรูป
5. ภายใน 29 ธันวาคม 2026 ซ้อมเปิด–ปิดทั้งสองรอบจากมือถือผู้จัด ใช้ iPhone และ Android ผ่านเน็ตมือถือ วัดการเปลี่ยนรอบและคะแนนบนมือถือ 3 เครื่องให้ได้ภายใน 3 วินาที ทดสอบ 50 คนพร้อมกันในรอบเดียวและตรวจว่าคะแนนรวมเป็น 50 ตรวจการจับคู่จาก `xmin`, ลำดับ `ctid`, UUID และประวัติของผู้ให้บริการบนฐานข้อมูลจริง รวมถึงปิดที่ 30 โหวตแล้วเปิดใหม่อีก 20 โหวต
6. เมื่อซ้อมเสร็จและปิดทุกรอบแล้ว ล้างโหวตด้วย `npm run db:reset -- --confirm-rehearsal-reset` คำสั่งนี้ลบโหวตของกิจกรรมที่ใช้งานอยู่ ตรวจว่าทั้งสองรอบเป็นสถานะยังไม่เปิดและมีคะแนน 0 แล้วสร้าง QR ด้วย `npm run qr -- https://<event-domain>`

## ขอบเขตการปิดตัวตน

ขณะเปิดรอบ `question_browser` เก็บสถานะกับเวลาโหวตต่อเบราว์เซอร์ และ `vote_point` เก็บคำตอบพร้อม UUID v4 ทั้งสองรายการบันทึกใน transaction เดียวกัน ข้อมูลจากระบบโหวตเดิมใช้ `question_user` ผู้ที่ดูฐานข้อมูลระหว่างเปิดรอบสามารถเทียบ `xmin` และผู้ที่ดูคะแนนสดสามารถอนุมานจากคะแนนที่เปลี่ยนได้ ฝั่งแอปไม่บันทึก request body หรือคะแนน และรูปพนักงานส่งรวมในคำขอเดียว ตรวจการตั้งค่า logging ของผู้ให้บริการให้ไม่เก็บ SQL parameters, request body หรือรายละเอียดข้อผิดพลาดจาก SQL

เมื่อปิดรอบ PostgreSQL รวมคะแนน ล้างพื้นที่ตารางคำตอบเดิม แล้วเขียนคำตอบจากคะแนนรวมใหม่ในลำดับสุ่มด้วย UUID ใหม่ใน transaction เดียว การอ่านแถวปัจจุบันจึงเชื่อมคำตอบกับผู้โหวตผ่าน `xmin` หรือลำดับการบันทึกเดิมไม่ได้ ผลคะแนนและเวลาโหวตยังคงอยู่ รวมถึงเมื่อเปิดรอบเดิมอีกครั้ง

ข้อกำหนด R22 ในความหมายที่ว่าผู้ดูแลต้องเดาได้เท่าการสุ่มทุกกรณียังทำไม่ได้ ตัวอย่างเช่น ถ้ามีผู้โหวตสองคนและทั้งคู่ได้คนละหนึ่งคะแนน กติกาห้ามโหวตให้ตัวเองบอกได้ทันทีว่าใครโหวตให้ใคร หากมีสำเนาคะแนนก่อนเปิดรอบซ้ำ ก็สามารถใช้ส่วนต่างของคะแนนหลังปิดรอบซ้ำเพื่ออนุมานได้ การปิด History window จำกัดการย้อนดูผ่านบริการ Neon ส่วนการเข้าถึง WAL, สำเนาข้อมูล หรือผลคะแนนที่บันทึกไว้ต้องควบคุมที่ระบบปฏิบัติการและผู้ให้บริการ นัดตรวจ R22 กับผู้จัดก่อนใช้งานจริง

กำหนดวันลบโหวตและรูปพนักงานกับเจ้าของงานก่อนเปิดใช้งาน ส่วนหมายเหตุท้ายฟอร์มรอข้อความฉบับเต็มจากผู้จัดงาน

## ทดสอบ

```powershell
npm run typecheck
npm run build
docker compose exec -T postgres createdb -U postgres new_year_test
$env:TEST_DATABASE_URL = 'postgresql://postgres:local_new_year@127.0.0.1:55432/new_year_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:setup
npm run start -- --hostname 127.0.0.1 --port 3005
```

จากอีก terminal ตั้ง `TEST_DATABASE_URL` เป็นค่าเดียวกันและใช้ `npm run test:integration` ชุดทดสอบใช้ข้อมูลสมมติใน `new_year_test` ตรวจการยืนยันตัวตน โหวตซ้ำ rollback 50 โหวตพร้อมกัน ปิดแล้วเปิดใหม่ การเขียนคำตอบใหม่ 20 ครั้ง และการอัปโหลดรูปแบบ private ผ่าน API
