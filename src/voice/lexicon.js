// Spoken forms per language. Deterministic: the voice platform does speech-to-text and text-to-speech,
// this layer decides what is said back and how it is parsed.
export const LANGS = ['es', 'pt', 'en'];
export const lang2 = (tag) => String(tag ?? 'en').slice(0, 2);

export const DIGITS = {
  es: ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'],
  pt: ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'],
  en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'],
};
// Extra spoken variants accepted when parsing (ASR output varies).
export const DIGIT_ALIASES = {
  es: { o: 0 }, pt: { meia: 6, uma: 1, duas: 2, tres: 3 }, en: { oh: 0, o: 0 },
};
export const SYMBOLS = {
  es: { '@': 'arroba', '.': 'punto', '-': 'guion', '_': 'guion bajo' },
  pt: { '@': 'arroba', '.': 'ponto', '-': 'hífen', '_': 'underline' },
  en: { '@': 'at', '.': 'dot', '-': 'dash', '_': 'underscore' },
};
// Common spelling words, used only when the caller asks to spell or a readback failed once.
export const SPELL = {
  es: { a: 'Antonio', b: 'Barcelona', c: 'Carmen', d: 'Dolores', e: 'Enrique', f: 'Francia', g: 'Gerona', h: 'Historia', i: 'Inés', j: 'José', k: 'Kilo', l: 'Lorenzo', m: 'Madrid', n: 'Navarra', ñ: 'Ñoño', o: 'Oviedo', p: 'París', q: 'Querido', r: 'Ramón', s: 'Sábado', t: 'Tarragona', u: 'Ulises', v: 'Valencia', w: 'Washington', x: 'Xilófono', y: 'Yegua', z: 'Zaragoza' },
  pt: { a: 'Amor', b: 'Bola', c: 'Casa', d: 'Dado', e: 'Escola', f: 'Faca', g: 'Gato', h: 'Hotel', i: 'Ilha', j: 'Janela', k: 'Kiwi', l: 'Lua', m: 'Maria', n: 'Navio', o: 'Ovo', p: 'Pato', q: 'Queijo', r: 'Rato', s: 'Sapo', t: 'Tatu', u: 'Uva', v: 'Vaca', w: 'Wagner', x: 'Xícara', y: 'Yoga', z: 'Zebra' },
  en: { a: 'Alpha', b: 'Bravo', c: 'Charlie', d: 'Delta', e: 'Echo', f: 'Foxtrot', g: 'Golf', h: 'Hotel', i: 'India', j: 'Juliett', k: 'Kilo', l: 'Lima', m: 'Mike', n: 'November', o: 'Oscar', p: 'Papa', q: 'Quebec', r: 'Romeo', s: 'Sierra', t: 'Tango', u: 'Uniform', v: 'Victor', w: 'Whiskey', x: 'X-ray', y: 'Yankee', z: 'Zulu' },
};
export const YES = {
  es: /^(s[ií]|correcto|exacto|eso es|as[ií] es|claro|perfecto|ok|okay|ajá)\b/,
  pt: /^(sim|isso|correto|exato|certo|perfeito|ok|isso mesmo)\b/,
  en: /^(yes|yeah|yep|correct|right|that's right|exactly|ok|okay)\b/,
};
export const NO = { es: /^(no|incorrecto|mal|eso no)\b/, pt: /^(n[aã]o|errado|incorreto)\b/, en: /^(no|nope|wrong|incorrect)\b/ };
// Short sounds that mean "I am listening". They never count as an interruption.
export const BACKCHANNEL = {
  es: /^(aj[aá]|mhm|mm+|s[ií]+|ok|vale|ya|claro|ah)[.!]?$/,
  pt: /^(uhum|aham|hum|mm+|sim|t[aá]|ok|certo|ah)[.!]?$/,
  en: /^(uh-huh|mhm|mm+|yeah|ok|okay|right|sure|ah)[.!]?$/,
};
export const HUMAN_REQUEST = {
  es: /(hablar|comunicar(me)?) con (una persona|alguien|un asesor|un humano|un agente)|quiero un asesor|p[aá]same con/,
  pt: /(falar|conversar) com (uma pessoa|algu[eé]m|um atendente|um humano|um consultor)|me passa (pra|para) um/,
  en: /(speak|talk) (to|with) (a person|someone|a human|an agent|a representative)|human please/,
};

export const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
