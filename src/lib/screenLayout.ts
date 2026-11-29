// Placar: which layout to show and the "Diagnóstico de tela" text
// (docs/MODO-CAMERA.md §6). Pure, no imports: unit-tested by Node
// (tests/screenLayout.test.ts).
//
// Four separate things — never mixed up:
//  1. physical position of the device (sensors: NOT read here);
//  2. area the browser gives the page (innerWidth/innerHeight, visualViewport);
//  3. the scoreboard layout chosen from (2) and the operator's preference;
//  4. full screen / orientation lock requests (may be refused or missing).

export type LayoutPref = "auto" | "camera" | "padrao";
export const LAYOUT_PREF_KEY = "lbl:placar:layout2";

export function parseLayoutPref(v: unknown): LayoutPref {
  return v === "camera" || v === "padrao" ? v : "auto";
}

/** Landscape = the AREA the page actually has is wider than tall (not window.screen, not sensors). */
export function isLandscapeArea(w: number, h: number): boolean {
  return w > 0 && h > 0 && w > h;
}

/** "auto": camera layout when the page area is horizontal; otherwise as chosen. */
export function chooseLayout(pref: LayoutPref, landscape: boolean): "camera" | "padrao" {
  if (pref === "camera") return "camera";
  if (pref === "padrao") return "padrao";
  return landscape ? "camera" : "padrao";
}

export const ROTATE_HINT = "Ative a rotação automática do celular e gire o aparelho.";
/** Installed app (icon) created while the manifest said "portrait": Android keeps it upright until it updates the app. */
export const OLD_ICON_HINT = "Se você abriu pelo ícone instalado, ele pode estar com uma configuração antiga que trava em retrato: abra o site pelo navegador ou remova e adicione o ícone de novo.";
export const LOCK_FAILED = "Não foi possível girar automaticamente. Ative a rotação automática e deite o aparelho.";

export type ScreenInfo = {
  innerWidth: number;
  innerHeight: number;
  docWidth?: number;
  docHeight?: number;
  visualScale?: number | null;
  visualWidth: number | null;
  visualHeight: number | null;
  mqLandscape: boolean | null;
  orientationType: string | null;
  orientationAngle: number | null;
  fullscreenElement: string | null;
  canFullscreen: boolean;
  canLock: boolean;
  standalone: boolean;
};

/** Plain-text diagnostics — technical facts only (no tokens, credentials or personal data). */
export function diagnosticsText(i: ScreenInfo, extra: { layout: string; pref: LayoutPref; version: string; lastError: string | null; userAgent: string; forced?: boolean; physical?: string | null }): string {
  const yn = (b: boolean | null) => (b == null ? "indisponível" : b ? "sim" : "não");
  const b = browserOf(extra.userAgent);
  return [
    "Diagnóstico de tela — placar LBL",
    `Navegador: ${b.browser}${b.version ? ` ${b.version}` : ""} · Android: ${b.android ?? "não informado"}`,
    `Janela (innerWidth × innerHeight): ${i.innerWidth} × ${i.innerHeight} → ${isLandscapeArea(i.innerWidth, i.innerHeight) ? "horizontal" : "vertical"}`,
    `documentElement: ${i.docWidth ?? "?"} × ${i.docHeight ?? "?"}`,
    `Área visual (visualViewport): ${i.visualWidth != null ? `${Math.round(i.visualWidth)} × ${Math.round(i.visualHeight ?? 0)}${i.visualScale != null ? ` · escala ${i.visualScale}` : ""}` : "indisponível"}`,
    `Posição física (sensor, só informativo): ${extra.physical ?? "indisponível"}`,
    `matchMedia (orientation: landscape): ${yn(i.mqLandscape)}`,
    `screen.orientation: ${i.orientationType ?? "indisponível"}${i.orientationAngle != null ? ` (${i.orientationAngle}°)` : ""}`,
    `Em tela cheia: ${i.fullscreenElement ?? "não"}`,
    `requestFullscreen disponível: ${yn(i.canFullscreen)}`,
    `screen.orientation.lock disponível: ${yn(i.canLock)}`,
    `Aplicativo instalado (standalone): ${yn(i.standalone)}`,
    `Layout escolhido: ${extra.layout} · preferência salva: ${extra.pref}${extra.forced ? " · padrão fixado nesta sessão" : ""}`,
    `Versão do aplicativo: ${extra.version}`,
    `Último erro de tela cheia/orientação: ${extra.lastError ?? "nenhum"}`,
    `User agent: ${extra.userAgent}`,
  ].join("\n");
}

/** Error → "Name: message" for the diagnostics (never shown as a success). */
export function describeError(e: unknown): string {
  if (e && typeof e === "object") {
    const n = "name" in e ? String((e as { name: unknown }).name) : "Erro";
    const m = "message" in e ? String((e as { message: unknown }).message) : "";
    return `${n}${m ? `: ${m}` : ""}`.slice(0, 200);
  }
  return String(e).slice(0, 200);
}

/** Browser name/version and Android version from the user agent (Chrome reduces it to "Android 10; K"). */
export function browserOf(ua: string): { browser: string; version: string | null; android: string | null } {
  const m = (re: RegExp) => ua.match(re)?.[1] ?? null;
  const android = m(/Android ([\d.]+)/);
  const androidOut = android === "10" && /Android 10; K\)/.test(ua) ? "oculto pelo Chrome (UA reduzido)" : android;
  if (/SamsungBrowser\//.test(ua)) return { browser: "Samsung Internet", version: m(/SamsungBrowser\/([\d.]+)/), android: androidOut };
  if (/EdgA?\//.test(ua)) return { browser: "Edge", version: m(/EdgA?\/([\d.]+)/), android: androidOut };
  if (/Firefox\//.test(ua)) return { browser: "Firefox", version: m(/Firefox\/([\d.]+)/), android: androidOut };
  if (/OPR\//.test(ua)) return { browser: "Opera", version: m(/OPR\/([\d.]+)/), android: androidOut };
  if (/; wv\)/.test(ua)) return { browser: "WebView (app)", version: m(/Chrome\/([\d.]+)/), android: androidOut };
  if (/Chrome\//.test(ua)) return { browser: "Chrome", version: m(/Chrome\/([\d.]+)/), android: androidOut };
  if (/Safari\//.test(ua)) return { browser: "Safari", version: m(/Version\/([\d.]+)/), android: androidOut };
  return { browser: "desconhecido", version: null, android: androidOut };
}

/**
 * Physical position from the motion sensor (DeviceOrientation beta/gamma) —
 * ONLY to explain "the phone is lying down but the page stays upright"; the
 * layout never depends on it.
 */
export function physicalPosition(beta: number | null | undefined, gamma: number | null | undefined): "deitado" | "em pé" | "plano" | null {
  if (beta == null || gamma == null) return null;
  const b = Math.abs(beta), g = Math.abs(gamma);
  if (b < 25 && g < 25) return "plano";
  return g > b ? "deitado" : "em pé";
}
