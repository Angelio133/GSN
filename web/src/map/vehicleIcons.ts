/**
 * Petites icônes de véhicules pour la carte : pastille ronde à la couleur du statut,
 * avec la silhouette blanche d'un bajaja ou d'un cyclo-pousse (vue de profil).
 * Dessinées une seule fois dans des canvas hors écran, puis recopiées à chaque image (très rapide).
 */
export type Kind = "bajaja" | "cyclo_pousse";

const BASE = 32; // taille de dessin (px CSS) ; l'icône est réduite selon le zoom

function drawBajaja(c: CanvasRenderingContext2D, color: string) {
  // Toit
  c.fillStyle = "#FFFFFF";
  c.beginPath();
  c.roundRect(-9, -8, 15, 2.4, 1.2);
  c.fill();
  // Cabine : arrière droit, pare-brise incliné vers l'avant
  c.beginPath();
  c.moveTo(-8.5, 4);
  c.lineTo(-8.5, -6);
  c.lineTo(4, -6);
  c.lineTo(8.5, 1);
  c.lineTo(9, 4);
  c.closePath();
  c.fill();
  // Fenêtre latérale (couleur de la pastille)
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(-2, -4.4);
  c.lineTo(3.2, -4.4);
  c.lineTo(6.4, 0.4);
  c.lineTo(-2, 0.4);
  c.closePath();
  c.fill();
  // Roues
  for (const x of [-5, 5.5]) {
    c.fillStyle = "#FFFFFF";
    c.beginPath();
    c.arc(x, 5.2, 2.8, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, 5.2, 1.1, 0, Math.PI * 2);
    c.fill();
  }
}

function drawCyclo(c: CanvasRenderingContext2D, color: string) {
  c.strokeStyle = "#FFFFFF";
  c.fillStyle = "#FFFFFF";
  c.lineCap = "round";
  c.lineJoin = "round";
  // Capote du siège passager (à l'arrière)
  c.beginPath();
  c.moveTo(-9.5, 0);
  c.quadraticCurveTo(-9.5, -8.5, -2, -8);
  c.lineTo(-2, -6);
  c.quadraticCurveTo(-7, -6, -7, 0);
  c.closePath();
  c.fill();
  // Siège
  c.beginPath();
  c.roundRect(-8.5, -1, 7.5, 3, 1.2);
  c.fill();
  // Cadre du vélo vers la roue avant
  c.lineWidth = 1.8;
  c.beginPath();
  c.moveTo(-3, 1.5);
  c.lineTo(3, 1.5);
  c.lineTo(6.5, 5.5);
  c.moveTo(3, 1.5);
  c.lineTo(5, -4);
  c.lineTo(7.5, -4);
  c.stroke();
  // Selle du cycliste
  c.beginPath();
  c.moveTo(-0.5, -2.5);
  c.lineTo(2.5, -2.5);
  c.stroke();
  c.beginPath();
  c.moveTo(1, -2.5);
  c.lineTo(1.5, 1.5);
  c.stroke();
  // Roues
  for (const x of [-5.5, 6.5]) {
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(x, 5.5, 2.6, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(x, 5.5, 0.8, 0, Math.PI * 2);
    c.fill();
  }
  void color;
}

/** Contour selon le type : turquoise pour les bajaja, bleu marine foncé pour les cyclo-pousse. */
export const OUTLINE: Record<Kind, string> = { bajaja: "#1FB6C1", cyclo_pousse: "#0F1F3D" };

/** Crée les icônes (2 types × couleurs de statut × 2 sens). */
export function buildIcons(colors: Record<string, string>, dpr: number) {
  const icons = new Map<string, HTMLCanvasElement>();
  for (const kind of ["bajaja", "cyclo_pousse"] as Kind[]) {
    for (const [status, color] of Object.entries(colors)) {
      for (const flip of [false, true]) {
        const cv = document.createElement("canvas");
        cv.width = cv.height = Math.round(BASE * dpr);
        const c = cv.getContext("2d")!;
        c.scale(dpr, dpr);
        c.translate(BASE / 2, BASE / 2);
        // Contour coloré (type), fin liseré blanc, pastille à la couleur du statut
        c.shadowColor = "rgba(15,31,61,0.35)";
        c.shadowBlur = 4;
        c.shadowOffsetY = 1.5;
        c.fillStyle = OUTLINE[kind];
        c.beginPath();
        c.arc(0, 0, 13.5, 0, Math.PI * 2);
        c.fill();
        c.shadowColor = "transparent";
        c.fillStyle = "#FFFFFF";
        c.beginPath();
        c.arc(0, 0, 11.2, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = color;
        c.beginPath();
        c.arc(0, 0, 10, 0, Math.PI * 2);
        c.fill();
        // Silhouette, retournée quand le véhicule roule vers la gauche de l'écran
        c.save();
        c.scale(flip ? -0.72 : 0.72, 0.72);
        if (kind === "bajaja") drawBajaja(c, color);
        else drawCyclo(c, color);
        c.restore();
        icons.set(`${kind}|${status}|${flip ? 1 : 0}`, cv);
      }
    }
  }
  return icons;
}