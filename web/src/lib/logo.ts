/**
 * Prépare le logo d'un coach dans son navigateur : marges enlevées, fond blanc rendu transparent, taille raisonnable,
 * icône carrée pour l'app installée, et ses couleurs principales (à proposer comme couleur de marque).
 * Le résultat est toujours un PNG redessiné : le fichier d'origine (SVG compris) n'est jamais envoyé tel quel.
 */
export type PreparedLogo = { logo: string; icon: string; light: boolean; colors: string[] };

const MAX_W = 720;
const MAX_H = 360;

const canvasOf = (w: number, h: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
};

function load(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => (resolve(img), setTimeout(() => URL.revokeObjectURL(url), 0));
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error("Cette image ne peut pas être lue. Essaie un fichier PNG, JPEG ou SVG.")));
    img.src = url;
  });
}

/** Un logo enregistré sur fond blanc (JPEG) : le blanc relié aux bords devient transparent, pas celui du dessin. */
function clearWhiteBackground(d: ImageData): void {
  const { data, width: w, height: h } = d;
  const white = (i: number) => data[i + 3] > 250 && Math.min(data[i], data[i + 1], data[i + 2]) > 240;
  const corners = [0, w - 1, (h - 1) * w, h * w - 1];
  if (!corners.every((p) => white(p * 4))) return;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (p: number) => {
    if (!seen[p] && white(p * 4)) {
      seen[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) (push(x), push((h - 1) * w + x));
  for (let y = 0; y < h; y++) (push(y * w), push(y * w + w - 1));
  while (stack.length) {
    const p = stack.pop()!;
    data[p * 4 + 3] = 0;
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < w * (h - 1)) push(p + w);
  }
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Les couleurs vives les plus présentes (les gris, noirs et blancs ne font pas une couleur de marque). */
function mainColors(data: Uint8ClampedArray): string[] {
  let total = 0;
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
    total++;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bin.n++;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bins.set(key, bin);
  }
  const out: { r: number; g: number; b: number }[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.n - a.n)) {
    // Moins de 4 % du dessin : un bord adouci, pas une couleur du logo.
    if (bin.n < total * 0.04) break;
    const c = { r: bin.r / bin.n, g: bin.g / bin.n, b: bin.b / bin.n };
    if (out.every((o) => Math.abs(o.r - c.r) + Math.abs(o.g - c.g) + Math.abs(o.b - c.b) > 110)) out.push(c);
    if (out.length === 3) break;
  }
  return out.map((c) => hex(c.r, c.g, c.b));
}

const base64 = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/png').split(',')[1];

export async function prepareLogo(file: File): Promise<PreparedLogo> {
  if (file.size > 15 * 1024 * 1024) throw new Error('Ce fichier est trop lourd (15 Mo au plus).');
  const img = await load(file);
  // Un SVG sans taille annoncée vaut 0 × 0 : on lui en donne une.
  const iw = img.naturalWidth || 1000;
  const ih = img.naturalHeight || 1000;
  const work = Math.min(1, 1400 / Math.max(iw, ih));
  const a = canvasOf(iw * work, ih * work);
  a.ctx.drawImage(img, 0, 0, a.canvas.width, a.canvas.height);
  const d = a.ctx.getImageData(0, 0, a.canvas.width, a.canvas.height);
  clearWhiteBackground(d);
  a.ctx.putImageData(d, 0, 0);

  let [x0, y0, x1, y1] = [d.width, d.height, -1, -1];
  let light = 0;
  let solid = 0;
  for (let y = 0; y < d.height; y++)
    for (let x = 0; x < d.width; x++) {
      const i = (y * d.width + x) * 4;
      if (d.data[i + 3] < 24) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      solid++;
      if (0.2126 * d.data[i] + 0.7152 * d.data[i + 1] + 0.0722 * d.data[i + 2] > 200) light++;
    }
  if (x1 < x0) throw new Error('Cette image est vide.');
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  const scale = Math.min(1, MAX_W / w, MAX_H / h);
  const logo = canvasOf(w * scale, h * scale);
  logo.ctx.imageSmoothingQuality = 'high';
  logo.ctx.drawImage(a.canvas, x0, y0, w, h, 0, 0, logo.canvas.width, logo.canvas.height);

  // En grande partie clair et sans fond : il lui faut un fond foncé pour se voir.
  const isLight = light / solid > 0.6 && solid < w * h * 0.92;
  const icon = canvasOf(512, 512);
  icon.ctx.fillStyle = isLight ? '#151515' : '#ffffff';
  icon.ctx.fillRect(0, 0, 512, 512);
  const fit = Math.min(370 / w, 370 / h);
  icon.ctx.imageSmoothingQuality = 'high';
  icon.ctx.drawImage(a.canvas, x0, y0, w, h, (512 - w * fit) / 2, (512 - h * fit) / 2, w * fit, h * fit);
  return { logo: base64(logo.canvas), icon: base64(icon.canvas), light: isLight, colors: mainColors(d.data) };
}
