import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Trash2, Volume2, VolumeX } from "lucide-react";
import { useStore } from "../store";
import * as A from "../actions";
import { clipProp } from "../engine/render";
import { engine } from "../engine/engine";
import { EFFECTS, TRANSITIONS, effectDef } from "../engine/catalog";
import { pickFiles } from "../lib/pick";
import { applyEase, clamp, evalKeyframes } from "../lib/util";
import type { Clip, Dir, Ease, KfProp, TextParams, Transition } from "../types";
import { Btn, Check, Empty, NumField, Row, Section, Select, Slider, TextField } from "./ui";
import { cn } from "../utils/cn";

const FONTS = ["Inter, Arial, sans-serif", "Arial", "Verdana", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New", "Impact", "Comic Sans MS", "Palatino Linotype", "Brush Script MT", "monospace"];
const customFonts: string[] = [];

type NumProp = "x" | "y" | "scale" | "rotation" | "opacity" | "volume";

function PropSlider({ clip, ids, prop, label, min, max, step, def, fps }: { clip: Clip; ids: string[]; prop: NumProp; label: string; min: number; max: number; step: number; def: number; fps: number }) {
  const kfs = clip.kf[prop];
  const has = !!kfs && kfs.length > 0;
  const rel = useStore((s) => (has ? clamp(s.playhead - clip.start, 0, clip.duration) : 0));
  const value = has ? evalKeyframes(kfs!, rel, clip[prop]) : clip[prop];
  const idx = has ? kfs!.findIndex((k) => Math.abs(k.t - rel) < 0.5 / fps) : -1;
  return (
    <Slider
      label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      def={def}
      onChange={(v) => A.setProp(ids, prop, v, label)}
      kf={{
        has,
        active: idx >= 0,
        toggle: () => {
          if (!has) A.addKeyframe(clip.id, prop, value);
          else if (idx >= 0) A.removeKeyframe(clip.id, prop, idx);
          else A.addKeyframe(clip.id, prop, value);
        },
      }}
    />
  );
}

function TransEditor({ side, clip, ids }: { side: "in" | "out"; clip: Clip; ids: string[] }) {
  const tr = side === "in" ? clip.transIn : clip.transOut;
  const def = TRANSITIONS.find((t) => t.id === tr?.type);
  const upd = (p: Partial<Transition>) => A.setTransition(ids, side, { ...tr!, ...p });
  return (
    <div className="mb-2 rounded-md border border-line p-2">
      <Row label={side === "in" ? "Entrada" : "Saída"}>
        <Select
          value={tr?.type ?? ""}
          onChange={(v) => (v ? A.setTransition(ids, side, tr ? { ...tr, type: v } : { type: v, duration: Math.min(1, clip.duration), dir: "left", intensity: 1 }) : A.setTransition(ids, side, null))}
          options={[{ value: "", label: "Nenhuma" }, ...TRANSITIONS.map((t) => ({ value: t.id, label: t.name }))]}
          className="min-w-0 flex-1"
        />
      </Row>
      {tr && (
        <>
          <Slider label="Duração (s)" value={tr.duration} min={0.1} max={Math.max(0.2, clip.duration)} step={0.05} onChange={(v) => upd({ duration: v })} def={1} />
          <Slider label="Intensidade" value={tr.intensity} min={0.1} max={2} step={0.05} onChange={(v) => upd({ intensity: v })} def={1} />
          {def?.dir && (
            <Row label="Direção">
              <Select
                value={tr.dir}
                onChange={(v) => upd({ dir: v as Dir })}
                options={[
                  { value: "left", label: "← Esquerda" },
                  { value: "right", label: "→ Direita" },
                  { value: "up", label: "↑ Cima" },
                  { value: "down", label: "↓ Baixo" },
                ]}
              />
            </Row>
          )}
        </>
      )}
    </div>
  );
}

function TextEditor({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = clip.text!;
  const [, tick] = useState(0);
  const set = (p: Partial<TextParams>, key?: string) => A.patchClips(ids, (c) => (c.text ? { text: { ...c.text, ...p }, label: p.content !== undefined ? p.content.split("\n")[0].slice(0, 30) : c.label } : {}), "Texto", key ?? `text:${Object.keys(p).join()}:${ids.join()}`);
  return (
    <>
      <textarea value={t.content} rows={3} onChange={(e) => set({ content: e.target.value })} className="mb-2 w-full resize-y rounded border border-line bg-bg2 px-2 py-1 text-[13px] outline-none focus:border-acc" />
      <Row label="Fonte">
        <Select value={t.font} onChange={(v) => set({ font: v })} options={[...customFonts.map((f) => ({ value: f, label: f + " (própria)" })), ...FONTS.map((f) => ({ value: f, label: f.split(",")[0] }))]} className="min-w-0 flex-1" />
        <Btn
          variant="solid"
          title="Carregar fonte personalizada (.ttf, .otf, .woff)"
          onClick={() =>
            pickFiles(".ttf,.otf,.woff,.woff2", false, async (f) => {
              const name = f[0].name.replace(/\.[^.]+$/, "");
              try {
                const face = new FontFace(name, await f[0].arrayBuffer());
                await face.load();
                document.fonts.add(face);
                customFonts.push(name);
                set({ font: name });
                tick((x) => x + 1);
                A.toast(`Fonte "${name}" carregada. Ela precisará ser carregada novamente ao reabrir o projeto.`, "ok");
              } catch {
                A.toast("Não foi possível carregar esta fonte.", "error");
              }
            })
          }
        >
          +
        </Btn>
      </Row>
      <Slider label="Tamanho" value={t.size} min={8} max={500} step={1} def={96} onChange={(v) => set({ size: v })} />
      <Row label="Cor">
        <input type="color" value={t.color} onChange={(e) => set({ color: e.target.value }, "tcolor")} />
        <span className="text-[11px] text-mut">Contorno</span>
        <input type="color" value={t.strokeColor} onChange={(e) => set({ strokeColor: e.target.value }, "tscolor")} />
      </Row>
      <Slider label="Contorno (px)" value={t.strokeWidth} min={0} max={30} step={0.5} def={0} onChange={(v) => set({ strokeWidth: v })} />
      <Slider label="Espaçamento" value={t.spacing} min={-10} max={60} step={0.5} def={0} onChange={(v) => set({ spacing: v })} />
      <Row label="Alinhamento">
        {(["left", "center", "right"] as const).map((a) => (
          <Btn key={a} active={t.align === a} variant="solid" onClick={() => set({ align: a })}>
            {a === "left" ? "Esq." : a === "center" ? "Centro" : "Dir."}
          </Btn>
        ))}
      </Row>
      <div className="flex flex-wrap gap-x-4">
        <Check label="Negrito" checked={t.bold} onChange={(v) => set({ bold: v })} />
        <Check label="Itálico" checked={t.italic} onChange={(v) => set({ italic: v })} />
        <Check label="Sombra" checked={t.shadow} onChange={(v) => set({ shadow: v })} />
        <Check label="Máquina de escrever" checked={t.typewriter} onChange={(v) => set({ typewriter: v })} />
        <Check label="Conta como legenda" checked={t.subtitle} onChange={(v) => set({ subtitle: v })} title="Legendas aparecem na lista e são exportadas em SRT" />
      </div>
      <Row label="Fundo">
        <input type="color" value={t.bgColor} onChange={(e) => set({ bgColor: e.target.value }, "tbg")} />
      </Row>
      <Slider label="Opacid. fundo" value={t.bgOpacity} min={0} max={1} step={0.01} def={0} onChange={(v) => set({ bgOpacity: v })} />
    </>
  );
}

function Props() {
  const sel = useStore((s) => s.selection);
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const fps = useStore((s) => s.project.fps);
  const pw = useStore((s) => s.project.width);
  const ph = useStore((s) => s.project.height);
  if (!clip) return <Empty>Selecione um clipe na Timeline para editar suas propriedades.</Empty>;
  const ids = sel;
  const visual = clip.type !== "audio";
  const media = clip.type === "video" || clip.type === "audio";
  const upd = (p: Partial<Clip>, label: string, key?: string) => A.patchClips(ids, p, label, key ?? `${label}:${ids.join()}`);
  const ch = clip.chroma;
  const mk = clip.mask;
  return (
    <div>
      <div className="border-b border-line p-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="rounded bg-acc/20 px-1.5 py-0.5 text-[10px] uppercase text-acc">{clip.type}</span>
          <TextField value={clip.label} onChange={(v) => upd({ label: v }, "Renomear clipe")} className="flex-1" />
          {sel.length > 1 && <span className="text-[11px] text-mut">+{sel.length - 1}</span>}
        </div>
        <Row label="Início (s)">
          <NumField value={clip.start} step={1 / fps} min={0} onChange={(v) => A.patchClips([clip.id], { start: Math.max(0, v) }, "Alterar início", `start:${clip.id}`)} />
          <span className="text-[11px] text-mut">Duração</span>
          <NumField value={clip.duration} step={0.1} min={0.05} onChange={(v) => A.setClipDuration(clip.id, v)} />
        </Row>
        <div className="mt-1 flex flex-wrap gap-1">
          {(clip.type === "video" || clip.type === "image") && (
            <>
              <Btn variant="solid" onClick={() => A.fitClip(clip.id, "fit")} title="Ajustar à tela (contém)">
                Ajustar
              </Btn>
              <Btn variant="solid" onClick={() => A.fitClip(clip.id, "fill")} title="Preencher a tela (corta as sobras)">
                Preencher
              </Btn>
            </>
          )}
          <Btn variant="solid" onClick={() => A.splitAtPlayhead()}>
            Dividir
          </Btn>
        </div>
      </div>

      {visual && (
        <Section title="Transformação">
          <PropSlider clip={clip} ids={ids} prop="x" label="Posição X" min={-pw} max={pw} step={1} def={0} fps={fps} />
          <PropSlider clip={clip} ids={ids} prop="y" label="Posição Y" min={-ph} max={ph} step={1} def={0} fps={fps} />
          <PropSlider clip={clip} ids={ids} prop="scale" label="Escala" min={0.05} max={6} step={0.01} def={1} fps={fps} />
          <PropSlider clip={clip} ids={ids} prop="rotation" label="Rotação (°)" min={-360} max={360} step={0.5} def={0} fps={fps} />
          <PropSlider clip={clip} ids={ids} prop="opacity" label="Opacidade" min={0} max={1} step={0.01} def={1} fps={fps} />
          <div className="flex gap-1 py-1">
            <Btn active={clip.flipH} variant="solid" onClick={() => upd({ flipH: !clip.flipH }, "Espelhar horizontal", `flipH${Date.now()}`)}>
              Espelhar ↔
            </Btn>
            <Btn active={clip.flipV} variant="solid" onClick={() => upd({ flipV: !clip.flipV }, "Espelhar vertical", `flipV${Date.now()}`)}>
              Espelhar ↕
            </Btn>
            <Btn variant="solid" onClick={() => upd({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, kf: {} }, "Redefinir transformação")}>
              Redefinir
            </Btn>
          </div>
        </Section>
      )}

      {(clip.type === "video" || clip.type === "image") && (
        <Section title="Recorte" open={false}>
          {(["l", "t", "r", "b"] as const).map((k) => (
            <Slider key={k} label={{ l: "Esquerda", t: "Topo", r: "Direita", b: "Base" }[k]} value={clip.crop[k]} min={0} max={0.9} step={0.005} def={0} onChange={(v) => A.patchClips(ids, (c) => ({ crop: { ...c.crop, [k]: v } }), "Recortar", `crop${k}:${ids.join()}`)} />
          ))}
        </Section>
      )}

      {media && (
        <Section title="Velocidade">
          <Slider label="Velocidade (×)" value={clip.speed} min={0.1} max={8} step={0.05} def={1} onChange={(v) => A.setClipSpeed(ids, v)} />
          <div className="flex gap-1 pt-1">
            {[0.25, 0.5, 1, 2, 4].map((v) => (
              <Btn key={v} variant="solid" active={clip.speed === v} onClick={() => A.setClipSpeed(ids, v)}>
                {v}×
              </Btn>
            ))}
          </div>
          <p className="mt-1 text-[10.5px] text-mut">Câmera lenta &lt; 1× • aceleração &gt; 1×. A duração do clipe se ajusta automaticamente.</p>
        </Section>
      )}

      {clip.type === "text" && (
        <Section title="Texto">
          <TextEditor clip={clip} ids={ids} />
        </Section>
      )}

      {clip.type === "shape" && clip.shape && (
        <Section title="Forma">
          <Row label="Tipo">
            <Select
              value={clip.shape.kind}
              onChange={(v) => A.patchClips(ids, (c) => ({ shape: { ...c.shape!, kind: v } }), "Forma")}
              options={[
                { value: "rect", label: "Retângulo" },
                { value: "ellipse", label: "Elipse" },
                { value: "triangle", label: "Triângulo" },
                { value: "star", label: "Estrela" },
                { value: "arrow", label: "Seta" },
                { value: "line", label: "Linha" },
              ]}
            />
          </Row>
          <Row label="Preenchimento">
            <input type="color" value={clip.shape.fill} onChange={(e) => A.patchClips(ids, (c) => ({ shape: { ...c.shape!, fill: e.target.value } }), "Forma", "sfill")} />
            <span className="text-[11px] text-mut">Borda</span>
            <input type="color" value={clip.shape.stroke} onChange={(e) => A.patchClips(ids, (c) => ({ shape: { ...c.shape!, stroke: e.target.value } }), "Forma", "sstroke")} />
          </Row>
          <Slider label="Borda (px)" value={clip.shape.strokeWidth} min={0} max={60} step={1} def={0} onChange={(v) => A.patchClips(ids, (c) => ({ shape: { ...c.shape!, strokeWidth: v } }), "Forma", "sw")} />
          <Slider label="Largura" value={clip.shape.w} min={10} max={3000} step={1} def={400} onChange={(v) => A.patchClips(ids, (c) => ({ shape: { ...c.shape!, w: v } }), "Forma", "sww")} />
          <Slider label="Altura" value={clip.shape.h} min={10} max={3000} step={1} def={240} onChange={(v) => A.patchClips(ids, (c) => ({ shape: { ...c.shape!, h: v } }), "Forma", "shh")} />
        </Section>
      )}

      {visual && (
        <Section title="Transições do clipe">
          <TransEditor side="in" clip={clip} ids={ids} />
          <TransEditor side="out" clip={clip} ids={ids} />
        </Section>
      )}

      {(clip.type === "video" || clip.type === "image") && (
        <Section title="Chroma Key" open={false}>
          <Check label="Ativar Chroma Key" checked={ch.enabled} onChange={(v) => A.patchClips(ids, (c) => ({ chroma: { ...c.chroma, enabled: v } }), "Chroma Key")} />
          <Row label="Cor da chave">
            <input type="color" value={ch.color} onChange={(e) => A.patchClips(ids, (c) => ({ chroma: { ...c.chroma, color: e.target.value } }), "Chroma Key", "ckc")} />
            <span className="text-[10.5px] text-mut">Verde, azul ou qualquer cor</span>
          </Row>
          <Slider label="Similaridade" value={ch.similarity} min={0.02} max={1} step={0.01} def={0.35} onChange={(v) => A.patchClips(ids, (c) => ({ chroma: { ...c.chroma, similarity: v } }), "Chroma Key", "cks")} />
          <Slider label="Suavização" value={ch.smooth} min={0} max={0.6} step={0.01} def={0.1} onChange={(v) => A.patchClips(ids, (c) => ({ chroma: { ...c.chroma, smooth: v } }), "Chroma Key", "cksm")} />
          <Slider label="Spill" value={ch.spill} min={0} max={1} step={0.01} def={0.3} onChange={(v) => A.patchClips(ids, (c) => ({ chroma: { ...c.chroma, spill: v } }), "Chroma Key", "cksp")} />
        </Section>
      )}

      {visual && (
        <Section title="Máscara" open={false}>
          <Check label="Ativar máscara" checked={mk.enabled} onChange={(v) => A.patchClips(ids, (c) => ({ mask: { ...c.mask, enabled: v } }), "Máscara")} />
          <Row label="Forma">
            <Select value={mk.shape} onChange={(v) => A.patchClips(ids, (c) => ({ mask: { ...c.mask, shape: v } }), "Máscara")} options={[{ value: "ellipse", label: "Elipse" }, { value: "rect", label: "Retângulo" }]} />
            <Check label="Inverter" checked={mk.invert} onChange={(v) => A.patchClips(ids, (c) => ({ mask: { ...c.mask, invert: v } }), "Máscara")} />
          </Row>
          {(["x", "y", "w", "h"] as const).map((k) => (
            <Slider key={k} label={{ x: "Posição X", y: "Posição Y", w: "Largura", h: "Altura" }[k]} value={mk[k]} min={k === "x" || k === "y" ? -0.5 : 0.02} max={k === "x" || k === "y" ? 0.5 : 1.5} step={0.005} def={k === "w" || k === "h" ? 0.6 : 0} onChange={(v) => A.patchClips(ids, (c) => ({ mask: { ...c.mask, [k]: v } }), "Máscara", `mk${k}`)} />
          ))}
          <Slider label="Suavizar borda" value={mk.feather} min={0} max={0.3} step={0.005} def={0.05} onChange={(v) => A.patchClips(ids, (c) => ({ mask: { ...c.mask, feather: v } }), "Máscara", "mkf")} />
        </Section>
      )}
    </div>
  );
}

function AudioPanel() {
  const sel = useStore((s) => s.selection);
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const fps = useStore((s) => s.project.fps);
  if (!clip || (clip.type !== "video" && clip.type !== "audio")) return <Empty>Selecione um clipe de áudio ou vídeo para editar o áudio.</Empty>;
  const a = clip.audio;
  const ids = sel;
  const set = (p: Partial<typeof a>, key?: string) => A.patchClips(ids, (c) => ({ audio: { ...c.audio, ...p } }), "Áudio", key ?? `audio:${Object.keys(p).join()}:${ids.join()}`);
  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-line p-2">
        <Btn variant="solid" onClick={() => A.normalizeClip(clip.id)} title="Ajusta o ganho para pico de -1 dBFS">
          Normalizar
        </Btn>
        {clip.type === "video" && (
          <Btn variant="solid" onClick={() => A.detachAudio(clip.id)} title="Cria um clipe de áudio independente">
            Separar áudio
          </Btn>
        )}
      </div>
      <Section title="Volume e fades">
        <PropSlider clip={clip} ids={ids} prop="volume" label="Volume" min={0} max={2} step={0.01} def={1} fps={fps} />
        <Slider label="Ganho (dB)" value={a.gainDb} min={-24} max={24} step={0.5} def={0} onChange={(v) => set({ gainDb: v })} />
        <Slider label="Fade in (s)" value={a.fadeIn} min={0} max={Math.max(0.1, clip.duration / 2)} step={0.05} def={0} onChange={(v) => set({ fadeIn: v })} />
        <Slider label="Fade out (s)" value={a.fadeOut} min={0} max={Math.max(0.1, clip.duration / 2)} step={0.05} def={0} onChange={(v) => set({ fadeOut: v })} />
        <Slider label="Estéreo (pan)" value={a.pan} min={-1} max={1} step={0.01} def={0} onChange={(v) => set({ pan: v })} />
      </Section>
      <Section title="Equalizador">
        <Slider label="Graves (dB)" value={a.eqLow} min={-18} max={18} step={0.5} def={0} onChange={(v) => set({ eqLow: v })} />
        <Slider label="Médios (dB)" value={a.eqMid} min={-18} max={18} step={0.5} def={0} onChange={(v) => set({ eqMid: v })} />
        <Slider label="Agudos (dB)" value={a.eqHigh} min={-18} max={18} step={0.5} def={0} onChange={(v) => set({ eqHigh: v })} />
      </Section>
      <Section title="Dinâmica e limpeza">
        <Slider label="Compressor" value={a.comp} min={0} max={1} step={0.01} def={0} onChange={(v) => set({ comp: v })} />
        <Check label="Limitador (-3 dB)" checked={a.limiter} onChange={(v) => set({ limiter: v })} />
        <Check label="Filtro de ruído (passa-faixa 120 Hz–9 kHz)" checked={a.denoise} onChange={(v) => set({ denoise: v })} title="Atenua zumbidos graves e chiados agudos" />
      </Section>
      <Section title="Espaço">
        <Slider label="Reverberação" value={a.reverb} min={0} max={1} step={0.01} def={0} onChange={(v) => set({ reverb: v })} />
        <Slider label="Eco" value={a.echo} min={0} max={1} step={0.01} def={0} onChange={(v) => set({ echo: v })} />
      </Section>
      <Section title="Velocidade e tom">
        <Slider label="Velocidade (×)" value={clip.speed} min={0.1} max={8} step={0.05} def={1} onChange={(v) => A.setClipSpeed(ids, v)} />
        <Check label="Preservar o tom ao mudar a velocidade" checked={a.keepPitch} onChange={(v) => set({ keepPitch: v })} title="Desmarcado: o tom acompanha a velocidade (efeito fita/chipmunk)" />
      </Section>
    </div>
  );
}

function FxPanel() {
  const sel = useStore((s) => s.selection);
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const [add, setAdd] = useState("");
  if (!clip || clip.type === "audio") return <Empty>Selecione um clipe visual para gerenciar seus efeitos.</Empty>;
  return (
    <div>
      <div className="flex gap-1 border-b border-line p-2">
        <Select value={add} onChange={setAdd} options={[{ value: "", label: "Adicionar efeito…" }, ...EFFECTS.map((e) => ({ value: e.id, label: `${e.cat} · ${e.name}` }))]} className="min-w-0 flex-1" />
        <Btn
          variant="primary"
          disabled={!add}
          onClick={() => {
            A.addEffect(add, sel);
            setAdd("");
          }}
        >
          Adicionar
        </Btn>
        <Btn
          variant="solid"
          disabled={!clip.effects.length}
          onClick={() => {
            const n = prompt("Nome da predefinição de efeitos:");
            if (n) {
              A.savePreset("cf:fxpresets", n, clip.effects);
              A.toast(`Predefinição "${n}" salva.`, "ok");
            }
          }}
          title="Salvar a pilha atual de efeitos como predefinição"
        >
          Salvar
        </Btn>
      </div>
      {clip.effects.length === 0 && <Empty>Nenhum efeito. Aplique efeitos pelo painel “Efeitos” à esquerda ou pelo seletor acima. A ordem da lista é a ordem de aplicação.</Empty>}
      {clip.effects.map((fx, i) => {
        const def = effectDef(fx.type);
        if (!def) return null;
        return (
          <div key={fx.id} className="border-b border-line p-2">
            <div className="mb-1 flex items-center gap-1">
              <button onClick={() => A.patchEffect(clip.id, fx.id, (e) => ({ ...e, enabled: !e.enabled }), `fxt${fx.id}${Date.now()}`)} className="rounded p-1 hover:bg-bg3" title={fx.enabled ? "Desativar" : "Ativar"}>
                {fx.enabled ? <Eye size={13} /> : <EyeOff size={13} className="text-mut" />}
              </button>
              <span className={cn("flex-1 text-[12px] font-medium", !fx.enabled && "text-mut line-through")}>{def.name}</span>
              <button disabled={i === 0} onClick={() => A.moveEffect(clip.id, fx.id, -1)} className="rounded p-1 hover:bg-bg3 disabled:opacity-30" title="Aplicar antes">
                <ArrowUp size={13} />
              </button>
              <button disabled={i === clip.effects.length - 1} onClick={() => A.moveEffect(clip.id, fx.id, 1)} className="rounded p-1 hover:bg-bg3 disabled:opacity-30" title="Aplicar depois">
                <ArrowDown size={13} />
              </button>
              <button onClick={() => A.removeEffect(clip.id, fx.id)} className="rounded p-1 hover:bg-bg3 hover:text-bad" title="Remover">
                <Trash2 size={13} />
              </button>
            </div>
            {def.params.map((p) => (
              <Slider key={p.key} label={p.label} value={fx.params[p.key] ?? p.def} min={p.min} max={p.max} step={p.step} def={p.def} onChange={(v) => A.patchEffect(clip.id, fx.id, (e) => ({ ...e, params: { ...e.params, [p.key]: v } }), `fxp${fx.id}${p.key}`)} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

const KF_PROPS: { id: KfProp; label: string }[] = [
  { id: "x", label: "Posição X" },
  { id: "y", label: "Posição Y" },
  { id: "scale", label: "Escala" },
  { id: "rotation", label: "Rotação" },
  { id: "opacity", label: "Opacidade" },
  { id: "volume", label: "Volume" },
];
const EASES: { value: Ease; label: string }[] = [
  { value: "linear", label: "Linear" },
  { value: "smooth", label: "Suave" },
  { value: "in", label: "Ease In" },
  { value: "out", label: "Ease Out" },
  { value: "inout", label: "Ease In-Out" },
  { value: "hold", label: "Manter (degrau)" },
];

function CurveGraph({ clip, prop }: { clip: Clip; prop: KfProp }) {
  const kfs = clip.kf[prop] ?? [];
  const playhead = useStore((s) => s.playhead);
  const W = 300;
  const H = 110;
  if (!kfs.length) return null;
  const vals = kfs.map((k) => k.v);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < 1e-6) {
    lo -= 1;
    hi += 1;
  }
  const X = (t: number) => (t / Math.max(0.01, clip.duration)) * W;
  const Y = (v: number) => H - 8 - ((v - lo) / (hi - lo)) * (H - 16);
  const pts = Array.from({ length: 101 }, (_, i) => {
    const t = (i / 100) * clip.duration;
    return `${i ? "L" : "M"}${X(t)},${Y(evalKeyframes(kfs, t, clip[prop as NumProp]))}`;
  }).join(" ");
  const rel = clamp(playhead - clip.start, 0, clip.duration);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-line bg-bg2">
      <path d={pts} fill="none" stroke="var(--acc2)" strokeWidth={2} />
      <line x1={X(rel)} x2={X(rel)} y1={0} y2={H} stroke="#ef4444" strokeWidth={1} />
      {kfs.map((k, i) => (
        <rect key={i} x={X(k.t) - 4} y={Y(k.v) - 4} width={8} height={8} transform={`rotate(45 ${X(k.t)} ${Y(k.v)})`} fill="var(--acc)" stroke="#fff" />
      ))}
      <text x={4} y={11} fontSize={9} fill="var(--mut)">
        {hi.toFixed(2)}
      </text>
      <text x={4} y={H - 3} fontSize={9} fill="var(--mut)">
        {lo.toFixed(2)}
      </text>
    </svg>
  );
}

function EasePreview({ e }: { e: Ease }) {
  const d = Array.from({ length: 21 }, (_, i) => `${i ? "L" : "M"}${(i / 20) * 40},${30 - applyEase(e, i / 20) * 26 - 2}`).join(" ");
  return (
    <svg viewBox="0 0 40 30" className="h-6 w-8 shrink-0 rounded bg-bg2">
      <path d={d} fill="none" stroke="var(--acc2)" strokeWidth={1.5} />
    </svg>
  );
}

function AnimPanel() {
  const clip = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const fps = useStore((s) => s.project.fps);
  const [prop, setProp] = useState<KfProp>("opacity");
  if (!clip) return <Empty>Selecione um clipe para animar suas propriedades com keyframes.</Empty>;
  const props = clip.type === "audio" ? KF_PROPS.filter((p) => p.id === "volume") : KF_PROPS;
  const cur: KfProp = props.some((p) => p.id === prop) ? prop : props[0].id;
  const kfs = clip.kf[cur] ?? [];
  const playheadRel = () => clamp(useStore.getState().playhead - clip.start, 0, clip.duration);
  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-line p-2">
        {props.map((p) => (
          <Btn key={p.id} variant="solid" active={cur === p.id} onClick={() => setProp(p.id)}>
            {p.label}
            {clip.kf[p.id]?.length ? <span className="text-acc2">◆</span> : null}
          </Btn>
        ))}
      </div>
      <div className="space-y-2 p-3">
        <div className="flex gap-1">
          <Btn variant="primary" onClick={() => A.addKeyframe(clip.id, cur, clipProp(clip, cur, playheadRel()))} title="Cria/atualiza um keyframe no cursor com o valor atual">
            ◆ Adicionar keyframe no cursor
          </Btn>
          <Btn variant="solid" disabled={!kfs.length} onClick={() => A.clearKeyframes(clip.id, cur)}>
            Limpar
          </Btn>
        </div>
        <CurveGraph clip={clip} prop={cur} />
        {!kfs.length && <p className="text-[11px] text-mut">Sem keyframes: a propriedade tem valor fixo. Mova o cursor, ajuste o valor em Propriedades e adicione keyframes para animar. Com keyframes ativos, alterar o valor no cursor cria/atualiza o keyframe automaticamente.</p>}
        {kfs.map((k, i) => (
          <div key={i} className="flex items-center gap-1.5 rounded-md border border-line bg-bg2 p-1.5">
            <button className="rounded px-1 text-acc2 hover:bg-bg3" title="Ir ao keyframe" onClick={() => { engine.pause(); engine.seek(clip.start + k.t); }}>
              ◆
            </button>
            <span className="text-[10px] text-mut">t</span>
            <NumField value={k.t} step={1 / fps} min={0} className="w-16" onChange={(v) => A.patchKeyframe(clip.id, cur, i, { t: clamp(v, 0, clip.duration) })} />
            <span className="text-[10px] text-mut">valor</span>
            <NumField value={k.v} step={0.05} className="w-16" onChange={(v) => A.patchKeyframe(clip.id, cur, i, { v })} />
            <EasePreview e={k.ease} />
            <Select value={k.ease} onChange={(v) => A.patchKeyframe(clip.id, cur, i, { ease: v })} options={EASES} className="min-w-0 flex-1" title="Interpolação até o próximo keyframe" />
            <button className="rounded p-1 text-mut hover:bg-bg3 hover:text-bad" onClick={() => A.removeKeyframe(clip.id, cur, i)}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Mixer() {
  const tracks = useStore((s) => s.project.tracks);
  return (
    <div className="space-y-2 p-3">
      <p className="text-[11px] text-mut">Controle individual por faixa (aplicado ao áudio dos clipes da faixa, inclusive vídeos). O volume do clipe e os efeitos de áudio ficam na aba Áudio.</p>
      {tracks
        .filter((t) => t.kind !== "text")
        .map((t) => (
          <div key={t.id} className="rounded-lg border border-line bg-bg2 p-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[12px] font-medium">{t.name}</span>
              <button className={cn("rounded p-1 hover:bg-bg3", t.hidden && "text-bad")} onClick={() => A.patchTrack(t.id, { hidden: !t.hidden })} title="Silenciar/ocultar faixa">
                {t.hidden ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            </div>
            <Slider label="Volume" value={t.volume} min={0} max={2} step={0.01} def={1} onChange={(v) => A.patchTrack(t.id, { volume: v }, `vol${t.id}`)} />
            <Slider label="Pan" value={t.pan} min={-1} max={1} step={0.01} def={0} onChange={(v) => A.patchTrack(t.id, { pan: v }, `pan${t.id}`)} />
          </div>
        ))}
    </div>
  );
}

function History() {
  const past = useStore((s) => s.past);
  const future = useStore((s) => s.future);
  return (
    <div className="p-2">
      <div className="mb-2 flex gap-1">
        <Btn variant="solid" onClick={A.undo} disabled={!past.length}>
          Desfazer
        </Btn>
        <Btn variant="solid" onClick={A.redo} disabled={!future.length}>
          Refazer
        </Btn>
      </div>
      <p className="mb-1 text-[10.5px] text-mut">Clique em uma ação para voltar a esse ponto do histórico.</p>
      <div className="space-y-0.5">
        {past.map((h, i) => (
          <button key={i} onClick={() => A.jumpHistory(i)} className="block w-full truncate rounded px-2 py-1 text-left text-[12px] text-mut hover:bg-bg3 hover:text-fg">
            {i + 1}. {h.label}
          </button>
        ))}
        <div className="rounded bg-acc/20 px-2 py-1 text-[12px] text-acc">● Estado atual</div>
        {future.map((h, i) => (
          <button key={i} onClick={() => { for (let n = 0; n <= i; n++) A.redo(); }} className="block w-full truncate rounded px-2 py-1 text-left text-[12px] italic text-mut/60 hover:bg-bg3">
            {h.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Inspector({ tab }: { tab: string }) {
  return (
    <div className="h-full overflow-auto">
      {tab === "props" && <Props />}
      {tab === "audio" && <AudioPanel />}
      {tab === "fx" && <FxPanel />}
      {tab === "anim" && <AnimPanel />}
      {tab === "mixer" && <Mixer />}
      {tab === "history" && <History />}
    </div>
  );
}
