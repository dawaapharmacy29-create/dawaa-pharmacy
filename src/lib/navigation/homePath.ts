// الصفحة الرئيسية الفعلية لكل مستخدم: «/» بيحوّل بعض الأدوار لصفحة تانية (د علياء → مهام خدمة العملاء،
// المساعدين → صفحتهم). بنفتكرها عشان زرار «رجوع» مايرجّعش المستخدم لنفس الصفحة اللي هو فيها.
const KEY = 'dawaa_home_path';

export function rememberHomePath(path: string): string {
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    // sessionStorage مش متاح: الرجوع بيستخدم «/».
  }
  return path;
}

export function homePath(): string {
  try {
    return sessionStorage.getItem(KEY) || '/';
  } catch {
    return '/';
  }
}

/** Where «رجوع» goes: the previous page inside the app if there is one, otherwise home; null on home itself. */
export function backTarget(
  historyIndex: number | undefined,
  pathname: string,
  home: string
): -1 | string | null {
  if ((historyIndex ?? 0) > 0) return -1;
  return pathname === home || pathname === '/' ? null : home;
}
