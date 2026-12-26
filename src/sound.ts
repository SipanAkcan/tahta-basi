/** Bütün sesler tarayıcıda üretilir; ses dosyası indirilmez. */

export type Sound =
  | "move" | "capture" | "castle" | "check" | "promote"
  | "start" | "win" | "lose" | "draw"
  | "brilliant" | "great" | "mistake" | "blunder"
  | "tick" | "done";

interface Desk {
  ctx: BaseAudioContext;
  dry: AudioNode;
  room: AudioNode;
}

const settingKey = "tahta:ses";
let muted = readMuted();
let desk: Desk | null = null;
let unlocked = false;

function readMuted(): boolean {
  try {
    return localStorage.getItem(settingKey) === "kapali";
  } catch {
    return false;
  }
}

export const isMuted = (): boolean => muted;

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(settingKey, value ? "kapali" : "acik");
  } catch {
    /* Tercih saklanamazsa bu oturumda yine geçerli. */
  }
}

// Tarayıcılar sese ancak kullanıcı sayfaya dokunduktan sonra izin verir.
export function unlockSoundOnFirstTouch(): void {
  const unlock = () => {
    unlocked = true;
    if (!muted) live();
  };
  addEventListener("pointerdown", unlock, { once: true, capture: true });
  addEventListener("keydown", unlock, { once: true, capture: true });
}

function live(): Desk | null {
  if (!unlocked || typeof AudioContext === "undefined") return null;
  if (!desk) desk = openDesk(new AudioContext({ latencyHint: "interactive" }));
  if (desk.ctx.state === "suspended") void (desk.ctx as AudioContext).resume();
  return desk;
}

export function play(sound: Sound, delay = 0, touch?: Touch): void {
  if (muted) return;
  const target = live();
  if (target) scores[sound](target, target.ctx.currentTime + 0.005 + delay, touch);
}

/** Ana çıkış ve küçük bir odanın yankısı. */
export function openDesk(ctx: BaseAudioContext): Desk {
  const master = new GainNode(ctx, { gain: 0.9 });
  master.connect(ctx.destination);

  const length = Math.floor(ctx.sampleRate * 0.4);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
  }
  const reverb = new ConvolverNode(ctx, { buffer: impulse });
  const room = new GainNode(ctx, { gain: 0.35 });
  room.connect(reverb).connect(master);
  return { ctx, dry: master, room };
}

function voice({ ctx, dry, room }: Desk, wet: number): GainNode {
  const out = new GainNode(ctx, { gain: 1 });
  out.connect(dry);
  if (wet) out.connect(new GainNode(ctx, { gain: wet })).connect(room);
  return out;
}

function partial(desk: Desk, out: AudioNode, at: number, frequency: number, gain: number, decay: number, attack = 0.0025): void {
  const oscillator = new OscillatorNode(desk.ctx, { frequency });
  const envelope = new GainNode(desk.ctx, { gain: 0 });
  envelope.gain.setValueAtTime(0, at);
  envelope.gain.linearRampToValueAtTime(gain, at + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  oscillator.connect(envelope).connect(out);
  oscillator.start(at);
  oscillator.stop(at + decay + 0.02);
}

/** Taşın ağırlığı ve konduğu yer; ikisi de sesi değiştirir. */
export interface Touch {
  /** 0 piyon, 1 şah */
  heft: number;
  /** Tahtanın sol üstünden, 0-1 arası */
  x: number;
  y: number;
}

const middle: Touch = { heft: 0.4, x: 0.5, y: 0.5 };

/**
 * Altı keçeli bir taşın ahşap tahtaya oturması.
 * Tahta, titreşen bir levha gibi hesaplanır: hangi kareye basıldıysa o karenin uyardığı titreşimler duyulur,
 * yani kenar ile orta, piyon ile şah aynı sesi vermez.
 */
function setDown(desk: Desk, at: number, { heft, x, y }: Touch = middle, force = 1): void {
  const { ctx } = desk;
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * 0.34), rate);
  const data = buffer.getChannelData(0);
  const vary = (amount: number) => 1 + (Math.random() - 0.5) * 2 * amount;

  // Keçenin tahtada kısacık sürtünmesi, ardından taşın oturması.
  const slide = Math.floor(rate * 0.038);
  let soft = 0;
  for (let i = 0; i < slide; i++) {
    soft += (Math.random() * 2 - 1 - soft) * 0.16;
    data[i] = soft * 0.05 * (i / slide) ** 2 * force;
  }

  // Ağır taş keçeyi daha uzun ezer; bu da tiz titreşimleri yutar.
  const contact = 0.0022 + heft * 0.0016;
  const add = (start: number, frequency: number, gain: number, decay: number) => {
    const damped = gain / (1 + (frequency * contact * 0.55) ** 2);
    const phase = Math.random() * 0.4;
    const length = Math.min(data.length - start, Math.ceil(rate * decay * 6));
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const press = t < contact ? Math.sin((t / contact) * (Math.PI / 2)) ** 2 : 1;
      data[start + i]! += damped * press * Math.exp(-t / decay) * Math.sin(2 * Math.PI * frequency * t + phase * press);
    }
  };
  const strike = (start: number, power: number) => {
    const across = 0.08 + x * 0.84;
    const along = 0.08 + y * 0.84;
    const base = (172 - heft * 34) * vary(0.02);
    for (const [m, n] of [[1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 1], [3, 2]] as const) {
      const shape = Math.abs(Math.sin(m * Math.PI * across) * Math.sin(n * Math.PI * along));
      // Damar yönünde ahşap daha serttir; iki yön bu yüzden farklı tınlar.
      const order = (m * m * 1.25 + n * n * 0.75) / 2;
      add(start, base * order, power * (0.06 + shape * 0.2) * (0.8 + heft * 0.3) * order ** 0.35, (0.036 / Math.sqrt(order)) * (1 + heft * 0.25));
    }
    // Taşın kendi gövdesi
    add(start, (1180 - heft * 420) * vary(0.03), power * 0.42, 0.012);
  };
  strike(slide, force * vary(0.07));
  // Taş tabanına otururken belli belirsiz bir ikinci temas
  strike(slide + Math.floor(rate * (0.026 + Math.random() * 0.012)), force * 0.13);

  const pan = new StereoPannerNode(ctx, { pan: (x - 0.5) * 0.5 });
  pan.connect(voice(desk, 0.14));
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.connect(pan);
  source.start(at);
}

/** Alınan taşa değen taş: iki ahşap gövdenin kısa, boğuk teması. */
function touchPieces(desk: Desk, at: number, heft: number): void {
  const out = voice(desk, 0.1);
  partial(desk, out, at, 940 - heft * 220, 0.07, 0.03);
  partial(desk, out, at, 1490 - heft * 260, 0.035, 0.018);
}

/** Yumuşak tokmaklı tek nota; oyunun nadir anlarında kullanılır. */
function mallet(desk: Desk, at: number, semitones: number, gain = 0.07, decay = 0.5): void {
  const out = voice(desk, 0.3);
  const frequency = 261.63 * 2 ** (semitones / 12);
  partial(desk, out, at, frequency, gain, decay, 0.008);
  partial(desk, out, at, frequency * 3.93, gain * 0.12, decay * 0.22, 0.004);
}

export const scores: Record<Sound, (desk: Desk, at: number, touch?: Touch) => void> = {
  move: (desk, at, touch) => setDown(desk, at, touch),
  capture: (desk, at, touch = middle) => {
    touchPieces(desk, at, touch.heft);
    setDown(desk, at + 0.035, touch, 1.15);
  },
  castle: (desk, at, touch = middle) => {
    setDown(desk, at, touch, 0.9);
    setDown(desk, at + 0.13, { heft: 0.6, x: touch.x > 0.5 ? touch.x - 0.12 : touch.x + 0.12, y: touch.y }, 0.8);
  },
  check: (desk, at, touch) => {
    setDown(desk, at, touch, 1.1);
    mallet(desk, at + 0.07, 7, 0.06, 0.32);
  },
  promote: (desk, at, touch) => {
    setDown(desk, at, touch);
    mallet(desk, at + 0.09, 7, 0.05, 0.35);
    mallet(desk, at + 0.2, 12, 0.05, 0.45);
  },
  start: (desk, at) => {
    setDown(desk, at, { heft: 0.9, x: 0.4, y: 0.9 }, 0.8);
    setDown(desk, at + 0.15, { heft: 0.9, x: 0.6, y: 0.1 }, 0.65);
  },
  win: (desk, at) => [0, 7, 12].forEach((note, i) => mallet(desk, at + i * 0.13, note, 0.075, 0.7)),
  lose: (desk, at) => [3, -5].forEach((note, i) => mallet(desk, at + i * 0.2, note, 0.075, 0.7)),
  draw: (desk, at) => [0, 0].forEach((note, i) => mallet(desk, at + i * 0.18, note, 0.06, 0.5)),
  brilliant: (desk, at) => [7, 14].forEach((note, i) => mallet(desk, at + i * 0.09, note, 0.055, 0.5)),
  great: (desk, at) => mallet(desk, at, 7, 0.05, 0.4),
  mistake: (desk, at) => mallet(desk, at, -5, 0.055, 0.28),
  blunder: (desk, at) => [-5, -8].forEach((note, i) => mallet(desk, at + i * 0.12, note, 0.07, 0.32)),
  tick: (desk, at) => setDown(desk, at, { heft: 0, x: 0.3, y: 0.3 }, 0.28),
  done: (desk, at) => [0, 7].forEach((note, i) => mallet(desk, at + i * 0.12, note, 0.055, 0.5)),
};
