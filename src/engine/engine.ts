import type { Clip, MediaItem } from "../types";
import { clamp, evalKeyframes } from "../lib/util";
import { projectDuration } from "../lib/defaults";
import { getState, setState, useStore } from "../store";
import { renderCompare, renderFrame, type Source } from "./render";

interface Chain {
  src: MediaElementAudioSourceNode;
  hp: BiquadFilterNode;
  lp: BiquadFilterNode;
  lo: BiquadFilterNode;
  mid: BiquadFilterNode;
  hi: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  lim: DynamicsCompressorNode;
  gain: GainNode;
  pan: StereoPannerNode;
  delay: DelayNode;
  fb: GainNode;
  echoWet: GainNode;
  conv: ConvolverNode;
  revWet: GainNode;
}

interface Runtime {
  el: HTMLMediaElement;
  url: string;
  chain: Chain;
  trackId: string;
}

class Engine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private monitor!: GainNode;
  private dest!: MediaStreamAudioDestinationNode;
  analyser!: AnalyserNode;
  private impulse: AudioBuffer | null = null;
  private trackNodes = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
  private runtimes = new Map<string, Runtime>();
  private images = new Map<string, HTMLImageElement>();
  private mediaMap = new Map<string, MediaItem>();
  private target: HTMLCanvasElement | null = null;
  private fixedTarget = false;
  private dirty = true;
  private last = 0;
  private frames = 0;
  private renderMs = 0;
  private statT = 0;
  private dropped = 0;
  stopAt: number | null = null;
  onStop: (() => void) | null = null;
  masterVolume = 1;

  constructor() {
    requestAnimationFrame(this.tick);
    useStore.subscribe((s, p) => {
      if (s.project !== p.project || s.media !== p.media || s.mediaVersion !== p.mediaVersion) {
        this.syncRuntimes();
        this.dirty = true;
      }
      if (s.selection !== p.selection || s.compare !== p.compare || s.previewScale !== p.previewScale) this.dirty = true;
    });
  }

  markDirty() {
    this.dirty = true;
  }

  // ---------- audio ----------
  private audio(): AudioContext {
    if (this.ctx) return this.ctx;
    let ctx: AudioContext;
    try {
      ctx = new AudioContext({ sampleRate: 48000 });
    } catch {
      ctx = new AudioContext();
    }
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.monitor = ctx.createGain();
    this.dest = ctx.createMediaStreamDestination();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.master.connect(this.monitor);
    this.monitor.connect(ctx.destination);
    this.master.connect(this.dest);
    this.master.connect(this.analyser);
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
    this.impulse = buf;
    return ctx;
  }

  audioStream(): MediaStream {
    this.audio();
    return this.dest.stream;
  }
  setMonitor(on: boolean) {
    this.audio();
    this.monitor.gain.value = on ? 1 : 0;
  }
  setMasterVolume(v: number) {
    this.masterVolume = v;
    this.audio();
    this.master.gain.value = v;
  }
  get sampleRate() {
    return this.audio().sampleRate;
  }

  private trackNode(id: string) {
    let n = this.trackNodes.get(id);
    if (!n) {
      const ctx = this.audio();
      n = { gain: ctx.createGain(), pan: ctx.createStereoPanner() };
      n.gain.connect(n.pan);
      n.pan.connect(this.master);
      this.trackNodes.set(id, n);
    }
    return n;
  }

  private buildChain(el: HTMLMediaElement, trackId: string): Chain {
    const ctx = this.audio();
    const bq = (type: BiquadFilterType, f: number) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      return b;
    };
    const src = ctx.createMediaElementSource(el);
    const hp = bq("highpass", 10);
    const lp = bq("lowpass", 22000);
    const lo = bq("lowshelf", 200);
    const mid = bq("peaking", 1200);
    mid.Q.value = 0.9;
    const hi = bq("highshelf", 4500);
    const comp = ctx.createDynamicsCompressor();
    const lim = ctx.createDynamicsCompressor();
    lim.knee.value = 0;
    comp.knee.value = 6;
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.32;
    const fb = ctx.createGain();
    const echoWet = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse;
    const revWet = ctx.createGain();
    src.connect(hp);
    hp.connect(lp);
    lp.connect(lo);
    lo.connect(mid);
    mid.connect(hi);
    hi.connect(comp);
    comp.connect(lim);
    lim.connect(gain);
    gain.connect(pan);
    gain.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(echoWet);
    echoWet.connect(pan);
    gain.connect(conv);
    conv.connect(revWet);
    revWet.connect(pan);
    pan.connect(this.trackNode(trackId).gain);
    return { src, hp, lp, lo, mid, hi, comp, lim, gain, pan, delay, fb, echoWet, conv, revWet };
  }

  private updateChain(rt: Runtime, clip: Clip, rel: number, muted: boolean) {
    const a = clip.audio;
    const c = rt.chain;
    c.hp.frequency.value = a.denoise ? 120 : 10;
    c.lp.frequency.value = a.denoise ? 9000 : 22000;
    c.lo.gain.value = a.eqLow;
    c.mid.gain.value = a.eqMid;
    c.hi.gain.value = a.eqHigh;
    c.comp.threshold.value = a.comp > 0 ? -12 - 28 * a.comp : 0;
    c.comp.ratio.value = 1 + a.comp * 11;
    c.lim.threshold.value = a.limiter ? -3 : 0;
    c.lim.ratio.value = a.limiter ? 20 : 1;
    c.lim.attack.value = 0.002;
    c.fb.gain.value = a.echo * 0.5;
    c.echoWet.gain.value = a.echo * 0.7;
    c.revWet.gain.value = a.reverb * 0.9;
    c.pan.pan.value = clamp(a.pan, -1, 1);
    const kfs = clip.kf.volume;
    let vol = kfs && kfs.length ? evalKeyframes(kfs, rel, clip.volume) : clip.volume;
    vol *= Math.pow(10, a.gainDb / 20);
    if (a.fadeIn > 0 && rel < a.fadeIn) vol *= clamp(rel / a.fadeIn, 0, 1);
    const rem = clip.duration - rel;
    if (a.fadeOut > 0 && rem < a.fadeOut) vol *= clamp(rem / a.fadeOut, 0, 1);
    c.gain.gain.value = muted ? 0 : Math.max(0, vol);
  }

  // ---------- runtimes ----------
  private syncRuntimes() {
    const s = getState();
    this.mediaMap = new Map(s.media.map((m) => [m.id, m]));
    const wanted = new Set<string>();
    for (const clip of s.project.clips) {
      if (clip.type !== "video" && clip.type !== "audio") continue;
      const m = clip.mediaId ? this.mediaMap.get(clip.mediaId) : undefined;
      if (!m || !m.url) continue;
      wanted.add(clip.id);
      let rt = this.runtimes.get(clip.id);
      if (rt && rt.url !== m.url) {
        this.destroy(clip.id);
        rt = undefined;
      }
      if (!rt) {
        const el = m.kind === "video" ? document.createElement("video") : new Audio();
        el.preload = "auto";
        el.src = m.url;
        (el as HTMLVideoElement).playsInline = true;
        el.addEventListener("seeked", () => (this.dirty = true));
        el.addEventListener("loadeddata", () => (this.dirty = true));
        rt = { el, url: m.url, chain: this.buildChain(el, clip.trackId), trackId: clip.trackId };
        this.runtimes.set(clip.id, rt);
      } else if (rt.trackId !== clip.trackId) {
        rt.chain.pan.disconnect();
        rt.chain.pan.connect(this.trackNode(clip.trackId).gain);
        rt.trackId = clip.trackId;
      }
    }
    for (const id of [...this.runtimes.keys()]) if (!wanted.has(id)) this.destroy(id);
    for (const m of s.media) {
      if (m.kind === "image" && m.url && !this.images.has(m.id + m.url)) {
        const img = new Image();
        img.onload = () => (this.dirty = true);
        img.src = m.url;
        this.images.set(m.id + m.url, img);
      }
    }
  }

  private destroy(id: string) {
    const rt = this.runtimes.get(id);
    if (!rt) return;
    rt.el.pause();
    try {
      rt.chain.src.disconnect();
      rt.chain.pan.disconnect();
      rt.chain.delay.disconnect();
      rt.chain.gain.disconnect();
    } catch {
      /* ignore */
    }
    rt.el.removeAttribute("src");
    rt.el.load();
    this.runtimes.delete(id);
  }

  getSource = (clip: Clip): Source | null => {
    const m = clip.mediaId ? this.mediaMap.get(clip.mediaId) : undefined;
    if (!m || !m.url) return null;
    if (clip.type === "image") {
      const img = this.images.get(m.id + m.url);
      if (!img || !img.complete || !img.naturalWidth) return null;
      return { el: img, w: img.naturalWidth, h: img.naturalHeight };
    }
    const rt = this.runtimes.get(clip.id);
    if (!rt) return null;
    const v = rt.el as HTMLVideoElement;
    if (v.readyState < 2 || !v.videoWidth) return null;
    return { el: v, w: v.videoWidth, h: v.videoHeight };
  };

  // ---------- transport ----------
  get duration() {
    return projectDuration(getState().project);
  }

  async play() {
    const s = getState();
    if (s.playing) return;
    const ctx = this.audio();
    if (ctx.state === "suspended") await ctx.resume();
    const range = this.range();
    let t = s.playhead;
    if (t >= range.end - 0.01 || t < range.start - 0.001) t = range.start;
    if (range.end <= 0) return;
    this.last = performance.now();
    setState({ playing: true, playhead: t });
  }
  pause() {
    setState({ playing: false });
    for (const rt of this.runtimes.values()) rt.el.pause();
    this.dirty = true;
  }
  toggle() {
    if (getState().playing) this.pause();
    else void this.play();
  }
  seek(t: number) {
    setState({ playhead: Math.max(0, t) });
    this.dirty = true;
  }
  step(frames: number) {
    const s = getState();
    this.pause();
    const fps = s.project.fps;
    this.seek(Math.max(0, Math.round(s.playhead * fps + frames) / fps));
  }

  private range() {
    const s = getState();
    const d = this.duration;
    const start = s.inPoint ?? 0;
    const end = this.stopAt ?? s.outPoint ?? d;
    return { start, end };
  }

  // ---------- render ----------
  getTarget() {
    return this.target;
  }
  setTarget(c: HTMLCanvasElement | null, fixed = false) {
    this.target = c;
    this.fixedTarget = fixed;
    this.dirty = true;
  }

  private tick = (now: number) => {
    requestAnimationFrame(this.tick);
    const s = getState();
    const dt = (now - this.last) / 1000;
    this.last = now;
    let t = s.playhead;
    if (s.playing) {
      t += dt;
      if (dt > 0.05) this.dropped++;
      const r = this.range();
      if (t >= r.end) {
        if (this.stopAt !== null) {
          t = this.stopAt;
          setState({ playhead: t, playing: false });
          this.stopAt = null;
          for (const rt of this.runtimes.values()) rt.el.pause();
          this.dirty = true;
          this.onStop?.();
        } else if (s.loop) {
          t = r.start;
          for (const rt of this.runtimes.values()) rt.el.pause();
          setState({ playhead: t });
        } else {
          t = r.end;
          setState({ playhead: t, playing: false });
          for (const rt of this.runtimes.values()) rt.el.pause();
          this.dirty = true;
        }
      } else setState({ playhead: t });
    }
    this.syncMedia(t, getState().playing);
    if ((getState().playing || this.dirty) && this.target) {
      this.dirty = false;
      const t0 = performance.now();
      this.draw(t);
      this.renderMs += performance.now() - t0;
      this.frames++;
    }
    if (now - this.statT > 500) {
      const dtS = (now - this.statT) / 1000;
      setState({ stats: { fps: Math.round(this.frames / dtS), ms: this.frames ? Math.round((this.renderMs / this.frames) * 10) / 10 : 0, dropped: this.dropped } });
      this.frames = 0;
      this.renderMs = 0;
      this.statT = now;
    }
  };

  draw(t: number, canvas = this.target) {
    if (!canvas) return;
    const s = getState();
    const p = s.project;
    if (canvas === this.target && !this.fixedTarget) {
      const w = Math.max(2, Math.round((p.width * s.previewScale) / 2) * 2);
      const h = Math.max(2, Math.round((p.height * s.previewScale) / 2) * 2);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }
    const sel = s.selection.length === 1 ? s.selection[0] : null;
    if (s.compare && sel && canvas === this.target && !this.fixedTarget) renderCompare(canvas, p, t, this.getSource, sel);
    else renderFrame(canvas, p, t, this.getSource);
  }

  private syncMedia(t: number, playing: boolean) {
    const s = getState();
    const p = s.project;
    for (const clip of p.clips) {
      const rt = this.runtimes.get(clip.id);
      if (!rt) continue;
      const track = p.tracks.find((x) => x.id === clip.trackId);
      const muted = !track || track.hidden;
      const tn = this.trackNode(clip.trackId);
      tn.gain.gain.value = track ? track.volume : 1;
      tn.pan.pan.value = track ? track.pan : 0;
      const rel = t - clip.start;
      const active = rel >= 0 && rel < clip.duration;
      const el = rt.el;
      if (active) {
        const target = clip.inPoint + rel * clip.speed;
        el.playbackRate = clamp(clip.speed, 0.0625, 16);
        el.preservesPitch = clip.audio.keepPitch;
        this.updateChain(rt, clip, rel, muted || !playing);
        if (playing) {
          if (el.paused) {
            el.currentTime = target;
            el.play().catch(() => undefined);
          } else if (Math.abs(el.currentTime - target) > 0.35) el.currentTime = target;
        } else {
          if (!el.paused) el.pause();
          if (Math.abs(el.currentTime - target) > 0.02) el.currentTime = target;
        }
      } else {
        if (!el.paused) el.pause();
        if (rel < 0 && rel > -1.2 && Math.abs(el.currentTime - clip.inPoint) > 0.05 && !el.seeking) el.currentTime = clip.inPoint;
      }
    }
  }

  // ---------- helpers ----------
  /** Small ImageData of a clip's raw source frame. */
  sampleClip(clip: Clip, w = 320): ImageData | null {
    const src = this.getSource(clip);
    if (!src) return null;
    const h = Math.round((w * src.h) / src.w);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.drawImage(src.el, 0, 0, w, h);
    return x.getImageData(0, 0, w, h);
  }

  async captureClipFrame(clip: Clip): Promise<{ blob: Blob; w: number; h: number } | null> {
    const src = this.getSource(clip);
    if (!src) return null;
    const c = document.createElement("canvas");
    c.width = src.w;
    c.height = src.h;
    c.getContext("2d")!.drawImage(src.el, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    return blob ? { blob, w: src.w, h: src.h } : null;
  }

  level(): number {
    if (!this.ctx) return 0;
    const buf = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(buf);
    let m = 0;
    for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i] - 128) / 128);
    return m;
  }
}

export const engine = new Engine();
