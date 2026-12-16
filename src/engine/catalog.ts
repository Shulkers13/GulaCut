export interface ParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
}
export interface EffectDef {
  id: string;
  name: string;
  cat: string;
  params: ParamDef[];
  desc: string;
}

const P = (key: string, label: string, min: number, max: number, def: number, step = 0.01): ParamDef => ({
  key,
  label,
  min,
  max,
  def,
  step,
});

export const EFFECTS: EffectDef[] = [
  // Básicos
  { id: "blur", name: "Desfoque", cat: "Básicos", desc: "Desfoque gaussiano", params: [P("radius", "Raio (px)", 0, 60, 8, 0.5)] },
  { id: "sharpen", name: "Nitidez", cat: "Básicos", desc: "Máscara de nitidez 3×3", params: [P("amount", "Quantidade", 0, 3, 1)] },
  { id: "noise", name: "Ruído", cat: "Básicos", desc: "Ruído aleatório por pixel", params: [P("amount", "Quantidade", 0, 1, 0.25)] },
  { id: "vignette", name: "Vinheta", cat: "Básicos", desc: "Escurece as bordas", params: [P("amount", "Intensidade", 0, 1, 0.6), P("size", "Tamanho", 0.2, 1.2, 0.7)] },
  { id: "grain", name: "Granulação", cat: "Básicos", desc: "Grão de filme animado", params: [P("amount", "Intensidade", 0, 1, 0.3), P("size", "Tamanho", 1, 4, 1.5, 0.1)] },
  { id: "brightness", name: "Brilho", cat: "Básicos", desc: "Ajuste de brilho", params: [P("amount", "Valor", 0, 2.5, 1.2)] },
  { id: "contrast", name: "Contraste", cat: "Básicos", desc: "Ajuste de contraste", params: [P("amount", "Valor", 0, 3, 1.3)] },
  { id: "saturation", name: "Saturação", cat: "Básicos", desc: "Ajuste de saturação", params: [P("amount", "Valor", 0, 3, 1.4)] },
  { id: "exposure", name: "Exposição", cat: "Básicos", desc: "Exposição em EV", params: [P("ev", "EV", -3, 3, 0.5)] },
  { id: "temperature", name: "Temperatura", cat: "Básicos", desc: "Quente / frio", params: [P("amount", "Valor", -1, 1, 0.3)] },
  { id: "bw", name: "Preto e branco", cat: "Básicos", desc: "Remove a cor", params: [P("amount", "Quantidade", 0, 1, 1)] },
  { id: "sepia", name: "Sépia", cat: "Básicos", desc: "Tom sépia", params: [P("amount", "Quantidade", 0, 1, 1)] },
  { id: "invert", name: "Inverter cores", cat: "Básicos", desc: "Negativo", params: [P("amount", "Quantidade", 0, 1, 1)] },
  // Avançados
  { id: "glitch", name: "Glitch", cat: "Avançados", desc: "Fatias deslocadas e cores separadas", params: [P("amount", "Intensidade", 0, 1, 0.5), P("rate", "Taxa (qps)", 1, 30, 12, 1)] },
  { id: "vhs", name: "VHS", cat: "Avançados", desc: "Fita analógica com ruído e linhas", params: [P("amount", "Intensidade", 0, 1, 0.6)] },
  { id: "rgbsplit", name: "RGB Split", cat: "Avançados", desc: "Separa os canais R/G/B", params: [P("offset", "Deslocamento (px)", 0, 60, 10, 0.5), P("angle", "Ângulo", 0, 360, 0, 1)] },
  { id: "chromab", name: "Aberração cromática", cat: "Avançados", desc: "Separação radial de cores", params: [P("amount", "Intensidade", 0, 0.1, 0.02, 0.001)] },
  { id: "motionblur", name: "Motion Blur", cat: "Avançados", desc: "Desfoque direcional", params: [P("length", "Comprimento (px)", 0, 120, 30, 1), P("angle", "Ângulo", 0, 360, 0, 1)] },
  { id: "glow", name: "Glow", cat: "Avançados", desc: "Brilho suave nas luzes", params: [P("radius", "Raio", 1, 60, 16, 1), P("amount", "Intensidade", 0, 2, 0.8)] },
  { id: "bloom", name: "Bloom", cat: "Avançados", desc: "Florescimento das áreas claras", params: [P("threshold", "Limiar", 0, 1, 0.6), P("amount", "Intensidade", 0, 2, 1)] },
  { id: "pixelate", name: "Pixelização", cat: "Avançados", desc: "Mosaico de pixels", params: [P("size", "Tamanho do bloco", 2, 120, 16, 1)] },
  { id: "distort", name: "Distorção", cat: "Avançados", desc: "Lente convexa/côncava", params: [P("amount", "Quantidade", -1, 1, 0.5)] },
  { id: "wave", name: "Ondulação", cat: "Avançados", desc: "Ondas senoidais animadas", params: [P("amp", "Amplitude (px)", 0, 80, 14, 1), P("freq", "Frequência", 1, 40, 8, 0.5), P("speed", "Velocidade", 0, 10, 3, 0.1)] },
  { id: "oldfilm", name: "Câmera antiga", cat: "Estilizados", desc: "Filme antigo com arranhões e tremulação", params: [P("amount", "Intensidade", 0, 1, 0.7)] },
  { id: "cinematic", name: "Cinematográfico", cat: "Estilizados", desc: "Barras 2.39:1, tons teal/laranja e vinheta", params: [P("amount", "Intensidade", 0, 1, 0.7), P("bars", "Barras (%)", 0, 25, 12, 0.5)] },
  { id: "tv", name: "Televisão (CRT)", cat: "Estilizados", desc: "Linhas de varredura e cantos escuros", params: [P("amount", "Intensidade", 0, 1, 0.6)] },
  { id: "digifail", name: "Falha digital", cat: "Estilizados", desc: "Blocos corrompidos e cores trocadas", params: [P("amount", "Intensidade", 0, 1, 0.5)] },
  { id: "mirror", name: "Espelho", cat: "Estilizados", desc: "Espelha metade da imagem", params: [P("mode", "0=Horizontal 1=Vertical", 0, 1, 0, 1)] },
];

export const EFFECT_CATS = ["Básicos", "Avançados", "Estilizados"];

export interface TransDef {
  id: string;
  name: string;
  cat: string;
  dir: boolean;
}

export const TRANSITIONS: TransDef[] = [
  { id: "fade", name: "Fade (entrada/saída)", cat: "Básicas", dir: false },
  { id: "dissolve", name: "Dissolver", cat: "Básicas", dir: false },
  { id: "dip", name: "Fade pelo preto", cat: "Básicas", dir: false },
  { id: "zoom", name: "Zoom (entrar)", cat: "Movimento", dir: false },
  { id: "zoomout", name: "Zoom (sair)", cat: "Movimento", dir: false },
  { id: "slide", name: "Deslizamento", cat: "Movimento", dir: true },
  { id: "wipe", name: "Wipe", cat: "Movimento", dir: true },
  { id: "spin", name: "Giro", cat: "Movimento", dir: false },
  { id: "blur", name: "Desfoque", cat: "Estilizadas", dir: false },
  { id: "glitch", name: "Glitch", cat: "Estilizadas", dir: false },
  { id: "flash", name: "Flash", cat: "Luz", dir: false },
  { id: "light", name: "Vazamento de luz", cat: "Luz", dir: false },
  { id: "cinezoom", name: "Cinema: zoom + desfoque", cat: "Cinematográficas", dir: false },
  { id: "cinelens", name: "Cinema: lente + luz", cat: "Cinematográficas", dir: false },
  { id: "custom", name: "Personalizada (combinada)", cat: "Personalizadas", dir: true },
];
export const TRANS_CATS = ["Básicas", "Movimento", "Estilizadas", "Luz", "Cinematográficas", "Personalizadas"];

export const effectDef = (id: string) => EFFECTS.find((e) => e.id === id);
