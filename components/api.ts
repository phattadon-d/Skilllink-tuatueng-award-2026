const messages: Record<string, string> = {
  UNKNOWN_CODE: "ไม่พบรหัสนี้ กรุณาตรวจรหัสพนักงานหรือติดต่อผู้จัดงาน",
  AUTH_REQUIRED: "กรุณายืนยันรหัสพนักงานเพื่อเข้าใช้งาน",
  BROWSER_REQUIRED: "ไม่พบสิทธิ์โหวตของเบราว์เซอร์ กรุณาเปิดใช้งานคุกกี้แล้วลองอีกครั้ง",
  CONFIRM_REQUIRED: "กรุณากรอกรหัสพนักงานและยืนยันชื่ออีกครั้ง",
  ADMIN_REQUIRED: "หน้านี้สำหรับผู้จัดงานที่ยืนยันรหัสผ่านแล้ว",
  WRONG_PASSWORD: "รหัสผ่านไม่ถูกต้อง",
  ROUND_CLOSED: "รอบนี้ปิดแล้ว",
  ROUND_CHANGED: "สถานะรอบเปลี่ยนแล้ว กรุณาตรวจสอบการ์ดแล้วลองอีกครั้ง",
  UNKNOWN_ROUND: "ไม่พบกิจกรรมโหวตนี้",
  ALREADY_VOTED: "คุณโหวตรอบนี้แล้ว",
  INVALID_CANDIDATE: "เลือกเพื่อนร่วมงานคนอื่นเพื่อส่งโหวต",
  ANOTHER_ROUND_OPEN: "กรุณาปิดรอบที่กำลังเปิดอยู่ก่อน",
  INVALID_IMAGE: "เปิดรูปนี้ไม่ได้ กรุณาเลือกไฟล์ JPG, PNG หรือ WebP",
  IMAGE_TOO_LARGE: "รูปใหญ่เกินไป กรุณาเลือกภาพอื่น",
  TOO_MANY_ATTEMPTS: "ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
  DUPLICATE_CODE: "รหัสพนักงานนี้ถูกใช้แล้ว",
  LAST_ORGANIZER: "ต้องมีผู้จัดงานที่ใช้งานได้อย่างน้อยหนึ่งคน",
  UNKNOWN_EVENT: "ไม่พบกิจกรรมนี้",
  ROSTER_FULL: "รายชื่อเต็มแล้ว รองรับพนักงานได้สูงสุด 50 คน",
  INVALID_INPUT: "กรุณาตรวจสอบข้อมูลแล้วลองอีกครั้ง",
};

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(messages[code] ?? "เชื่อมต่อไม่ได้ กรุณาลองอีกครั้ง");
    this.code = code;
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.code ?? "REQUEST_FAILED");
  return data;
}

export function post<T>(path: string, body: object = {}) {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Awards-Request": "1" },
    body: JSON.stringify(body),
  });
}

export async function photoUpload(file: File) {
  if (file.size <= 3_800_000) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new ApiError("INVALID_IMAGE");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", .8));
    if (!data || data.size > 3_800_000) throw new ApiError("IMAGE_TOO_LARGE");
    return data;
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError("INVALID_IMAGE");
  } finally {
    URL.revokeObjectURL(url);
  }
}
